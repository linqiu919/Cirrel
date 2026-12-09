import type {
  FetchedModelItem,
  LLMRequestPayload,
  OpenAIApiMode,
  ProviderProfile,
  StreamEvent,
  WebSearchSource,
} from '../../types';
import { isDeepSeekOfficialUrl } from '../defaults';
import { classifyHttpError, extractErrorMessage, parseSSEStream } from './sse';

export function resolveOpenAIApiMode(profile: ProviderProfile): OpenAIApiMode {
  if (profile.openaiApiMode === 'responses') return 'responses';
  const trimmed = (profile.baseUrl || '').trim().replace(/\/+$/, '');
  if (trimmed.endsWith('/responses')) return 'responses';
  return 'chat';
}

function resolveEndpoint(baseUrl: string, mode: OpenAIApiMode = 'chat'): string {
  let trimmed = (baseUrl || 'https://api.openai.com/v1').trim().replace(/\/+$/, '');
  if (mode === 'responses') {
    if (trimmed.endsWith('/responses')) return trimmed;
    if (trimmed.endsWith('/chat/completions')) {
      trimmed = trimmed.slice(0, -'/chat/completions'.length);
    }
    return `${trimmed}/responses`;
  }
  if (trimmed.endsWith('/chat/completions')) return trimmed;
  if (trimmed.endsWith('/responses')) {
    trimmed = trimmed.slice(0, -'/responses'.length);
  }
  return `${trimmed}/chat/completions`;
}

function resolveModelsEndpoint(baseUrl: string): string {
  let trimmed = (baseUrl || 'https://api.openai.com/v1').trim().replace(/\/+$/, '');
  if (trimmed.endsWith('/chat/completions')) {
    trimmed = trimmed.slice(0, -'/chat/completions'.length);
  } else if (trimmed.endsWith('/responses')) {
    trimmed = trimmed.slice(0, -'/responses'.length);
  }
  if (trimmed.endsWith('/models')) return trimmed;
  return `${trimmed}/models`;
}

function stripModelPrefix(model: string): string {
  const trimmed = model.trim();
  const slashIdx = trimmed.lastIndexOf('/');
  return slashIdx >= 0 ? trimmed.slice(slashIdx + 1) : trimmed;
}

function isReasoningSeries(model: string): boolean {
  const base = stripModelPrefix(model);
  return /^(o1|o3|o4|gpt-5|gpt-6)($|[-.])/i.test(base);
}

function isOSeries(model: string): boolean {
  const base = stripModelPrefix(model);
  return /^(o1|o3|o4)($|[-.])/i.test(base);
}

function isDeepSeekProfile(profile: ProviderProfile): boolean {
  return (
    /deepseek/i.test(profile.baseUrl) ||
    /deepseek/i.test(profile.model)
  );
}

function isOpenRouter(baseUrl: string): boolean {
  return /^https?:\/\/([^/]+\.)?openrouter\.ai(\/|$)/i.test(baseUrl.trim());
}

function isOfficialOpenAI(baseUrl: string): boolean {
  return /^https?:\/\/api\.openai\.com(\/|$)/i.test(baseUrl.trim());
}

type OpenRouterOffMode = 'disabled' | 'minimal' | 'low' | 'exclude';
type ResponsesReasoningMode = 'auto' | 'none' | 'minimal' | 'low' | 'omit';
const openRouterOffModeCache = new Map<string, OpenRouterOffMode>();
const responsesReasoningCache = new Map<string, ResponsesReasoningMode>();
const nativeSearchUnsupportedCache = new Set<string>();
const visionUnsupportedCache = new Set<string>();

function isWebSearchRejection(status: number, message: string): boolean {
  return (
    status === 400 &&
    /tool|deepseek_web_search|plugin|web_search|search|unsupported|invalid/i.test(message)
  );
}

function isVisionRejection(status: number, message: string): boolean {
  return (
    status === 400 &&
    /image_url|input_image|image|vision|multimodal|unknown variant|expected a string|content.*string/i.test(
      message,
    )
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
    /reasoning|thinking|mandatory|effort|disabled|summary|organization must be verified/i.test(
      message,
    )
  );
}

function buildBody(
  payload: LLMRequestPayload,
  stream: boolean,
  openRouterOffMode: OpenRouterOffMode = 'disabled',
  allowNativeWebSearch = true,
  allowImages = true,
): Record<string, unknown> {
  const { profile, systemPrompt, messages } = payload;
  const fullMessages = [
    ...(systemPrompt.trim() ? [{ role: 'system', content: systemPrompt }] : []),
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
  ];

  const openRouter = isOpenRouter(profile.baseUrl);
  const reasoning = isReasoningSeries(profile.model);
  const deepseek = isDeepSeekProfile(profile);
  const deepseekOfficial = isDeepSeekOfficialUrl(profile.baseUrl);
  const wantNativeWebSearch = Boolean(
    allowNativeWebSearch && payload.webSearch?.enabled && payload.webSearch?.native,
  );
  const body: Record<string, unknown> = {
    model: profile.model,
    messages: fullMessages,
    stream,
  };

  if (stream) {
    body.stream_options = { include_usage: true };
  }

  if (openRouter) {
    body.max_tokens = profile.maxTokens;
    if (!isOSeries(profile.model)) {
      body.temperature = profile.temperature;
    }
    // OpenRouter unifies reasoning control across OpenAI, Anthropic, Gemini & DeepSeek
    body.reasoning = profile.thinkingEnabled
      ? { enabled: true }
      : buildOpenRouterOffReasoning(openRouterOffMode);
    if (wantNativeWebSearch) {
      body.plugins = [{ id: 'web', max_results: 5 }];
    }
    return body;
  }

  if (reasoning) {
    body.max_completion_tokens = profile.maxTokens;
    if (profile.thinkingEnabled) {
      body.reasoning_effort = 'medium';
    } else if (/^gpt-[56]($|[-.])/i.test(stripModelPrefix(profile.model))) {
      body.reasoning_effort = 'minimal';
    } else {
      body.reasoning_effort = 'low';
    }
  } else {
    body.temperature = profile.temperature;
    body.max_tokens = profile.maxTokens;
    if (deepseek) {
      // DeepSeek enables thinking by default; pass explicit disabled/enabled toggle
      body.thinking = { type: profile.thinkingEnabled ? 'enabled' : 'disabled' };
      if (wantNativeWebSearch && deepseekOfficial) {
        body.tools = [{ type: 'deepseek_web_search' }];
      }
    } else if (profile.thinkingEnabled && !isOfficialOpenAI(profile.baseUrl)) {
      // Allow manual thinking opt-in for OpenAI-compatible gateways/providers
      body.thinking = { type: 'enabled' };
    }
  }

  return body;
}

function buildResponsesBody(
  payload: LLMRequestPayload,
  stream: boolean,
  reasoningMode: ResponsesReasoningMode = 'auto',
  allowNativeWebSearch = true,
  allowImages = true,
): Record<string, unknown> {
  const { profile, systemPrompt, messages } = payload;
  const input = messages.map((m) => {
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
  });

  const openRouter = isOpenRouter(profile.baseUrl);
  const reasoning = isReasoningSeries(profile.model);
  const deepseek = isDeepSeekProfile(profile);
  const deepseekOfficial = isDeepSeekOfficialUrl(profile.baseUrl);
  const officialOpenAI = isOfficialOpenAI(profile.baseUrl);
  const wantNativeWebSearch = Boolean(
    allowNativeWebSearch && payload.webSearch?.enabled && payload.webSearch?.native,
  );

  const body: Record<string, unknown> = {
    model: profile.model,
    input,
    max_output_tokens: Math.max(16, profile.maxTokens),
    stream,
    store: false,
  };

  if (systemPrompt.trim()) {
    body.instructions = systemPrompt;
  }

  if (deepseek) {
    body.temperature = profile.temperature;
    if (profile.thinkingEnabled) {
      body.reasoning = { effort: 'high' };
    } else if (reasoningMode !== 'omit') {
      body.reasoning = { effort: reasoningMode === 'auto' ? 'none' : reasoningMode };
    }
    if (wantNativeWebSearch && deepseekOfficial) {
      // DeepSeek Web Tools: deepseek_web_search works on both deepseek-flash and deepseek-v4-pro
      body.tools = [{ type: 'deepseek_web_search' }];
    }
    return body;
  }

  if (openRouter) {
    if (!isOSeries(profile.model)) {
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
    }
    return body;
  }

  if (reasoning) {
    if (profile.thinkingEnabled) {
      // Fall back to omitting `summary` if org isn't verified for reasoning summaries
      body.reasoning =
        reasoningMode === 'omit' ? { effort: 'medium' } : { effort: 'medium', summary: 'auto' };
    } else if (reasoningMode !== 'omit') {
      const defaultEffort = /^gpt-[56]($|[-.])/i.test(stripModelPrefix(profile.model))
        ? 'minimal'
        : 'low';
      body.reasoning = {
        effort: reasoningMode === 'auto' ? defaultEffort : reasoningMode,
      };
    }
  } else {
    body.temperature = profile.temperature;
    if (profile.thinkingEnabled && !officialOpenAI && reasoningMode !== 'omit') {
      body.reasoning = { effort: 'high' };
    }
  }

  if (wantNativeWebSearch && officialOpenAI) {
    body.tools = [{ type: 'web_search' }];
  }

  return body;
}

interface ResponsesOutputItem {
  type?: string;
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
        sources.push({
          title: (s.title || '').trim() || s.url,
          url: s.url,
          snippet: s.snippet || undefined,
          siteName: s.site_name || undefined,
          publishedDate: s.published_at || undefined,
        });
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
  const endpoint = resolveEndpoint(payload.profile.baseUrl, 'responses');
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (payload.profile.apiKey.trim()) {
    headers.Authorization = `Bearer ${payload.profile.apiKey.trim()}`;
  }

  const cacheKey = `responses::${endpoint}::${payload.profile.model.trim()}`;
  const reasoningCacheKey = `${cacheKey}::${payload.profile.thinkingEnabled ? 'on' : 'off'}`;
  const fallbackModes: ResponsesReasoningMode[] = payload.profile.thinkingEnabled
    ? ['auto', 'omit']
    : ['auto', 'minimal', 'low', 'omit'];
  const cachedMode = responsesReasoningCache.get(reasoningCacheKey);
  const startIdx = cachedMode ? fallbackModes.indexOf(cachedMode) : 0;
  const attempts = fallbackModes.slice(startIdx >= 0 ? startIdx : 0);

  let res: Response | null = null;
  let lastErrorMessage = '';
  let allowNativeWebSearch =
    Boolean(payload.webSearch?.enabled && payload.webSearch?.native) &&
    !nativeSearchUnsupportedCache.has(cacheKey);
  const payloadHasImages = payload.messages.some(
    (m) => m.role === 'user' && Array.isArray(m.images) && m.images.length > 0,
  );
  let allowImages = payloadHasImages && !visionUnsupportedCache.has(cacheKey);

  for (let i = 0; i < attempts.length; i++) {
    const mode = attempts[i];
    const reqBody = buildResponsesBody(payload, true, mode, allowNativeWebSearch, allowImages);
    const hasNativeTool = Boolean(reqBody.tools);
    const current = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(reqBody),
      signal,
    });
    if (current.ok) {
      if (mode !== 'auto') {
        responsesReasoningCache.set(reasoningCacheKey, mode);
      }
      res = current;
      break;
    }
    const message = await extractErrorMessage(current);
    lastErrorMessage = message;
    if (allowImages && isVisionRejection(current.status, message)) {
      visionUnsupportedCache.add(cacheKey);
      allowImages = false;
      i--;
      continue;
    }
    if (hasNativeTool && isWebSearchRejection(current.status, message)) {
      nativeSearchUnsupportedCache.add(cacheKey);
      allowNativeWebSearch = false;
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
    onEvent({ type: 'error', code: 'UNKNOWN', message: lastErrorMessage || '请求失败' });
    return;
  }
  if (!res.body) {
    onEvent({ type: 'error', code: 'NETWORK', message: '服务端未返回可读流' });
    return;
  }

  let emittedText = false;

  for await (const msg of parseSSEStream(res.body, signal)) {
    if (msg.data === '[DONE]') break;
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
      if (delta) {
        emittedText = true;
        onEvent({ type: 'text', delta });
      }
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
      const { sources, queries } = collectResponsesItemSources(
        parsed.item as ResponsesOutputItem | undefined,
      );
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
      const errMsg = respObj?.error?.message || '响应生成失败';
      onEvent({ type: 'error', code: 'UNKNOWN', message: errMsg });
      return;
    }

    if (eventType === 'error') {
      const errObj = parsed.error as { message?: string } | undefined;
      const errMsg =
        errObj?.message ||
        (typeof parsed.message === 'string' ? parsed.message : '') ||
        '流式响应出错';
      onEvent({ type: 'error', code: 'UNKNOWN', message: errMsg });
      return;
    }

    if (eventType === 'response.completed' || eventType === 'response.incomplete') {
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
        if (input_tokens || output_tokens) {
          onEvent({
            type: 'usage',
            usage: {
              inputTokens: input_tokens,
              outputTokens: output_tokens,
              cachedInputTokens:
                typeof cachedInputTokens === 'number' && cachedInputTokens > 0
                  ? cachedInputTokens
                  : undefined,
            },
          });
        }
      }

      if (Array.isArray(respObj?.output)) {
        const finalSources: WebSearchSource[] = [];
        const finalQueries: string[] = [];
        for (const item of respObj.output) {
          const collected = collectResponsesItemSources(item);
          finalSources.push(...collected.sources);
          finalQueries.push(...collected.queries);
          if (!emittedText && item?.type === 'message' && Array.isArray(item.content)) {
            for (const part of item.content) {
              if (part?.type === 'output_text' && typeof part.text === 'string' && part.text) {
                emittedText = true;
                onEvent({ type: 'text', delta: part.text });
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

  const endpoint = resolveEndpoint(payload.profile.baseUrl, 'chat');
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (payload.profile.apiKey.trim()) {
    headers.Authorization = `Bearer ${payload.profile.apiKey.trim()}`;
  }

  const openRouter = isOpenRouter(payload.profile.baseUrl);
  const cacheKey = `${endpoint}::${payload.profile.model.trim()}`;
  const offModes: OpenRouterOffMode[] = ['disabled', 'minimal', 'low', 'exclude'];
  const startMode =
    openRouter && !payload.profile.thinkingEnabled
      ? (openRouterOffModeCache.get(cacheKey) ?? 'disabled')
      : 'disabled';
  const startIdx = offModes.indexOf(startMode);
  const attempts =
    openRouter && !payload.profile.thinkingEnabled
      ? offModes.slice(startIdx >= 0 ? startIdx : 0)
      : (['disabled'] as OpenRouterOffMode[]);

  let res: Response | null = null;
  let lastErrorMessage = '';
  let allowNativeWebSearch =
    Boolean(payload.webSearch?.enabled && payload.webSearch?.native) &&
    !nativeSearchUnsupportedCache.has(cacheKey);
  const payloadHasImages = payload.messages.some(
    (m) => m.role === 'user' && Array.isArray(m.images) && m.images.length > 0,
  );
  let allowImages = payloadHasImages && !visionUnsupportedCache.has(cacheKey);

  for (let i = 0; i < attempts.length; i++) {
    const mode = attempts[i];
    const reqBody = buildBody(payload, true, mode, allowNativeWebSearch, allowImages);
    const hasNativeTool = Boolean(reqBody.tools || reqBody.plugins);
    const current = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(reqBody),
      signal,
    });
    if (current.ok) {
      if (openRouter && !payload.profile.thinkingEnabled && mode !== 'disabled') {
        openRouterOffModeCache.set(cacheKey, mode);
      }
      res = current;
      break;
    }
    const message = await extractErrorMessage(current);
    lastErrorMessage = message;
    if (allowImages && isVisionRejection(current.status, message)) {
      visionUnsupportedCache.add(cacheKey);
      allowImages = false;
      i--; // Retry same mode without image attachments
      continue;
    }
    if (hasNativeTool && isWebSearchRejection(current.status, message)) {
      nativeSearchUnsupportedCache.add(cacheKey);
      allowNativeWebSearch = false;
      i--; // Retry same mode without native web search tools
      continue;
    }
    if (i < attempts.length - 1 && isReasoningRejection(current.status, message)) {
      continue;
    }
    onEvent({ type: 'error', code: classifyHttpError(current.status), message });
    return;
  }

  if (!res) {
    onEvent({ type: 'error', code: 'UNKNOWN', message: lastErrorMessage || '请求失败' });
    return;
  }

  if (!res.body) {
    onEvent({ type: 'error', code: 'NETWORK', message: '服务端未返回可读流' });
    return;
  }

  for await (const msg of parseSSEStream(res.body, signal)) {
    if (msg.data === '[DONE]') break;
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(msg.data);
    } catch {
      continue;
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
      onEvent({
        type: 'usage',
        usage: {
          inputTokens: usage.prompt_tokens,
          outputTokens: usage.completion_tokens,
          cachedInputTokens:
            typeof cachedRaw === 'number' && cachedRaw > 0 ? cachedRaw : undefined,
        },
      });
    }

    const choices = parsed.choices as
      | Array<{
          delta?: {
            content?: string | null;
            reasoning_content?: string | null;
            reasoning?: string | null;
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
          evSources.push({
            title: (s.title || '').trim() || s.url,
            url: s.url,
            snippet: s.snippet || undefined,
            siteName: s.site_name || undefined,
            publishedDate: s.published_at || undefined,
          });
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
            deltaSources.push({
              title: (s.title || '').trim() || s.url,
              url: s.url,
              snippet: s.snippet || undefined,
              siteName: s.site_name || undefined,
              publishedDate: s.published_at || undefined,
            });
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

    const thinkingDelta = delta.reasoning_content || delta.reasoning;
    if (thinkingDelta) {
      onEvent({ type: 'thinking', delta: thinkingDelta });
    }
    if (delta.content) {
      onEvent({ type: 'text', delta: delta.content });
    }
  }

  onEvent({ type: 'done' });
}

export async function testOpenAI(profile: ProviderProfile, signal: AbortSignal): Promise<Response> {
  const mode = resolveOpenAIApiMode(profile);
  const endpoint = resolveEndpoint(profile.baseUrl, mode);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (profile.apiKey.trim()) {
    headers.Authorization = `Bearer ${profile.apiKey.trim()}`;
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
          max_tokens: 8,
          temperature: 0,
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
  const endpoint = resolveModelsEndpoint(profile.baseUrl);
  const headers: Record<string, string> = {};
  if (profile.apiKey.trim()) {
    headers.Authorization = `Bearer ${profile.apiKey.trim()}`;
  }

  const res = await fetch(endpoint, { method: 'GET', headers, signal });
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res));
  }

  const json = (await res.json()) as {
    data?: Array<{ id?: string; name?: string }>;
    models?: Array<{ id?: string; name?: string }>;
  };
  const rawList = Array.isArray(json.data)
    ? json.data
    : Array.isArray(json.models)
      ? json.models
      : [];

  const seen = new Set<string>();
  const models: FetchedModelItem[] = [];
  for (const item of rawList) {
    const id = (item.id || item.name || '').trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    models.push({ id });
  }
  return models.sort((a, b) => a.id.localeCompare(b.id));
}
