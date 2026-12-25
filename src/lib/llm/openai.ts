import type {
  FetchedModelItem,
  LLMRequestPayload,
  ProviderProfile,
  StreamEvent,
  WebSearchSource,
} from '../../types';
import { isDeepSeekOfficialUrl } from '../defaults';
import { isMagpieProfile, resolveEffectiveApiKey } from '../magpie';
import { isOfficialOpenAIUrl, isOpenRouterUrl } from '../webSearchRouting';
import { getSessionCache, hasSessionCache, hydrateSessionCache, setSessionCache } from '../sessionCache';
import {
  MAX_WEB_SEARCH_TOOL_ROUNDS,
  WEB_SEARCH_TOOL_DESCRIPTION,
  WEB_SEARCH_TOOL_NAME,
  WEB_SEARCH_TOOL_PARAMETERS,
  executeWebSearchToolCall,
} from '../webSearch';
import {
  classifyHttpError,
  detectNonStreamResponse,
  extractErrorMessage,
  extractInStreamError,
  classifyImageRejection,
  imagesDroppedNotice,
  normalizeFinishReason,
  parseSSEStream,
  type StreamFinishReason,
} from './sse';
import { rt } from '../locale';
import {
  buildFallbackSearchConfig,
  createLeakedSearchCallGuard,
  createTextEmitter,
  isClaudeSamplingRestricted,
  isDeepSeekProfile,
  toWebSearchSource,
} from './shared';
import { resolveOpenAIApiMode, resolveOpenAIEndpoint, resolveOpenAIModelsEndpoint } from './endpoints';

function stripModelPrefix(model: string): string {
  const trimmed = model.trim();
  const slashIdx = trimmed.lastIndexOf('/');
  return slashIdx >= 0 ? trimmed.slice(slashIdx + 1) : trimmed;
}

function isReasoningSeries(model: string): boolean {
  const base = stripModelPrefix(model);
  return /^(o1|o3|o4|gpt-5|gpt-6)($|[-.])/i.test(base);
}

const isOpenRouter = isOpenRouterUrl;
const isOfficialOpenAI = isOfficialOpenAIUrl;

type OpenRouterOffMode = 'disabled' | 'minimal' | 'low' | 'exclude';
type ReasoningEffortMode = 'auto' | 'none' | 'minimal' | 'low' | 'omit';
const CAP_CACHE_TTL_MS = 30 * 60 * 1000;
const NS_OR_OFF = 'oai_or_off';
const NS_CHAT_REASONING = 'oai_chat_reasoning';
const NS_RESP_REASONING = 'oai_resp_reasoning';
const NS_SEARCH_UNSUP = 'oai_search_unsup';
const NS_VISION_UNSUP = 'oai_vision_unsup';
const NS_TEMP_UNSUP = 'oai_temp_unsup';
const NS_ENCRYPTED_UNSUP = 'oai_enc_unsup';
const NS_THINKING_FIELD_UNSUP = 'oai_thinking_field_unsup';
const NS_OR_CACHE_UNSUP = 'oai_or_cache_unsup';

function isTemperatureRestrictedModel(model: string): boolean {
  const base = stripModelPrefix(model).toLowerCase();
  if (/^(o1|o3|o4|gpt-5|gpt-6)($|[-.])/.test(base)) return true;
  return isClaudeSamplingRestricted(base);
}

/** Some OpenAI-compatible endpoints (e.g. Mistral reasoning models) stream `content` as a list of parts */
function readContentDelta(content: unknown): { text: string; thinking: string } {
  if (typeof content === 'string') return { text: content, thinking: '' };
  let text = '';
  let thinking = '';
  if (Array.isArray(content)) {
    for (const part of content) {
      if (typeof part?.text === 'string') text += part.text;
      else if (part?.thinking) {
        const inner = readContentDelta(part.thinking);
        thinking += inner.text + inner.thinking;
      }
    }
  }
  return { text, thinking };
}

function isTemperatureRejection(status: number, message: string): boolean {
  return (
    status === 400 &&
    /temperature|top_p/i.test(message) &&
    /unsupported|not supported|only.*default|invalid|cannot be|not allowed|does not support/i.test(
      message,
    )
  );
}

function resolveDefaultOffEffort(model: string): 'none' | 'minimal' | 'low' {
  const base = stripModelPrefix(model);
  // GPT-5.1+ series prefers 'none' (and falls back to 'low' if unsupported)
  if (/^gpt-5\.\d+/i.test(base)) return 'none';
  // First-gen GPT-5 series (gpt-5, gpt-5-mini, gpt-5-nano) supports 'minimal'
  if (/^gpt-5($|-)/i.test(base)) return 'minimal';
  // GPT-6+ and o-series start from 'low' (do not support 'minimal')
  return 'low';
}

function buildOffFallbackModes(
  defaultEffort: 'none' | 'minimal' | 'low',
): ReasoningEffortMode[] {
  const seen = new Set<string>([defaultEffort]);
  const modes: ReasoningEffortMode[] = ['auto'];
  for (const candidate of ['minimal', 'low'] as const) {
    if (!seen.has(candidate)) {
      seen.add(candidate);
      modes.push(candidate);
    }
  }
  modes.push('omit');
  return modes;
}

function isWebSearchRejection(status: number, message: string): boolean {
  return (
    status === 400 &&
    /tool|function|deepseek_web_search|plugin|web_search|search/i.test(message) &&
    !/reasoning|effort|summary|thinking|temperature|top_p/i.test(message)
  );
}

function isEncryptedIncludeRejection(status: number, message: string): boolean {
  return (
    status === 400 &&
    /include|encrypted_content/i.test(message) &&
    /unsupported|not supported|unknown|invalid|unrecognized/i.test(message)
  );
}

function buildOpenRouterOffReasoning(mode: OpenRouterOffMode): Record<string, unknown> {
  if (mode === 'disabled') return { enabled: false };
  if (mode === 'minimal') return { effort: 'minimal', exclude: true };
  if (mode === 'low') return { effort: 'low', exclude: true };
  return { exclude: true };
}

function isReasoningRejection(status: number, message: string): boolean {
  return (
    status === 400 &&
    /reasoning|thinking|mandatory|effort|disabled|summary|organization must be verified|unsupported value.*['"`](?:none|minimal|low|medium|high|xhigh|max)['"`]|supported values are:.*['"`](?:low|medium|high)['"`]/i.test(
      message,
    )
  );
}

function buildBody(
  payload: LLMRequestPayload,
  openRouterOffMode: OpenRouterOffMode = 'disabled',
  allowWebSearch = true,
  allowImages = true,
  reasoningMode: ReasoningEffortMode = 'auto',
  allowTemperature = true,
  extraMessages: Array<Record<string, unknown>> = [],
  disableToolChoice = false,
  allowThinkingField = true,
  allowOpenRouterCacheControl = true,
): Record<string, unknown> {
  const { profile, systemPrompt, messages } = payload;
  const openRouter = isOpenRouter(profile.baseUrl);
  const useOpenRouterClaudeCache =
    openRouter && allowOpenRouterCacheControl && /claude/i.test(profile.model);
  const systemMessage = systemPrompt.trim()
    ? useOpenRouterClaudeCache
      ? {
          role: 'system',
          content: [
            {
              type: 'text',
              text: systemPrompt,
              cache_control: { type: 'ephemeral' },
            },
          ],
        }
      : { role: 'system', content: systemPrompt }
    : null;
  const fullMessages: Array<Record<string, unknown>> = [
    ...(systemMessage ? [systemMessage] : []),
    ...messages.map((m) => {
      if (allowImages && m.role === 'user' && m.images && m.images.length > 0) {
        return {
          role: m.role,
          content: [
            { type: 'text', text: m.content },
            ...m.images.map((img) => ({
              type: 'image_url',
              image_url: {
                url: `data:${img.mimeType};base64,${img.base64}`,
                detail: 'auto',
              },
            })),
          ],
        };
      }
      return { role: m.role, content: m.content };
    }),
    ...extraMessages,
  ];

  const reasoning = isReasoningSeries(profile.model);
  const deepseek = isDeepSeekProfile(profile);
  const deepseekOfficial = isDeepSeekOfficialUrl(profile.baseUrl);
  const magpie = isMagpieProfile(profile);
  const wantNativeWebSearch = Boolean(
    allowWebSearch && payload.webSearch?.enabled && payload.webSearch?.native,
  );
  const wantExternalSearchTool = Boolean(
    allowWebSearch &&
      payload.webSearch?.enabled &&
      !payload.webSearch?.native &&
      payload.webSearch?.toolEngine,
  );
  const externalSearchToolDef = {
    type: 'function',
    function: {
      name: WEB_SEARCH_TOOL_NAME,
      description: WEB_SEARCH_TOOL_DESCRIPTION,
      parameters: WEB_SEARCH_TOOL_PARAMETERS,
    },
  };
  const body: Record<string, unknown> = {
    model: profile.model,
    messages: fullMessages,
    stream: true,
  };

  body.stream_options = { include_usage: true };

  if (openRouter) {
    body.max_tokens = profile.maxTokens;
    if (allowTemperature && !isTemperatureRestrictedModel(profile.model)) {
      body.temperature = profile.temperature;
    }
    // OpenRouter unifies reasoning control across OpenAI, Anthropic, Gemini & DeepSeek
    body.reasoning = profile.thinkingEnabled
      ? { enabled: true }
      : buildOpenRouterOffReasoning(openRouterOffMode);
    if (wantNativeWebSearch) {
      body.plugins = [{ id: 'web', max_results: 5 }];
    } else if (wantExternalSearchTool) {
      body.tools = [externalSearchToolDef];
      if (disableToolChoice) body.tool_choice = 'none';
    }
    return body;
  }

  if (reasoning) {
    body.max_completion_tokens = profile.maxTokens;
    if (profile.thinkingEnabled) {
      if (reasoningMode !== 'omit') {
        body.reasoning_effort = 'medium';
      }
    } else if (reasoningMode !== 'omit') {
      const defaultEffort = resolveDefaultOffEffort(profile.model);
      body.reasoning_effort = reasoningMode === 'auto' ? defaultEffort : reasoningMode;
    }
  } else {
    if (allowTemperature && !isTemperatureRestrictedModel(profile.model)) {
      body.temperature = profile.temperature;
    }
    body.max_tokens = profile.maxTokens;
    if (deepseek) {
      // DeepSeek enables thinking by default; pass explicit disabled/enabled toggle
      if (allowThinkingField) {
        body.thinking = { type: profile.thinkingEnabled ? 'enabled' : 'disabled' };
      }
      if (magpie && reasoningMode !== 'omit') {
        // Magpie's Chat translator reads `reasoning_effort: "none"` to set ThinkOff when translating
        // web_search_options / cross-protocol routes to DeepSeek's Anthropic or Responses API.
        body.reasoning_effort = profile.thinkingEnabled ? 'medium' : 'none';
      }
      if (wantNativeWebSearch && deepseekOfficial) {
        body.tools = [{ type: 'deepseek_web_search' }];
      }
    } else if (magpie && reasoningMode !== 'omit') {
      // Magpie unifies thinking toggle across translated Chat routes via `reasoning_effort`
      body.reasoning_effort = profile.thinkingEnabled ? 'medium' : 'none';
    } else if (allowThinkingField && profile.thinkingEnabled && !isOfficialOpenAI(profile.baseUrl)) {
      // Allow manual thinking opt-in for OpenAI-compatible gateways/providers
      body.thinking = { type: 'enabled' };
    }
  }

  if (wantNativeWebSearch && magpie) {
    // Magpie gateway translates Chat Completions `web_search_options: {}` across all upstream vendors
    body.web_search_options = {};
  } else if (wantExternalSearchTool && !body.tools) {
    body.tools = [externalSearchToolDef];
    if (disableToolChoice) body.tool_choice = 'none';
  }

  return body;
}

function buildResponsesBody(
  payload: LLMRequestPayload,
  reasoningMode: ReasoningEffortMode = 'auto',
  allowWebSearch = true,
  allowImages = true,
  allowTemperature = true,
  extraInputItems: Array<Record<string, unknown>> = [],
  disableToolChoice = false,
  includeEncryptedReasoning = false,
): Record<string, unknown> {
  const { profile, systemPrompt, messages } = payload;
  const input: Array<Record<string, unknown>> = [
    ...messages.map((m) => {
      if (m.role === 'assistant') {
        return {
          type: 'message',
          role: 'assistant',
          content: [{ type: 'output_text', text: m.content }],
        };
      }
      const parts: Array<Record<string, unknown>> = [{ type: 'input_text', text: m.content }];
      if (allowImages && m.images && m.images.length > 0) {
        for (const img of m.images) {
          parts.push({
            type: 'input_image',
            image_url: `data:${img.mimeType};base64,${img.base64}`,
            detail: 'auto',
          });
        }
      }
      return {
        type: 'message',
        role: 'user',
        content: parts,
      };
    }),
    ...extraInputItems,
  ];

  const openRouter = isOpenRouter(profile.baseUrl);
  const reasoning = isReasoningSeries(profile.model);
  const deepseek = isDeepSeekProfile(profile);
  const deepseekOfficial = isDeepSeekOfficialUrl(profile.baseUrl);
  const officialOpenAI = isOfficialOpenAI(profile.baseUrl);
  const magpie = isMagpieProfile(profile);
  const wantNativeWebSearch = Boolean(
    allowWebSearch && payload.webSearch?.enabled && payload.webSearch?.native,
  );
  const wantExternalSearchTool = Boolean(
    allowWebSearch &&
      payload.webSearch?.enabled &&
      !payload.webSearch?.native &&
      payload.webSearch?.toolEngine,
  );
  const externalResponsesToolDef = {
    type: 'function',
    name: WEB_SEARCH_TOOL_NAME,
    description: WEB_SEARCH_TOOL_DESCRIPTION,
    parameters: WEB_SEARCH_TOOL_PARAMETERS,
  };

  const body: Record<string, unknown> = {
    model: profile.model,
    input,
    max_output_tokens: Math.max(16, profile.maxTokens),
    stream: true,
    store: false,
  };

  if (systemPrompt.trim()) {
    body.instructions = systemPrompt;
  }

  if (deepseek) {
    if (allowTemperature && !isTemperatureRestrictedModel(profile.model)) {
      body.temperature = profile.temperature;
    }
    if (profile.thinkingEnabled) {
      if (reasoningMode !== 'omit') {
        body.reasoning = { effort: 'high' };
      }
    } else if (reasoningMode !== 'omit') {
      body.reasoning = { effort: reasoningMode === 'auto' ? 'none' : reasoningMode };
    }
    if (wantNativeWebSearch && deepseekOfficial) {
      // DeepSeek Web Tools: deepseek_web_search works on both deepseek-flash and deepseek-v4-pro
      body.tools = [{ type: 'deepseek_web_search' }];
    } else if (wantNativeWebSearch && magpie) {
      // Magpie gateway accepts standard Responses `{ type: 'web_search' }` and adapts to DeepSeek/upstream
      body.tools = [{ type: 'web_search' }];
    } else if (wantExternalSearchTool) {
      body.tools = [externalResponsesToolDef];
      if (disableToolChoice) body.tool_choice = 'none';
    }
    return body;
  }

  if (openRouter) {
    if (allowTemperature && !isTemperatureRestrictedModel(profile.model)) {
      body.temperature = profile.temperature;
    }
    if (profile.thinkingEnabled) {
      body.reasoning =
        reasoningMode === 'omit' ? { effort: 'medium' } : { effort: 'medium', summary: 'auto' };
    } else if (reasoningMode !== 'omit') {
      body.reasoning = { effort: reasoningMode === 'auto' ? 'none' : reasoningMode };
    }
    if (wantNativeWebSearch) {
      body.tools = [{ type: 'web_search_preview' }];
    } else if (wantExternalSearchTool) {
      body.tools = [externalResponsesToolDef];
      if (disableToolChoice) body.tool_choice = 'none';
    }
    return body;
  }

  if (reasoning) {
    if (profile.thinkingEnabled) {
      // Fall back to omitting `summary` if org isn't verified for reasoning summaries
      body.reasoning =
        reasoningMode === 'omit' ? { effort: 'medium' } : { effort: 'medium', summary: 'auto' };
    } else if (reasoningMode !== 'omit') {
      const defaultEffort = resolveDefaultOffEffort(profile.model);
      body.reasoning = {
        effort: reasoningMode === 'auto' ? defaultEffort : reasoningMode,
      };
    }
    if (includeEncryptedReasoning && wantExternalSearchTool) {
      body.include = ['reasoning.encrypted_content'];
    }
  } else {
    if (allowTemperature && !isTemperatureRestrictedModel(profile.model)) {
      body.temperature = profile.temperature;
    }
    if (profile.thinkingEnabled && !officialOpenAI && reasoningMode !== 'omit') {
      body.reasoning = { effort: 'high' };
    }
  }

  if (wantNativeWebSearch && (officialOpenAI || magpie)) {
    body.tools = [{ type: 'web_search' }];
  } else if (wantExternalSearchTool) {
    body.tools = [externalResponsesToolDef];
    if (disableToolChoice) body.tool_choice = 'none';
  }

  return body;
}

interface ResponsesOutputItem {
  type?: string;
  id?: string;
  call_id?: string;
  name?: string;
  arguments?: string;
  action?: {
    type?: string;
    query?: string;
    queries?: string[];
    sources?: Array<{
      url?: string;
      title?: string | null;
      snippet?: string | null;
      site_name?: string | null;
      published_at?: string | null;
    }>;
    page?: {
      url?: string;
      title?: string | null;
      published_at?: string | null;
    };
  };
  content?: Array<{
    type?: string;
    text?: string;
    annotations?: Array<{
      type?: string;
      url?: string;
      title?: string;
      url_citation?: { url?: string; title?: string; content?: string };
    }>;
  }>;
}

function collectResponsesItemSources(item: ResponsesOutputItem | undefined): {
  sources: WebSearchSource[];
  queries: string[];
} {
  const sources: WebSearchSource[] = [];
  const queries: string[] = [];
  if (!item) return { sources, queries };

  if (item.type === 'web_search_call' && item.action) {
    if (typeof item.action.query === 'string' && item.action.query.trim()) {
      queries.push(item.action.query.trim());
    }
    if (Array.isArray(item.action.queries)) {
      for (const q of item.action.queries) {
        if (typeof q === 'string' && q.trim()) queries.push(q.trim());
      }
    }
    if (Array.isArray(item.action.sources)) {
      for (const s of item.action.sources) {
        if (!s?.url) continue;
        sources.push(
          toWebSearchSource(s.url, {
            title: s.title,
            snippet: s.snippet,
            siteName: s.site_name,
            publishedDate: s.published_at,
          }),
        );
      }
    }
    if (item.action.page?.url) {
      sources.push({
        title: (item.action.page.title || '').trim() || item.action.page.url,
        url: item.action.page.url,
        publishedDate: item.action.page.published_at || undefined,
      });
    }
  }

  if (item.type === 'message' && Array.isArray(item.content)) {
    for (const part of item.content) {
      if (!Array.isArray(part.annotations)) continue;
      for (const ann of part.annotations) {
        if (ann?.type === 'url_citation' && ann.url) {
          sources.push({
            title: (ann.title || '').trim() || ann.url,
            url: ann.url,
          });
        } else if (ann?.url_citation?.url) {
          sources.push({
            title: (ann.url_citation.title || '').trim() || ann.url_citation.url,
            url: ann.url_citation.url,
            snippet: ann.url_citation.content || undefined,
          });
        }
      }
    }
  }

  return { sources, queries };
}

async function streamOpenAIResponses(
  payload: LLMRequestPayload,
  onEvent: (event: StreamEvent) => void,
  signal: AbortSignal,
): Promise<void> {
  const endpoint = resolveOpenAIEndpoint(payload.profile.baseUrl, 'responses');
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  const apiKey = resolveEffectiveApiKey(payload.profile);
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }

  const cacheKey = `responses::${endpoint}::${payload.profile.model.trim()}`;
  const searchCacheKey = `${cacheKey}::${payload.webSearch?.native ? 'native' : 'tool'}`;
  const reasoningCacheKey = `${cacheKey}::${payload.profile.thinkingEnabled ? 'on' : 'off'}`;
  const deepseek = isDeepSeekProfile(payload.profile);
  const openRouter = isOpenRouter(payload.profile.baseUrl);
  const defaultOffEffort =
    deepseek || openRouter ? 'none' : resolveDefaultOffEffort(payload.profile.model);
  await hydrateSessionCache();
  const fallbackModes: ReasoningEffortMode[] = payload.profile.thinkingEnabled
    ? ['auto', 'omit']
    : buildOffFallbackModes(defaultOffEffort);
  const cachedMode = getSessionCache<ReasoningEffortMode>(NS_RESP_REASONING, reasoningCacheKey);
  const startIdx = cachedMode ? fallbackModes.indexOf(cachedMode) : 0;
  const attempts = fallbackModes.slice(startIdx >= 0 ? startIdx : 0);

  const initialAllowWebSearch =
    Boolean(payload.webSearch?.enabled) && !hasSessionCache(NS_SEARCH_UNSUP, searchCacheKey);
  let allowWebSearch = initialAllowWebSearch;
  const payloadHasImages = payload.messages.some(
    (m) => m.role === 'user' && Array.isArray(m.images) && m.images.length > 0,
  );
  const initialAllowImages = payloadHasImages && !hasSessionCache(NS_VISION_UNSUP, cacheKey);
  let allowImages = initialAllowImages;
  let imageDropReason: 'unsupported' | 'invalid' | null = null;
  let imageNoticeSent = false;
  const initialAllowTemperature = !hasSessionCache(NS_TEMP_UNSUP, cacheKey);
  let allowTemperature = initialAllowTemperature;
  const initialIncludeEncrypted =
    isReasoningSeries(payload.profile.model) &&
    !hasSessionCache(NS_ENCRYPTED_UNSUP, cacheKey);
  let includeEncryptedReasoning = initialIncludeEncrypted;

  let extraInputItems: Array<Record<string, unknown>> = [];
  const collectedToolResults: string[] = [];
  let forceNoToolsFallback = false;
  let totalOutputTokens = 0;
  const textOut = createTextEmitter(onEvent);

  // Reasoning-mode fallback position persists across tool rounds so later rounds don't re-probe modes that already failed
  let attemptStart = 0;
  for (let round = 0; round <= MAX_WEB_SEARCH_TOOL_ROUNDS + 1; round++) {
    const isFinalToolRound =
      !forceNoToolsFallback &&
      !payload.webSearch?.native &&
      Boolean(payload.webSearch?.toolEngine) &&
      round === MAX_WEB_SEARCH_TOOL_ROUNDS;
    // Keep `tools` intact on final round (with tool_choice: 'none') so tool history stays valid and cached
    const canExposeToolThisRound = allowWebSearch && !forceNoToolsFallback;
    let res: Response | null = null;
    let lastErrorMessage = '';

    for (let i = attemptStart; i < attempts.length; i++) {
      const mode = attempts[i];
      const reqBody = buildResponsesBody(
        payload,
        mode,
        canExposeToolThisRound,
        allowImages,
        allowTemperature,
        extraInputItems,
        isFinalToolRound,
        includeEncryptedReasoning,
      );
      const hasSearchTool = Boolean(reqBody.tools);
      const current = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(reqBody),
        signal,
      });
      if (current.ok) {
        if (mode !== 'auto') {
          setSessionCache(NS_RESP_REASONING, reasoningCacheKey, mode, CAP_CACHE_TTL_MS);
        }
        if (initialAllowTemperature && !allowTemperature) {
          setSessionCache(NS_TEMP_UNSUP, cacheKey, true, CAP_CACHE_TTL_MS);
        }
        if (initialAllowImages && !allowImages && imageDropReason === 'unsupported') {
          setSessionCache(NS_VISION_UNSUP, cacheKey, true, CAP_CACHE_TTL_MS);
        }
        if (payloadHasImages && !allowImages && !imageNoticeSent) {
          imageNoticeSent = true;
          onEvent({ type: 'notice', message: imagesDroppedNotice(imageDropReason ?? 'unsupported') });
        }
        if (initialAllowWebSearch && !allowWebSearch) {
          setSessionCache(NS_SEARCH_UNSUP, searchCacheKey, true, CAP_CACHE_TTL_MS);
        }
        if (initialIncludeEncrypted && !includeEncryptedReasoning) {
          setSessionCache(NS_ENCRYPTED_UNSUP, cacheKey, true, CAP_CACHE_TTL_MS);
        }
        attemptStart = i;
        res = current;
        break;
      }
      const message = await extractErrorMessage(current);
      lastErrorMessage = message;
      if (includeEncryptedReasoning && reqBody.include && isEncryptedIncludeRejection(current.status, message)) {
        includeEncryptedReasoning = false;
        i--;
        continue;
      }
      if (allowTemperature && reqBody.temperature !== undefined && isTemperatureRejection(current.status, message)) {
        allowTemperature = false;
        i--;
        continue;
      }
      const imageRejection = allowImages ? classifyImageRejection(current.status, message) : null;
      if (imageRejection) {
        allowImages = false;
        imageDropReason = imageRejection;
        i--;
        continue;
      }
      if (round === 0 && hasSearchTool && isWebSearchRejection(current.status, message)) {
        allowWebSearch = false;
        i--;
        continue;
      }
      if (i < attempts.length - 1 && isReasoningRejection(current.status, message)) {
        continue;
      }
      onEvent({ type: 'error', code: classifyHttpError(current.status), message });
      return;
    }

    if (!res) {
      onEvent({ type: 'error', code: 'UNKNOWN', message: lastErrorMessage || rt('请求失败', 'Request failed') });
      return;
    }
    if (!res.body) {
      onEvent({ type: 'error', code: 'NETWORK', message: rt('服务端未返回可读流', 'Server did not return a readable stream') });
      return;
    }
    const nonStreamError = await detectNonStreamResponse(res);
    if (nonStreamError) {
      onEvent({ type: 'error', code: 'UNKNOWN', message: nonStreamError });
      return;
    }
    let roundFinish: StreamFinishReason | undefined;
    textOut.startRound(round);

    let hasTextDelta = false;
    const fnCallMap = new Map<string, { callId: string; name: string; arguments: string }>();
    const keyByItemId = new Map<string, string>();
    const keyByCallId = new Map<string, string>();
    let completedOutputItems: Array<Record<string, unknown>> = [];

    const resolveFnKey = (opts: { itemId?: string; callId?: string; outputIndex?: number }): string => {
      if (opts.itemId && keyByItemId.has(opts.itemId)) return keyByItemId.get(opts.itemId)!;
      if (opts.callId && keyByCallId.has(opts.callId)) return keyByCallId.get(opts.callId)!;
      const key =
        typeof opts.outputIndex === 'number'
          ? `idx_${opts.outputIndex}`
          : opts.callId || opts.itemId || `fn_${fnCallMap.size}`;
      if (opts.itemId) keyByItemId.set(opts.itemId, key);
      if (opts.callId) keyByCallId.set(opts.callId, key);
      return key;
    };

    const upsertFnCall = (
      key: string,
      patch: { callId?: string; name?: string; arguments?: string; appendArgs?: string },
    ) => {
      const existing = fnCallMap.get(key) || {
        callId: patch.callId || key,
        name: patch.name || '',
        arguments: '',
      };
      if (patch.callId) {
        existing.callId = patch.callId;
        keyByCallId.set(patch.callId, key);
      }
      if (patch.name) existing.name = patch.name;
      if (patch.arguments !== undefined && patch.arguments.length >= existing.arguments.length) {
        existing.arguments = patch.arguments;
      }
      if (patch.appendArgs) {
        existing.arguments += patch.appendArgs;
      }
      fnCallMap.set(key, existing);
    };

    const leakedSearchGuard = createLeakedSearchCallGuard(
      (delta) => textOut.emit(delta),
      Boolean(payload.webSearch?.enabled && !forceNoToolsFallback && round < MAX_WEB_SEARCH_TOOL_ROUNDS),
    );

    for await (const msg of parseSSEStream(res.body, signal)) {
      if (msg.data === '[DONE]') {
        roundFinish = roundFinish ?? 'stop';
        break;
      }
      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(msg.data);
      } catch {
        continue;
      }

      const eventType =
        (typeof parsed.type === 'string' && parsed.type) || msg.event || '';

      if (eventType === 'response.output_text.delta') {
        const delta = typeof parsed.delta === 'string' ? parsed.delta : '';
        if (delta) hasTextDelta = true;
        leakedSearchGuard.push(delta);
        continue;
      }

      if (
        eventType === 'response.reasoning_text.delta' ||
        eventType === 'response.reasoning_summary_text.delta'
      ) {
        const delta = typeof parsed.delta === 'string' ? parsed.delta : '';
        if (delta) {
          onEvent({ type: 'thinking', delta });
        }
        continue;
      }

      if (eventType === 'response.function_call_arguments.delta') {
        const delta = typeof parsed.delta === 'string' ? parsed.delta : '';
        const key = resolveFnKey({
          itemId: typeof parsed.item_id === 'string' ? parsed.item_id : undefined,
          outputIndex: typeof parsed.output_index === 'number' ? parsed.output_index : undefined,
        });
        if (delta) {
          upsertFnCall(key, { appendArgs: delta });
        }
        continue;
      }

      if (eventType === 'response.function_call_arguments.done') {
        const args = typeof parsed.arguments === 'string' ? parsed.arguments : '';
        const key = resolveFnKey({
          itemId: typeof parsed.item_id === 'string' ? parsed.item_id : undefined,
          outputIndex: typeof parsed.output_index === 'number' ? parsed.output_index : undefined,
        });
        if (args) {
          upsertFnCall(key, {
            name: typeof parsed.name === 'string' ? parsed.name : undefined,
            arguments: args,
          });
        }
        continue;
      }

      if (eventType === 'response.output_text.annotation.added') {
        const ann = parsed.annotation as
          | { type?: string; url?: string; title?: string }
          | undefined;
        if (ann?.type === 'url_citation' && ann.url) {
          onEvent({
            type: 'web_sources',
            sources: [{ title: (ann.title || '').trim() || ann.url, url: ann.url }],
          });
        }
        continue;
      }

      if (
        eventType === 'response.output_item.added' ||
        eventType === 'response.output_item.done'
      ) {
        const item = parsed.item as ResponsesOutputItem | undefined;
        if (item?.type === 'function_call') {
          const key = resolveFnKey({
            itemId: item.id,
            callId: item.call_id,
            outputIndex: typeof parsed.output_index === 'number' ? parsed.output_index : undefined,
          });
          upsertFnCall(key, {
            callId: item.call_id || item.id || key,
            name: item.name,
            arguments: typeof item.arguments === 'string' ? item.arguments : undefined,
          });
        }
        const { sources, queries } = collectResponsesItemSources(item);
        if (sources.length > 0 || queries.length > 0) {
          onEvent({
            type: 'web_sources',
            sources,
            queries: queries.length > 0 ? queries : undefined,
          });
        }
        continue;
      }

      if (eventType === 'response.failed') {
        const respObj = parsed.response as
          | { error?: { message?: string } }
          | undefined;
        const errMsg = respObj?.error?.message || rt('响应生成失败', 'Response generation failed');
        onEvent({ type: 'error', code: 'UNKNOWN', message: errMsg });
        return;
      }

      if (eventType === 'error') {
        const errObj = parsed.error as { message?: string } | undefined;
        const errMsg =
          errObj?.message ||
          (typeof parsed.message === 'string' ? parsed.message : '') ||
          rt('流式响应出错', 'Streaming response error');
        onEvent({ type: 'error', code: 'UNKNOWN', message: errMsg });
        return;
      }

      if (eventType === 'response.completed' || eventType === 'response.incomplete') {
        roundFinish =
          eventType === 'response.completed'
            ? 'stop'
            : (normalizeFinishReason(
                (parsed.response as { incomplete_details?: { reason?: string } } | undefined)
                  ?.incomplete_details?.reason,
              ) ?? 'length');
        const respObj = parsed.response as
          | {
              usage?: {
                input_tokens?: number;
                output_tokens?: number;
                input_tokens_details?: { cached_tokens?: number };
              };
              output?: ResponsesOutputItem[];
            }
          | undefined;

        if (respObj?.usage) {
          const { input_tokens, output_tokens, input_tokens_details } = respObj.usage;
          const cachedInputTokens = input_tokens_details?.cached_tokens;
          if (typeof output_tokens === 'number' && output_tokens > 0) {
            totalOutputTokens += output_tokens;
          }
          if (input_tokens || totalOutputTokens) {
            onEvent({
              type: 'usage',
              usage: {
                inputTokens: input_tokens,
                outputTokens: totalOutputTokens || output_tokens,
                cachedInputTokens:
                  typeof cachedInputTokens === 'number' && cachedInputTokens > 0
                    ? cachedInputTokens
                    : undefined,
              },
            });
          }
        }

        if (Array.isArray(respObj?.output)) {
          completedOutputItems = respObj.output as Array<Record<string, unknown>>;
          const finalSources: WebSearchSource[] = [];
          const finalQueries: string[] = [];
          for (let oi = 0; oi < respObj.output.length; oi++) {
            const item = respObj.output[oi];
            if (item?.type === 'function_call') {
              const key = resolveFnKey({
                itemId: item.id,
                callId: item.call_id,
                outputIndex: oi,
              });
              upsertFnCall(key, {
                callId: item.call_id || item.id || key,
                name: item.name,
                arguments: typeof item.arguments === 'string' ? item.arguments : undefined,
              });
            }
            const collected = collectResponsesItemSources(item);
            finalSources.push(...collected.sources);
            finalQueries.push(...collected.queries);
            if (!hasTextDelta && item?.type === 'message' && Array.isArray(item.content)) {
              for (const part of item.content) {
                if (part?.type === 'output_text' && typeof part.text === 'string' && part.text) {
                  leakedSearchGuard.push(part.text);
                }
              }
            }
          }
          if (finalSources.length > 0 || finalQueries.length > 0) {
            onEvent({
              type: 'web_sources',
              sources: finalSources,
              queries: finalQueries.length > 0 ? finalQueries : undefined,
            });
          }
        }
        break;
      }
    }

    const pendingCalls = Array.from(fnCallMap.values()).filter((c) => c.name);
    if (
      !forceNoToolsFallback &&
      pendingCalls.length > 0 &&
      payload.webSearch?.toolEngine &&
      round < MAX_WEB_SEARCH_TOOL_ROUNDS
    ) {
      // Preserve full turn output order (reasoning + message + all function_call) before pushing outputs
      const replayItems = completedOutputItems.filter((item) => {
        const t = item?.type;
        return t === 'reasoning' || t === 'message' || t === 'function_call';
      });
      if (replayItems.length > 0) {
        for (const item of replayItems) {
          extraInputItems.push(item);
        }
      } else {
        for (const call of pendingCalls) {
          extraInputItems.push({
            type: 'function_call',
            call_id: call.callId,
            name: call.name,
            arguments: call.arguments || '{}',
          });
        }
      }

      const isLastSearchExecutionRound = round === MAX_WEB_SEARCH_TOOL_ROUNDS - 1;
      for (let ci = 0; ci < pendingCalls.length; ci++) {
        const call = pendingCalls[ci];
        let output =
          call.name === WEB_SEARCH_TOOL_NAME
            ? await executeWebSearchToolCall({
                config: payload.webSearch,
                rawArgs: call.arguments,
                onEvent,
                signal,
              })
            : `Unsupported tool "${call.name}".`;
        if (call.name === WEB_SEARCH_TOOL_NAME && output) {
          collectedToolResults.push(output);
        }
        if (isLastSearchExecutionRound && ci === pendingCalls.length - 1) {
          output +=
            '\n\n[System note: Web search budget reached. Do not call web_search again; synthesize a complete final answer now based on the search results above.]';
        }
        extraInputItems.push({
          type: 'function_call_output',
          call_id: call.callId,
          output,
        });
      }
      continue;
    }

    const leakedSearchQuery = leakedSearchGuard.finalize();
    if (
      leakedSearchQuery &&
      !forceNoToolsFallback &&
      payload.webSearch?.enabled &&
      round < MAX_WEB_SEARCH_TOOL_ROUNDS
    ) {
      const searchOutput = await executeWebSearchToolCall({
        config: buildFallbackSearchConfig(payload.webSearch),
        rawArgs: { query: leakedSearchQuery },
        onEvent,
        signal,
      });
      forceNoToolsFallback = true;
      extraInputItems.push(
        {
          type: 'message',
          role: 'assistant',
          content: [{ type: 'output_text', text: '已完成联网检索，正在整理搜索结果。' }],
        },
        {
          type: 'message',
          role: 'user',
          content: [
            {
              type: 'input_text',
              text:
                '以下是已完成联网搜索获取到的参考资料，请直接综合这些资料与前文内容完整回答我的问题，不要输出工具调用标签或再调用任何工具：\n\n' +
                searchOutput,
            },
          ],
        },
      );
      continue;
    }

    if (
      isFinalToolRound &&
      !forceNoToolsFallback &&
      !textOut.emittedThisRound &&
      collectedToolResults.length > 0
    ) {
      forceNoToolsFallback = true;
      extraInputItems = [
        {
          type: 'message',
          role: 'assistant',
          content: [{ type: 'output_text', text: '已完成联网检索，正在整理搜索结果。' }],
        },
        {
          type: 'message',
          role: 'user',
          content: [
            {
              type: 'input_text',
              text:
                '以下是已完成联网搜索获取到的参考资料，请直接综合这些资料与前文内容完整回答我的问题，不要再调用任何工具：\n\n' +
                collectedToolResults.join('\n\n'),
            },
          ],
        },
      ];
      continue;
    }

    onEvent({ type: 'done', finishReason: roundFinish ?? 'interrupted' });
    return;
  }

  onEvent({ type: 'done' });
}

export async function streamOpenAI(
  payload: LLMRequestPayload,
  onEvent: (event: StreamEvent) => void,
  signal: AbortSignal,
): Promise<void> {
  if (resolveOpenAIApiMode(payload.profile) === 'responses') {
    await streamOpenAIResponses(payload, onEvent, signal);
    return;
  }

  const endpoint = resolveOpenAIEndpoint(payload.profile.baseUrl, 'chat');
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  const apiKey = resolveEffectiveApiKey(payload.profile);
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }

  await hydrateSessionCache();
  const openRouter = isOpenRouter(payload.profile.baseUrl);
  const reasoning = isReasoningSeries(payload.profile.model);
  const magpie = isMagpieProfile(payload.profile);
  const cacheKey = `${endpoint}::${payload.profile.model.trim()}`;
  const searchCacheKey = `${cacheKey}::${payload.webSearch?.native ? 'native' : 'tool'}`;
  const reasoningCacheKey = `${cacheKey}::${payload.profile.thinkingEnabled ? 'on' : 'off'}`;
  const offModes: OpenRouterOffMode[] = ['disabled', 'minimal', 'low', 'exclude'];
  const openRouterAttempts: OpenRouterOffMode[] = (() => {
    if (!openRouter || payload.profile.thinkingEnabled) return ['disabled'];
    const startMode = getSessionCache<OpenRouterOffMode>(NS_OR_OFF, cacheKey) ?? 'disabled';
    const idx = offModes.indexOf(startMode);
    return offModes.slice(idx >= 0 ? idx : 0);
  })();
  const chatReasoningAttempts: ReasoningEffortMode[] = (() => {
    if (openRouter || (!reasoning && !magpie)) return ['auto'];
    const fallbackModes: ReasoningEffortMode[] = payload.profile.thinkingEnabled
      ? ['auto', 'omit']
      : reasoning
        ? buildOffFallbackModes(resolveDefaultOffEffort(payload.profile.model))
        : ['auto', 'omit'];
    const cached = getSessionCache<ReasoningEffortMode>(NS_CHAT_REASONING, reasoningCacheKey);
    const idx = cached ? fallbackModes.indexOf(cached) : 0;
    return fallbackModes.slice(idx >= 0 ? idx : 0);
  })();
  const totalAttempts = openRouter ? openRouterAttempts.length : chatReasoningAttempts.length;

  const initialAllowWebSearch =
    Boolean(payload.webSearch?.enabled) && !hasSessionCache(NS_SEARCH_UNSUP, searchCacheKey);
  let allowWebSearch = initialAllowWebSearch;
  const payloadHasImages = payload.messages.some(
    (m) => m.role === 'user' && Array.isArray(m.images) && m.images.length > 0,
  );
  const initialAllowImages = payloadHasImages && !hasSessionCache(NS_VISION_UNSUP, cacheKey);
  let allowImages = initialAllowImages;
  let imageDropReason: 'unsupported' | 'invalid' | null = null;
  let imageNoticeSent = false;
  const initialAllowTemperature = !hasSessionCache(NS_TEMP_UNSUP, cacheKey);
  let allowTemperature = initialAllowTemperature;
  const initialAllowThinkingField = !hasSessionCache(NS_THINKING_FIELD_UNSUP, cacheKey);
  let allowThinkingField = initialAllowThinkingField;
  const initialAllowOrCache = !hasSessionCache(NS_OR_CACHE_UNSUP, cacheKey);
  let allowOrCache = initialAllowOrCache;
  let extraMessages: Array<Record<string, unknown>> = [];
  const collectedToolResults: string[] = [];
  let forceNoToolsFallback = false;
  let totalOutputTokens = 0;
  const textOut = createTextEmitter(onEvent);

  // Reasoning-mode fallback position persists across tool rounds so later rounds don't re-probe modes that already failed
  let attemptStart = 0;
  for (let round = 0; round <= MAX_WEB_SEARCH_TOOL_ROUNDS + 1; round++) {
    const isFinalToolRound =
      !forceNoToolsFallback &&
      !payload.webSearch?.native &&
      Boolean(payload.webSearch?.toolEngine) &&
      round === MAX_WEB_SEARCH_TOOL_ROUNDS;
    const canExposeToolThisRound = allowWebSearch && !forceNoToolsFallback;
    let res: Response | null = null;
    let lastErrorMessage = '';

    for (let i = attemptStart; i < totalAttempts; i++) {
      const openRouterMode = openRouter ? openRouterAttempts[i] : 'disabled';
      const chatReasoningMode = openRouter ? 'auto' : chatReasoningAttempts[i];
      const reqBody = buildBody(
        payload,
        openRouterMode,
        canExposeToolThisRound,
        allowImages,
        chatReasoningMode,
        allowTemperature,
        extraMessages,
        isFinalToolRound,
        allowThinkingField,
        allowOrCache,
      );
      const hasSearchTool = Boolean(reqBody.tools || reqBody.plugins || reqBody.web_search_options);
      const current = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(reqBody),
        signal,
      });
      if (current.ok) {
        if (openRouter && !payload.profile.thinkingEnabled && openRouterMode !== 'disabled') {
          setSessionCache(NS_OR_OFF, cacheKey, openRouterMode, CAP_CACHE_TTL_MS);
        } else if (!openRouter && (reasoning || magpie) && chatReasoningMode !== 'auto') {
          setSessionCache(NS_CHAT_REASONING, reasoningCacheKey, chatReasoningMode, CAP_CACHE_TTL_MS);
        }
        if (initialAllowTemperature && !allowTemperature) {
          setSessionCache(NS_TEMP_UNSUP, cacheKey, true, CAP_CACHE_TTL_MS);
        }
        if (initialAllowImages && !allowImages && imageDropReason === 'unsupported') {
          setSessionCache(NS_VISION_UNSUP, cacheKey, true, CAP_CACHE_TTL_MS);
        }
        if (payloadHasImages && !allowImages && !imageNoticeSent) {
          imageNoticeSent = true;
          onEvent({ type: 'notice', message: imagesDroppedNotice(imageDropReason ?? 'unsupported') });
        }
        if (initialAllowWebSearch && !allowWebSearch) {
          setSessionCache(NS_SEARCH_UNSUP, searchCacheKey, true, CAP_CACHE_TTL_MS);
        }
        if (initialAllowThinkingField && !allowThinkingField) {
          setSessionCache(NS_THINKING_FIELD_UNSUP, cacheKey, true, CAP_CACHE_TTL_MS);
        }
        if (initialAllowOrCache && !allowOrCache) {
          setSessionCache(NS_OR_CACHE_UNSUP, cacheKey, true, CAP_CACHE_TTL_MS);
        }
        attemptStart = i;
        res = current;
        break;
      }
      const message = await extractErrorMessage(current);
      lastErrorMessage = message;
      if (
        openRouter &&
        allowOrCache &&
        current.status === 400 &&
        /cache_control|ephemeral/i.test(message)
      ) {
        allowOrCache = false;
        i--;
        continue;
      }
      if (
        allowThinkingField &&
        reqBody.thinking !== undefined &&
        current.status === 400 &&
        // An error about another field must not turn thinking back on
        (/thinking/i.test(message) ||
          (/extra_forbidden|unrecognized|unknown field|additional properties|invalid/i.test(message) &&
            !/temperature|top_p|image|tool|search/i.test(message)))
      ) {
        allowThinkingField = false;
        i--;
        continue;
      }
      if (allowTemperature && reqBody.temperature !== undefined && isTemperatureRejection(current.status, message)) {
        allowTemperature = false;
        i--;
        continue;
      }
      const imageRejection = allowImages ? classifyImageRejection(current.status, message) : null;
      if (imageRejection) {
        allowImages = false;
        imageDropReason = imageRejection;
        i--; // Retry same mode without image attachments
        continue;
      }
      if (round === 0 && hasSearchTool && isWebSearchRejection(current.status, message)) {
        allowWebSearch = false;
        i--; // Retry same mode without web search tools
        continue;
      }
      if (i < totalAttempts - 1 && isReasoningRejection(current.status, message)) {
        continue;
      }
      onEvent({ type: 'error', code: classifyHttpError(current.status), message });
      return;
    }

    if (!res) {
      onEvent({ type: 'error', code: 'UNKNOWN', message: lastErrorMessage || rt('请求失败', 'Request failed') });
      return;
    }

    if (!res.body) {
      onEvent({ type: 'error', code: 'NETWORK', message: rt('服务端未返回可读流', 'Server did not return a readable stream') });
      return;
    }
    const nonStreamError = await detectNonStreamResponse(res);
    if (nonStreamError) {
      onEvent({ type: 'error', code: 'UNKNOWN', message: nonStreamError });
      return;
    }
    let roundFinish: StreamFinishReason | undefined;

    let roundText = '';
    let roundReasoning = '';
    let roundOutputTokens = 0;
    textOut.startRound(round);
    const leakedSearchGuard = createLeakedSearchCallGuard(
      (delta) => textOut.emit(delta),
      Boolean(payload.webSearch?.enabled && !forceNoToolsFallback && round < MAX_WEB_SEARCH_TOOL_ROUNDS),
    );
    const toolCallsByIndex = new Map<
      number,
      { id: string; name: string; arguments: string; extraContent?: unknown }
    >();

    for await (const msg of parseSSEStream(res.body, signal)) {
      if (msg.data === '[DONE]') {
        roundFinish = roundFinish ?? 'stop';
        break;
      }
      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(msg.data);
      } catch {
        continue;
      }

      // OpenRouter & some gateways report upstream failures in-band with HTTP 200
      const inStreamError = extractInStreamError(parsed);
      if (inStreamError) {
        onEvent({ type: 'error', code: 'UNKNOWN', message: inStreamError });
        return;
      }

      const usage = parsed.usage as
        | {
            prompt_tokens?: number;
            completion_tokens?: number;
            prompt_cache_hit_tokens?: number;
            prompt_tokens_details?: { cached_tokens?: number };
          }
        | undefined;
      if (usage && (usage.prompt_tokens || usage.completion_tokens)) {
        const cachedRaw =
          usage.prompt_tokens_details?.cached_tokens ?? usage.prompt_cache_hit_tokens;
        if (typeof usage.completion_tokens === 'number' && usage.completion_tokens > 0) {
          roundOutputTokens = usage.completion_tokens;
        }
        onEvent({
          type: 'usage',
          usage: {
            inputTokens: usage.prompt_tokens,
            outputTokens: totalOutputTokens + roundOutputTokens || usage.completion_tokens,
            cachedInputTokens:
              typeof cachedRaw === 'number' && cachedRaw > 0 ? cachedRaw : undefined,
          },
        });
      }

      const choices = parsed.choices as
        | Array<{
            finish_reason?: string | null;
            delta?: {
              content?: string | null;
              reasoning_content?: string | null;
              reasoning?: string | null;
              tool_calls?: Array<{
                index?: number;
                id?: string;
                function?: { name?: string; arguments?: string };
                extra_content?: unknown;
              }>;
              annotations?: Array<{
                type?: string;
                url_citation?: { url?: string; title?: string; content?: string };
              }>;
              server_tool_calls?: Array<{
                calls?: Array<{
                  action?: { queries?: string[] };
                  sources?: Array<{
                    url?: string;
                    title?: string | null;
                    snippet?: string | null;
                    site_name?: string | null;
                    published_at?: string | null;
                  }>;
                }>;
              }>;
            };
            message?: {
              annotations?: Array<{
                type?: string;
                url_citation?: { url?: string; title?: string; content?: string };
              }>;
            };
            server_tool_event?: {
              type?: string;
              call?: {
                action?: { queries?: string[] };
                sources?: Array<{
                  url?: string;
                  title?: string | null;
                  snippet?: string | null;
                  site_name?: string | null;
                  published_at?: string | null;
                }>;
              };
            };
          }>
        | undefined;
      const choice0 = choices?.[0];
      const chunkFinish = normalizeFinishReason(choice0?.finish_reason ?? undefined);
      if (chunkFinish) roundFinish = chunkFinish;

      // DeepSeek Chat Completions native search streaming progress & sources
      const toolEvent = choice0?.server_tool_event;
      if (toolEvent?.call) {
        const queries = Array.isArray(toolEvent.call.action?.queries)
          ? toolEvent.call.action.queries.filter((q): q is string => typeof q === 'string' && q.length > 0)
          : undefined;
        const evSources: WebSearchSource[] = [];
        if (Array.isArray(toolEvent.call.sources)) {
          for (const s of toolEvent.call.sources) {
            if (!s.url) continue;
            evSources.push(
              toWebSearchSource(s.url, {
                title: s.title,
                snippet: s.snippet,
                siteName: s.site_name,
                publishedDate: s.published_at,
              }),
            );
          }
        }
        if (evSources.length > 0 || (queries && queries.length > 0)) {
          onEvent({ type: 'web_sources', sources: evSources, queries });
        }
      }

      const delta = choice0?.delta;
      const msgAnnotations = choice0?.message?.annotations;

      // Collect URL citations / server_tool_calls from final chunk (DeepSeek & OpenRouter)
      const deltaSources: WebSearchSource[] = [];
      const deltaQueries: string[] = [];
      const allAnnotations = [
        ...(Array.isArray(delta?.annotations) ? delta.annotations : []),
        ...(Array.isArray(msgAnnotations) ? msgAnnotations : []),
      ];
      for (const ann of allAnnotations) {
        const cite = ann?.url_citation;
        if (cite?.url) {
          deltaSources.push({
            title: (cite.title || '').trim() || cite.url,
            url: cite.url,
            snippet: cite.content || undefined,
          });
        }
      }
      if (Array.isArray(delta?.server_tool_calls)) {
        for (const step of delta.server_tool_calls) {
          for (const call of step.calls || []) {
            if (Array.isArray(call.action?.queries)) {
              deltaQueries.push(...call.action.queries.filter((q): q is string => Boolean(q)));
            }
            for (const s of call.sources || []) {
              if (!s.url) continue;
              deltaSources.push(
                toWebSearchSource(s.url, {
                  title: s.title,
                  snippet: s.snippet,
                  siteName: s.site_name,
                  publishedDate: s.published_at,
                }),
              );
            }
          }
        }
      }
      if (deltaSources.length > 0 || deltaQueries.length > 0) {
        onEvent({
          type: 'web_sources',
          sources: deltaSources,
          queries: deltaQueries.length > 0 ? deltaQueries : undefined,
        });
      }

      if (!delta) continue;

      if (Array.isArray(delta.tool_calls)) {
        for (const tc of delta.tool_calls) {
          const idx = typeof tc.index === 'number' ? tc.index : toolCallsByIndex.size;
          const existing = toolCallsByIndex.get(idx) || {
            id: tc.id || `call_${round}_${idx}`,
            name: '',
            arguments: '',
          };
          if (tc.id) existing.id = tc.id;
          if (tc.function?.name && tc.function.name !== existing.name) {
            existing.name += tc.function.name;
          }
          if (tc.function?.arguments) existing.arguments += tc.function.arguments;
          if (tc.extra_content) existing.extraContent = tc.extra_content;
          toolCallsByIndex.set(idx, existing);
        }
      }

      const content = readContentDelta(delta.content);
      const thinkingDelta = delta.reasoning_content || delta.reasoning || content.thinking;
      if (thinkingDelta) {
        roundReasoning += thinkingDelta;
        onEvent({ type: 'thinking', delta: thinkingDelta });
      }
      if (content.text) {
        roundText += content.text;
        leakedSearchGuard.push(content.text);
      }
    }

    const leakedSearchQuery = leakedSearchGuard.finalize();

    totalOutputTokens += roundOutputTokens;
    const pendingCalls = Array.from(toolCallsByIndex.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([, v]) => v)
      .filter((c) => c.name);

    if (
      !forceNoToolsFallback &&
      pendingCalls.length > 0 &&
      payload.webSearch?.toolEngine &&
      round < MAX_WEB_SEARCH_TOOL_ROUNDS
    ) {
      const assistantToolMsg: Record<string, unknown> = {
        role: 'assistant',
        content: roundText || null,
        tool_calls: pendingCalls.map((c) => ({
          id: c.id,
          type: 'function',
          function: { name: c.name, arguments: c.arguments || '{}' },
          // Gemini 3 rejects the next round when its thought signature is missing
          ...(c.extraContent ? { extra_content: c.extraContent } : {}),
        })),
      };
      if (roundReasoning) {
        assistantToolMsg.reasoning_content = roundReasoning;
      }
      extraMessages.push(assistantToolMsg);
      const isLastSearchExecutionRound = round === MAX_WEB_SEARCH_TOOL_ROUNDS - 1;
      for (let ci = 0; ci < pendingCalls.length; ci++) {
        const call = pendingCalls[ci];
        let output =
          call.name === WEB_SEARCH_TOOL_NAME
            ? await executeWebSearchToolCall({
                config: payload.webSearch,
                rawArgs: call.arguments,
                onEvent,
                signal,
              })
            : `Unsupported tool "${call.name}".`;
        if (call.name === WEB_SEARCH_TOOL_NAME && output) {
          collectedToolResults.push(output);
        }
        if (isLastSearchExecutionRound && ci === pendingCalls.length - 1) {
          output +=
            '\n\n[System note: Web search budget reached. Do not call web_search again; synthesize a complete final answer now based on the search results above.]';
        }
        extraMessages.push({
          role: 'tool',
          tool_call_id: call.id,
          content: output,
        });
      }
      continue;
    }

    // Recover when a model (e.g. DeepSeek in non-thinking mode) leaks raw XML/DSML
    // `<invoke name="web_search">...</invoke>` markup into plain assistant text instead of structured tool calls.
    if (
      leakedSearchQuery &&
      !forceNoToolsFallback &&
      payload.webSearch?.enabled &&
      round < MAX_WEB_SEARCH_TOOL_ROUNDS
    ) {
      const searchOutput = await executeWebSearchToolCall({
        config: buildFallbackSearchConfig(payload.webSearch),
        rawArgs: { query: leakedSearchQuery },
        onEvent,
        signal,
      });
      forceNoToolsFallback = true;
      extraMessages.push(
        {
          role: 'assistant',
          content: '已完成联网检索，正在整理搜索结果。',
        },
        {
          role: 'user',
          content:
            '以下是已完成联网搜索获取到的参考资料，请直接综合这些资料与前文内容完整回答我的问题，不要输出工具调用标签或再调用任何工具：\n\n' +
            searchOutput,
        },
      );
      continue;
    }

    // Some OpenAI-compatible proxies (e.g. DeepSeek relays) ignore `tool_choice: 'none'` or return
    // empty visible text on the final tool round. Fall back once to a plain tool-free synthesis turn
    // using the search results we already fetched instead of failing with an empty response.
    if (
      isFinalToolRound &&
      !forceNoToolsFallback &&
      !roundText.trim() &&
      collectedToolResults.length > 0
    ) {
      forceNoToolsFallback = true;
      // Keep strict user -> assistant -> user alternation for proxies that reject consecutive user turns
      extraMessages = [
        {
          role: 'assistant',
          content: '已完成联网检索，正在整理搜索结果。',
        },
        {
          role: 'user',
          content:
            '以下是已完成联网搜索获取到的参考资料，请直接综合这些资料与前文内容完整回答我的问题，不要再调用任何工具：\n\n' +
            collectedToolResults.join('\n\n'),
        },
      ];
      continue;
    }

    onEvent({ type: 'done', finishReason: roundFinish ?? 'interrupted' });
    return;
  }

  onEvent({ type: 'done' });
}

export async function testOpenAI(profile: ProviderProfile, signal: AbortSignal): Promise<Response> {
  const mode = resolveOpenAIApiMode(profile);
  const endpoint = resolveOpenAIEndpoint(profile.baseUrl, mode);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  const apiKey = resolveEffectiveApiKey(profile);
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }

  const reasoning = isReasoningSeries(profile.model);
  const deepseek = isDeepSeekProfile(profile);

  if (mode === 'responses') {
    const body: Record<string, unknown> = {
      model: profile.model,
      input: 'ping',
      max_output_tokens: 16,
      stream: false,
      store: false,
      ...(deepseek ? { reasoning: { effort: 'none' } } : {}),
    };
    return fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal,
    });
  }

  const body: Record<string, unknown> = {
    model: profile.model,
    messages: [{ role: 'user', content: 'ping' }],
    stream: false,
    ...(reasoning
      ? { max_completion_tokens: 16 }
      : {
          max_tokens: 16,
          ...(deepseek ? { thinking: { type: 'disabled' } } : {}),
        }),
  };

  return fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal,
  });
}

export async function fetchOpenAIModels(
  profile: ProviderProfile,
  signal: AbortSignal,
): Promise<FetchedModelItem[]> {
  const endpoint = resolveOpenAIModelsEndpoint(profile.baseUrl);
  const headers: Record<string, string> = {};
  const apiKey = resolveEffectiveApiKey(profile);
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }

  const res = await fetch(endpoint, { method: 'GET', headers, signal });
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res));
  }

  const json = (await res.json()) as {
    data?: Array<{
      id?: string;
      name?: string;
      display_name?: string;
      context_length?: number;
      context_window?: number;
      max_context_length?: number;
      max_output_tokens?: number;
      max_completion_tokens?: number;
      top_provider?: {
        context_length?: number;
        max_completion_tokens?: number;
      };
    }>;
    models?: Array<{
      id?: string;
      name?: string;
      display_name?: string;
      context_length?: number;
      context_window?: number;
      max_context_length?: number;
      max_output_tokens?: number;
      max_completion_tokens?: number;
      top_provider?: {
        context_length?: number;
        max_completion_tokens?: number;
      };
    }>;
  };
  const rawList = Array.isArray(json.data)
    ? json.data
    : Array.isArray(json.models)
      ? json.models
      : [];

  const pickPositive = (min: number, ...vals: Array<number | undefined>): number | undefined => {
    for (const v of vals) {
      if (typeof v === 'number' && Number.isFinite(v) && v >= min) {
        return Math.round(v);
      }
    }
    return undefined;
  };

  const seen = new Set<string>();
  const models: FetchedModelItem[] = [];
  for (const item of rawList) {
    const id = (item.id || item.name || '').trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const contextWindow = pickPositive(
      4096,
      item.context_length,
      item.context_window,
      item.max_context_length,
      item.top_provider?.context_length,
    );
    const maxOutputTokens = pickPositive(
      256,
      item.top_provider?.max_completion_tokens,
      item.max_output_tokens,
      item.max_completion_tokens,
    );
    const displayName = typeof item.display_name === 'string' ? item.display_name.trim() : '';
    const label = displayName && displayName !== id ? displayName : undefined;
    models.push({
      id,
      ...(label ? { label } : {}),
      ...(contextWindow ? { contextWindow } : {}),
      ...(maxOutputTokens ? { maxOutputTokens } : {}),
    });
  }
  return models.sort((a, b) => a.id.localeCompare(b.id));
}
