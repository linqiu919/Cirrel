import type {
  FetchedModelItem,
  LLMRequestPayload,
  ProviderProfile,
  StreamEvent,
  WebSearchSource,
} from '../../types';
import { isDeepSeekOfficialUrl } from '../defaults';
import { isMagpieProfile, resolveEffectiveApiKey } from '../magpie';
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
import { resolveAnthropicEndpoint, resolveAnthropicModelsEndpoint } from './endpoints';


function buildHeaders(profile: ProviderProfile): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    'x-api-key': resolveEffectiveApiKey(profile),
    'anthropic-version': '2023-06-01',
    'anthropic-dangerous-direct-browser-access': 'true',
  };
}

type AnthropicCacheMode = 'auto' | 'system-block' | 'none';
type AnthropicThinkingOnMode = 'adaptive-summarized' | 'adaptive' | 'enabled' | 'omit';
type AnthropicThinkingOffMode = 'disabled' | 'between_tools' | 'omit';
const CAP_CACHE_TTL_MS = 30 * 60 * 1000;
const NS_ANTH_ON = 'anth_think_on';
const NS_ANTH_OFF = 'anth_think_off';
const NS_ANTH_TEMP = 'anth_temp_unsup';
const NS_ANTH_SEARCH = 'anth_search_unsup';
const NS_ANTH_VISION = 'anth_vision_unsup';
const NS_ANTH_CACHE = 'anth_cache_mode';

function isClaudeAdaptivePreferred(model: string): boolean {
  const m = model.trim().toLowerCase();
  if (!m.includes('claude')) return false;
  // Claude 4.6+ / 5+ / Fable / Mythos support adaptive thinking (4.7+ / 5+ reject legacy enabled)
  return (
    /(?:sonnet|opus|haiku|fable|mythos)[-_](?:4[.-][6-9]|[5-9])/.test(m) ||
    /claude[-_](?:fable|mythos)/.test(m) ||
    /claude[-_](?:4[.-][6-9]|[5-9])/.test(m)
  );
}

function isClaudeMandatoryThinking(model: string): boolean {
  const m = model.trim().toLowerCase();
  if (!m.includes('claude')) return false;
  // Opus 5.5+, Fable 5+, Mythos 5+/Preview cannot disable thinking
  return /opus[-_]5[.-][5-9]/.test(m) || /claude[-_](?:fable|mythos)/.test(m);
}

function isClaudeBetweenToolsOff(model: string): boolean {
  const m = model.trim().toLowerCase();
  return m.includes('claude') && /sonnet[-_]5[.-]5/.test(m);
}

function supportsExplicitThinkingDisable(profile: ProviderProfile): boolean {
  return (
    isDeepSeekProfile(profile) ||
    /claude[-_](?:3[.-]7|(?:sonnet|opus|haiku|fable|mythos)[-_][4-9]|[4-9])/.test(
      profile.model.trim().toLowerCase(),
    )
  );
}

function mergeAnthropicMessages(
  rawMessages: Array<{ role: string; content: string | Array<Record<string, unknown>> }>,
): Array<Record<string, unknown>> {
  const merged: Array<{ role: string; content: string | Array<Record<string, unknown>> }> = [];
  for (const msg of rawMessages) {
    const prev = merged[merged.length - 1];
    if (prev && prev.role === msg.role) {
      if (typeof prev.content === 'string' && typeof msg.content === 'string') {
        prev.content = `${prev.content}\n\n${msg.content}`;
      } else {
        const prevBlocks =
          typeof prev.content === 'string'
            ? [{ type: 'text', text: prev.content }]
            : prev.content;
        const nextBlocks =
          typeof msg.content === 'string' ? [{ type: 'text', text: msg.content }] : msg.content;
        prev.content = [...prevBlocks, ...nextBlocks];
      }
    } else {
      merged.push({ role: msg.role, content: msg.content });
    }
  }
  return merged;
}

function buildBody(
  payload: LLMRequestPayload,
  thinkingOnMode: AnthropicThinkingOnMode,
  thinkingOffMode: AnthropicThinkingOffMode,
  allowTemperature = true,
  allowWebSearch = true,
  allowImages = true,
  cacheMode: AnthropicCacheMode = 'auto',
  extraMessages: Array<Record<string, unknown>> = [],
  disableToolChoice = false,
): Record<string, unknown> {
  const { profile, systemPrompt, messages } = payload;
  const baseMessages = mergeAnthropicMessages(
    messages.map((m) => {
      if (allowImages && m.role === 'user' && m.images && m.images.length > 0) {
        return {
          role: m.role,
          content: [
            ...m.images.map((img) => ({
              type: 'image',
              source: {
                type: 'base64',
                media_type: img.mimeType,
                data: img.base64,
              },
            })),
            { type: 'text', text: m.content },
          ],
        };
      }
      return { role: m.role, content: m.content };
    }),
  );
  const body: Record<string, unknown> = {
    model: profile.model,
    messages: [...baseMessages, ...extraMessages],
    stream: true,
  };

  if (cacheMode === 'auto') {
    // Official Anthropic automatic caching: advances breakpoint across multi-turn conversations
    body.cache_control = { type: 'ephemeral' };
    if (systemPrompt.trim()) {
      body.system = systemPrompt;
    }
  } else if (cacheMode === 'system-block') {
    // Block-level fallback for proxies/relays that only support explicit system cache_control
    if (systemPrompt.trim()) {
      body.system = [
        {
          type: 'text',
          text: systemPrompt,
          cache_control: { type: 'ephemeral' },
        },
      ];
    }
  } else if (systemPrompt.trim()) {
    body.system = systemPrompt;
  }

  if (allowWebSearch && payload.webSearch?.enabled) {
    if (payload.webSearch.native && isDeepSeekOfficialUrl(profile.baseUrl)) {
      body.tools = [{ type: 'deepseek_web_search', name: 'deepseek_web_search' }];
    } else if (payload.webSearch.native && isMagpieProfile(profile)) {
      // Magpie gateway handles Anthropic standard web_search_20250305 across all upstreams
      body.tools = [{ type: 'web_search_20250305', name: 'web_search' }];
    } else if (!payload.webSearch.native && payload.webSearch.toolEngine) {
      body.tools = [
        {
          name: WEB_SEARCH_TOOL_NAME,
          description: WEB_SEARCH_TOOL_DESCRIPTION,
          input_schema: WEB_SEARCH_TOOL_PARAMETERS,
        },
      ];
      if (disableToolChoice) {
        body.tool_choice = { type: 'none' };
      }
    }
  }

  if (profile.thinkingEnabled) {
    if (thinkingOnMode === 'adaptive-summarized') {
      body.max_tokens = profile.maxTokens;
      body.thinking = { type: 'adaptive', display: 'summarized' };
    } else if (thinkingOnMode === 'adaptive') {
      body.max_tokens = profile.maxTokens;
      body.thinking = { type: 'adaptive' };
    } else if (thinkingOnMode === 'enabled') {
      const budget = Math.max(1024, profile.thinkingBudget ?? 2048);
      body.max_tokens = Math.max(profile.maxTokens, budget + 512);
      body.thinking = { type: 'enabled', budget_tokens: budget };
    } else {
      body.max_tokens = profile.maxTokens;
    }
  } else {
    body.max_tokens = profile.maxTokens;
    if (allowTemperature) {
      body.temperature = Math.min(1, Math.max(0, profile.temperature));
    }
    if (thinkingOffMode === 'between_tools') {
      body.thinking = { type: 'between_tools' };
    } else if (thinkingOffMode === 'disabled') {
      body.thinking = { type: 'disabled' };
    }
  }

  return body;
}

export async function streamAnthropic(
  payload: LLMRequestPayload,
  onEvent: (event: StreamEvent) => void,
  signal: AbortSignal,
): Promise<void> {
  await hydrateSessionCache();
  const endpoint = resolveAnthropicEndpoint(payload.profile.baseUrl);
  const cacheKey = `${endpoint}::${payload.profile.model.trim()}`;
  const searchCacheKey = `${cacheKey}::${payload.webSearch?.native ? 'native' : 'tool'}`;
  const isDeepSeek = isDeepSeekProfile(payload.profile);

  const onFallbackModes: AnthropicThinkingOnMode[] =
    !isDeepSeek && isClaudeAdaptivePreferred(payload.profile.model)
      ? ['adaptive-summarized', 'adaptive', 'enabled', 'omit']
      : ['enabled', 'adaptive-summarized', 'adaptive', 'omit'];
  const cachedOnMode = getSessionCache<AnthropicThinkingOnMode>(NS_ANTH_ON, cacheKey);
  let onIdx = cachedOnMode ? Math.max(0, onFallbackModes.indexOf(cachedOnMode)) : 0;

  const offFallbackModes: AnthropicThinkingOffMode[] = (() => {
    if (!supportsExplicitThinkingDisable(payload.profile) || isClaudeMandatoryThinking(payload.profile.model)) {
      return ['omit'];
    }
    if (isClaudeBetweenToolsOff(payload.profile.model)) {
      return ['between_tools', 'omit'];
    }
    return ['disabled', 'omit'];
  })();
  const cachedOffMode = getSessionCache<AnthropicThinkingOffMode>(NS_ANTH_OFF, cacheKey);
  let offIdx = cachedOffMode ? Math.max(0, offFallbackModes.indexOf(cachedOffMode)) : 0;

  const initialAllowTemperature =
    !isClaudeSamplingRestricted(payload.profile.model) &&
    !hasSessionCache(NS_ANTH_TEMP, cacheKey);
  let allowTemperature = initialAllowTemperature;
  const initialAllowWebSearch =
    Boolean(payload.webSearch?.enabled) &&
    !hasSessionCache(NS_ANTH_SEARCH, searchCacheKey);
  let allowWebSearch = initialAllowWebSearch;
  const payloadHasImages = payload.messages.some(
    (m) => m.role === 'user' && Array.isArray(m.images) && m.images.length > 0,
  );
  const initialAllowImages = payloadHasImages && !hasSessionCache(NS_ANTH_VISION, cacheKey);
  let allowImages = initialAllowImages;
  let imageDropReason: 'unsupported' | 'invalid' | null = null;
  let imageNoticeSent = false;
  let cacheMode: AnthropicCacheMode = isDeepSeek
    ? 'none'
    : (getSessionCache<AnthropicCacheMode>(NS_ANTH_CACHE, cacheKey) ?? 'auto');
  const extraMessages: Array<Record<string, unknown>> = [];

  let inputTokens: number | undefined;
  let totalOutputTokens = 0;
  let cachedInputTokens: number | undefined;
  const textOut = createTextEmitter(onEvent);

  // Only for this answer; `allowWebSearch` also marks the model as unable to search
  let forceNoToolsFallback = false;

  for (let round = 0; round <= MAX_WEB_SEARCH_TOOL_ROUNDS; round++) {
    const isFinalToolRound =
      !payload.webSearch?.native &&
      Boolean(payload.webSearch?.toolEngine) &&
      round === MAX_WEB_SEARCH_TOOL_ROUNDS;
    // Keep `tools` intact on final round (with tool_choice: none) so tool_use/tool_result history stays valid
    const canExposeToolThisRound = allowWebSearch && !forceNoToolsFallback;
    let res: Response | null = null;
    let lastErrorMessage = '';

    for (let attempt = 0; attempt < 9; attempt++) {
      const thinkingOnMode = onFallbackModes[onIdx] ?? 'omit';
      const thinkingOffMode = offFallbackModes[offIdx] ?? 'omit';
      const reqBody = buildBody(
        payload,
        thinkingOnMode,
        thinkingOffMode,
        allowTemperature,
        canExposeToolThisRound,
        allowImages,
        cacheMode,
        extraMessages,
        isFinalToolRound,
      );
      const current = await fetch(endpoint, {
        method: 'POST',
        headers: buildHeaders(payload.profile),
        body: JSON.stringify(reqBody),
        signal,
      });
      if (current.ok) {
        if (!isDeepSeek && cacheMode !== 'auto') {
          setSessionCache(NS_ANTH_CACHE, cacheKey, cacheMode, CAP_CACHE_TTL_MS);
        }
        if (payload.profile.thinkingEnabled && onIdx > 0) {
          setSessionCache(NS_ANTH_ON, cacheKey, thinkingOnMode, CAP_CACHE_TTL_MS);
        }
        if (!payload.profile.thinkingEnabled && offIdx > 0) {
          setSessionCache(NS_ANTH_OFF, cacheKey, thinkingOffMode, CAP_CACHE_TTL_MS);
        }
        if (initialAllowTemperature && !allowTemperature) {
          setSessionCache(NS_ANTH_TEMP, cacheKey, true, CAP_CACHE_TTL_MS);
        }
        if (initialAllowImages && !allowImages && imageDropReason === 'unsupported') {
          setSessionCache(NS_ANTH_VISION, cacheKey, true, CAP_CACHE_TTL_MS);
        }
        if (payloadHasImages && !allowImages && !imageNoticeSent) {
          imageNoticeSent = true;
          onEvent({ type: 'notice', message: imagesDroppedNotice(imageDropReason ?? 'unsupported') });
        }
        if (initialAllowWebSearch && !allowWebSearch) {
          setSessionCache(NS_ANTH_SEARCH, searchCacheKey, true, CAP_CACHE_TTL_MS);
        }
        res = current;
        break;
      }

      const message = await extractErrorMessage(current);
      lastErrorMessage = message;
      if (
        current.status === 400 &&
        cacheMode !== 'none' &&
        /cache_control|ephemeral/i.test(message)
      ) {
        cacheMode = cacheMode === 'auto' ? 'system-block' : 'none';
        continue;
      }
      if (
        current.status === 400 &&
        reqBody.temperature !== undefined &&
        /temperature|top_p|top_k|sampling/i.test(message)
      ) {
        allowTemperature = false;
        continue;
      }
      const imageRejection = allowImages ? classifyImageRejection(current.status, message) : null;
      if (imageRejection) {
        allowImages = false;
        imageDropReason = imageRejection;
        continue;
      }
      if (
        round === 0 &&
        current.status === 400 &&
        reqBody.tools &&
        /tool|function|deepseek_web_search|search/i.test(message) &&
        !/thinking|adaptive|budget_tokens|temperature/i.test(message)
      ) {
        allowWebSearch = false;
        continue;
      }
      if (
        current.status === 400 &&
        payload.profile.thinkingEnabled &&
        onIdx < onFallbackModes.length - 1 &&
        reqBody.thinking &&
        /thinking|adaptive|budget_tokens|display|enabled|not supported|unsupported|invalid|extra inputs/i.test(
          message,
        )
      ) {
        onIdx++;
        continue;
      }
      if (
        current.status === 400 &&
        !payload.profile.thinkingEnabled &&
        offIdx < offFallbackModes.length - 1 &&
        reqBody.thinking &&
        /reasoning|thinking|mandatory|disabled|between_tools|not supported|unsupported/i.test(
          message,
        )
      ) {
        offIdx++;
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
    let roundOutputTokens = 0;
    textOut.startRound(round);
    type RecordedBlock =
      | { kind: 'thinking'; thinking: string; signature: string }
      | { kind: 'redacted_thinking'; data: string }
      | { kind: 'text'; text: string }
      | {
          kind: 'tool_use';
          id: string;
          name: string;
          inputJson: string;
          initialInput?: Record<string, unknown>;
        };
    const blocksByIndex = new Map<number, RecordedBlock>();

    const applyAnthropicUsage = (
      usage?: {
        input_tokens?: number;
        output_tokens?: number;
        cache_creation_input_tokens?: number;
        cache_read_input_tokens?: number;
      },
      resetCached = false,
    ) => {
      if (!usage) return;
      const hasInputParts =
        typeof usage.input_tokens === 'number' ||
        typeof usage.cache_creation_input_tokens === 'number' ||
        typeof usage.cache_read_input_tokens === 'number';
      if (hasInputParts) {
        const totalIn =
          (usage.input_tokens || 0) +
          (usage.cache_creation_input_tokens || 0) +
          (usage.cache_read_input_tokens || 0);
        if (totalIn > 0) inputTokens = totalIn;
      }
      if (resetCached) {
        cachedInputTokens =
          typeof usage.cache_read_input_tokens === 'number' && usage.cache_read_input_tokens > 0
            ? usage.cache_read_input_tokens
            : undefined;
      } else if (
        typeof usage.cache_read_input_tokens === 'number' &&
        usage.cache_read_input_tokens > 0
      ) {
        cachedInputTokens = usage.cache_read_input_tokens;
      }
      if (typeof usage.output_tokens === 'number' && usage.output_tokens > 0) {
        roundOutputTokens = usage.output_tokens;
      }
      const effectiveOut = totalOutputTokens + roundOutputTokens;
      if (inputTokens || effectiveOut || cachedInputTokens) {
        onEvent({
          type: 'usage',
          usage: {
            inputTokens,
            outputTokens: effectiveOut > 0 ? effectiveOut : undefined,
            cachedInputTokens,
          },
        });
      }
    };

    const leakedSearchGuard = createLeakedSearchCallGuard(
      (delta) => textOut.emit(delta),
      Boolean(payload.webSearch?.enabled && canExposeToolThisRound && round < MAX_WEB_SEARCH_TOOL_ROUNDS),
    );

    for await (const msg of parseSSEStream(res.body, signal)) {
      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(msg.data);
      } catch {
        continue;
      }

      const eventType = (parsed.type as string | undefined) || msg.event;

      if (eventType === 'message_start') {
        const messageObj = parsed.message as
          | {
              usage?: {
                input_tokens?: number;
                output_tokens?: number;
                cache_creation_input_tokens?: number;
                cache_read_input_tokens?: number;
              };
            }
          | undefined;
        applyAnthropicUsage(messageObj?.usage, true);
      } else if (eventType === 'content_block_start') {
        const blockIndex = typeof parsed.index === 'number' ? parsed.index : blocksByIndex.size;
        const block = parsed.content_block as
          | {
              type?: string;
              id?: string;
              name?: string;
              text?: string;
              thinking?: string;
              signature?: string;
              data?: string;
              input?: Record<string, unknown> & { queries?: string[] };
              content?: Array<{
                type?: string;
                url?: string;
                title?: string;
                snippet?: string;
                site_name?: string;
                page_age?: string;
              }>;
            }
          | undefined;
        if (block?.type === 'thinking') {
          blocksByIndex.set(blockIndex, {
            kind: 'thinking',
            thinking: typeof block.thinking === 'string' ? block.thinking : '',
            signature: typeof block.signature === 'string' ? block.signature : '',
          });
        } else if (block?.type === 'redacted_thinking' && typeof block.data === 'string') {
          blocksByIndex.set(blockIndex, {
            kind: 'redacted_thinking',
            data: block.data,
          });
        } else if (block?.type === 'text') {
          blocksByIndex.set(blockIndex, {
            kind: 'text',
            text: typeof block.text === 'string' ? block.text : '',
          });
        } else if (block?.type === 'tool_use' && block.name) {
          blocksByIndex.set(blockIndex, {
            kind: 'tool_use',
            id: block.id || `toolu_${round}_${blockIndex}`,
            name: block.name,
            inputJson: '',
            initialInput:
              block.input && Object.keys(block.input).length > 0 ? block.input : undefined,
          });
        } else if (block?.type === 'server_tool_use' && Array.isArray(block.input?.queries)) {
          const queries = block.input.queries.filter((q): q is string => Boolean(q));
          if (queries.length > 0) {
            onEvent({ type: 'web_sources', sources: [], queries });
          }
        } else if (block?.type === 'web_search_tool_result' && Array.isArray(block.content)) {
          const sources: WebSearchSource[] = [];
          for (const item of block.content) {
            if (!item?.url) continue;
            sources.push(
              toWebSearchSource(item.url, {
                title: item.title,
                snippet: item.snippet,
                siteName: item.site_name,
                publishedDate: item.page_age,
              }),
            );
          }
          if (sources.length > 0) {
            onEvent({ type: 'web_sources', sources });
          }
        }
      } else if (eventType === 'content_block_delta') {
        const blockIndex = typeof parsed.index === 'number' ? parsed.index : -1;
        const delta = parsed.delta as
          | {
              type?: string;
              text?: string;
              thinking?: string;
              signature?: string;
              partial_json?: string;
              citation?: { url?: string; title?: string | null; cited_text?: string };
            }
          | undefined;
        if (delta?.type === 'thinking_delta' && delta.thinking) {
          const existing = blocksByIndex.get(blockIndex);
          if (existing?.kind === 'thinking') {
            existing.thinking += delta.thinking;
          } else if (blockIndex >= 0) {
            blocksByIndex.set(blockIndex, {
              kind: 'thinking',
              thinking: delta.thinking,
              signature: '',
            });
          }
          onEvent({ type: 'thinking', delta: delta.thinking });
        } else if (delta?.type === 'signature_delta' && delta.signature) {
          const existing = blocksByIndex.get(blockIndex);
          if (existing?.kind === 'thinking') {
            existing.signature += delta.signature;
          } else if (blockIndex >= 0) {
            blocksByIndex.set(blockIndex, {
              kind: 'thinking',
              thinking: '',
              signature: delta.signature,
            });
          }
        } else if (delta?.type === 'text_delta' && delta.text) {
          const existing = blocksByIndex.get(blockIndex);
          if (existing?.kind === 'text') {
            existing.text += delta.text;
          } else if (blockIndex >= 0) {
            blocksByIndex.set(blockIndex, { kind: 'text', text: delta.text });
          }
          leakedSearchGuard.push(delta.text);
        } else if (delta?.type === 'input_json_delta' && typeof delta.partial_json === 'string') {
          const existing = blocksByIndex.get(blockIndex);
          if (existing?.kind === 'tool_use') {
            existing.inputJson += delta.partial_json;
          }
        } else if (delta?.type === 'citations_delta' && delta.citation?.url) {
          onEvent({
            type: 'web_sources',
            sources: [
              {
                title: delta.citation.title || delta.citation.url,
                url: delta.citation.url,
                snippet: delta.citation.cited_text,
              },
            ],
          });
        }
      } else if (eventType === 'message_delta') {
        const stopReason = normalizeFinishReason(
          (parsed.delta as { stop_reason?: string } | undefined)?.stop_reason,
        );
        if (stopReason) roundFinish = stopReason;
        const usage = parsed.usage as
          | {
              input_tokens?: number;
              output_tokens?: number;
              cache_creation_input_tokens?: number;
              cache_read_input_tokens?: number;
            }
          | undefined;
        applyAnthropicUsage(usage, false);
      } else if (eventType === 'message_stop') {
        roundFinish = roundFinish ?? 'stop';
      } else if (eventType === 'error') {
        const errObj = parsed.error as { message?: string } | undefined;
        onEvent({
          type: 'error',
          code: 'UNKNOWN',
          message: errObj?.message || rt('Anthropic 流式响应错误', 'Anthropic streaming error'),
        });
        return;
      }
    }

    totalOutputTokens += roundOutputTokens;
    const orderedBlocks = Array.from(blocksByIndex.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([, v]) => v);
    const pendingToolUses = orderedBlocks.filter(
      (b): b is Extract<RecordedBlock, { kind: 'tool_use' }> => b.kind === 'tool_use',
    );

    if (
      pendingToolUses.length > 0 &&
      payload.webSearch?.toolEngine &&
      round < MAX_WEB_SEARCH_TOOL_ROUNDS
    ) {
      const assistantBlocks: Array<Record<string, unknown>> = [];
      const toolResultBlocks: Array<Record<string, unknown>> = [];

      for (const blk of orderedBlocks) {
        if (blk.kind === 'thinking') {
          // Retain thinking block whenever signature is present (even if thinking text is empty in adaptive omitted mode)
          if (blk.signature) {
            assistantBlocks.push({
              type: 'thinking',
              thinking: blk.thinking,
              signature: blk.signature,
            });
          }
        } else if (blk.kind === 'redacted_thinking') {
          assistantBlocks.push({
            type: 'redacted_thinking',
            data: blk.data,
          });
        } else if (blk.kind === 'text') {
          if (blk.text) {
            assistantBlocks.push({ type: 'text', text: blk.text });
          }
        } else if (blk.kind === 'tool_use') {
          let parsedInput: Record<string, unknown> = blk.initialInput || {};
          if (blk.inputJson.trim()) {
            try {
              const p = JSON.parse(blk.inputJson);
              if (p && typeof p === 'object') parsedInput = p as Record<string, unknown>;
            } catch {
              // Keep initialInput or fallback raw string
            }
          }
          assistantBlocks.push({
            type: 'tool_use',
            id: blk.id,
            name: blk.name,
            input: parsedInput,
          });
          const output =
            blk.name === WEB_SEARCH_TOOL_NAME
              ? await executeWebSearchToolCall({
                  config: payload.webSearch,
                  rawArgs: blk.inputJson.trim() || parsedInput,
                  onEvent,
                  signal,
                })
              : `Unsupported tool "${blk.name}".`;
          toolResultBlocks.push({
            type: 'tool_result',
            tool_use_id: blk.id,
            content: output,
          });
        }
      }

      extraMessages.push(
        { role: 'assistant', content: assistantBlocks },
        { role: 'user', content: toolResultBlocks },
      );
      continue;
    }

    const leakedSearchQuery = leakedSearchGuard.finalize();
    if (
      leakedSearchQuery &&
      canExposeToolThisRound &&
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
        { role: 'assistant', content: '已完成联网检索，正在整理搜索结果。' },
        {
          role: 'user',
          content:
            '以下是已完成联网搜索获取到的参考资料，请直接综合这些资料与前文内容完整回答我的问题，不要输出工具调用标签或再调用任何工具：\n\n' +
            searchOutput,
        },
      );
      continue;
    }

    onEvent({ type: 'done', finishReason: roundFinish ?? 'interrupted' });
    return;
  }

  onEvent({ type: 'done' });
}

export async function testAnthropic(profile: ProviderProfile, signal: AbortSignal): Promise<Response> {
  const endpoint = resolveAnthropicEndpoint(profile.baseUrl);
  const isDeepSeek = isDeepSeekProfile(profile);
  return fetch(endpoint, {
    method: 'POST',
    headers: buildHeaders(profile),
    body: JSON.stringify({
      model: profile.model,
      max_tokens: 8,
      messages: [{ role: 'user', content: 'ping' }],
      stream: false,
      ...(isDeepSeek ? { thinking: { type: 'disabled' } } : {}),
    }),
    signal,
  });
}

export async function fetchAnthropicModels(
  profile: ProviderProfile,
  signal: AbortSignal,
): Promise<FetchedModelItem[]> {
  const endpoint = resolveAnthropicModelsEndpoint(profile.baseUrl);
  let res = await fetch(endpoint, {
    method: 'GET',
    headers: buildHeaders(profile),
    signal,
  });

  // DeepSeek exposes /models at the root host rather than under /anthropic/v1/models
  if (
    !res.ok &&
    res.status === 404 &&
    /^https?:\/\/api\.deepseek\.com(\/|$)/i.test(profile.baseUrl.trim())
  ) {
    const headers: Record<string, string> = {};
    if (profile.apiKey.trim()) {
      headers.Authorization = `Bearer ${profile.apiKey.trim()}`;
    }
    res = await fetch('https://api.deepseek.com/models', {
      method: 'GET',
      headers,
      signal,
    });
  }

  if (!res.ok) {
    throw new Error(await extractErrorMessage(res));
  }

  const json = (await res.json()) as {
    data?: Array<{
      id?: string;
      display_name?: string;
      name?: string;
      max_input_tokens?: number;
      context_window?: number;
      max_output_tokens?: number;
      max_tokens?: number;
    }>;
  };
  const rawList = Array.isArray(json.data) ? json.data : [];
  const seen = new Set<string>();
  const models: FetchedModelItem[] = [];
  for (const item of rawList) {
    const id = (item.id || '').trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const label = item.display_name || item.name;
    const rawCtx = item.max_input_tokens ?? item.context_window;
    const contextWindow =
      typeof rawCtx === 'number' && Number.isFinite(rawCtx) && rawCtx >= 4096
        ? Math.round(rawCtx)
        : undefined;
    const rawOut = item.max_output_tokens ?? item.max_tokens;
    const maxOutputTokens =
      typeof rawOut === 'number' && Number.isFinite(rawOut) && rawOut >= 256
        ? Math.round(rawOut)
        : undefined;
    models.push({
      id,
      label: label && label !== id ? label : undefined,
      ...(contextWindow ? { contextWindow } : {}),
      ...(maxOutputTokens ? { maxOutputTokens } : {}),
    });
  }
  return models;
}
