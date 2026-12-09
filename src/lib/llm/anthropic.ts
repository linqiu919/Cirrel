import type {
  FetchedModelItem,
  LLMRequestPayload,
  ProviderProfile,
  StreamEvent,
  WebSearchSource,
} from '../../types';
import { isDeepSeekOfficialUrl } from '../defaults';
import { classifyHttpError, extractErrorMessage, parseSSEStream } from './sse';

function resolveEndpoint(baseUrl: string): string {
  const trimmed = (baseUrl || 'https://api.anthropic.com').trim().replace(/\/+$/, '');
  if (trimmed.endsWith('/messages')) return trimmed;
  if (trimmed.endsWith('/v1')) return `${trimmed}/messages`;
  return `${trimmed}/v1/messages`;
}

function resolveModelsEndpoint(baseUrl: string): string {
  let trimmed = (baseUrl || 'https://api.anthropic.com').trim().replace(/\/+$/, '');
  if (trimmed.endsWith('/messages')) {
    trimmed = trimmed.slice(0, -'/messages'.length);
  }
  if (trimmed.endsWith('/models')) return trimmed;
  if (trimmed.endsWith('/v1')) return `${trimmed}/models`;
  return `${trimmed}/v1/models`;
}

function buildHeaders(profile: ProviderProfile): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    'x-api-key': profile.apiKey.trim(),
    'anthropic-version': '2023-06-01',
    'anthropic-dangerous-direct-browser-access': 'true',
  };
}

type AnthropicCacheMode = 'auto' | 'system-block' | 'none';
const anthropicMandatoryThinkingCache = new Set<string>();
const anthropicNativeSearchUnsupportedCache = new Set<string>();
const anthropicVisionUnsupportedCache = new Set<string>();
const anthropicCacheModeMap = new Map<string, AnthropicCacheMode>();

function isDeepSeekAnthropic(profile: ProviderProfile): boolean {
  return /deepseek/i.test(profile.baseUrl) || /deepseek/i.test(profile.model);
}

function buildBody(
  payload: LLMRequestPayload,
  stream: boolean,
  omitDisableThinking = false,
  allowNativeWebSearch = true,
  allowImages = true,
  cacheMode: AnthropicCacheMode = 'auto',
): Record<string, unknown> {
  const { profile, systemPrompt, messages } = payload;
  const body: Record<string, unknown> = {
    model: profile.model,
    messages: messages.map((m) => {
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
    stream,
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

  if (
    allowNativeWebSearch &&
    payload.webSearch?.enabled &&
    payload.webSearch?.native &&
    isDeepSeekOfficialUrl(profile.baseUrl)
  ) {
    body.tools = [{ type: 'deepseek_web_search', name: 'deepseek_web_search' }];
  }

  if (profile.thinkingEnabled) {
    const budget = Math.max(1024, profile.thinkingBudget ?? 2048);
    body.max_tokens = Math.max(profile.maxTokens, budget + 512);
    body.thinking = { type: 'enabled', budget_tokens: budget };
  } else {
    body.max_tokens = profile.maxTokens;
    body.temperature = Math.min(1, Math.max(0, profile.temperature));
    // Explicitly disable thinking for DeepSeek Anthropic-compatible & Claude 3.7+/4+/5+ endpoints
    if (
      !omitDisableThinking &&
      (/deepseek/i.test(profile.baseUrl) ||
        /deepseek/i.test(profile.model) ||
        /claude-(3-7|3\.7|(?:sonnet|opus|haiku|fable)-[4-9]|[4-9])/i.test(profile.model))
    ) {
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
  const endpoint = resolveEndpoint(payload.profile.baseUrl);
  const cacheKey = `${endpoint}::${payload.profile.model.trim()}`;
  const isDeepSeek = isDeepSeekAnthropic(payload.profile);
  let omitDisable = !payload.profile.thinkingEnabled && anthropicMandatoryThinkingCache.has(cacheKey);
  let allowNativeWebSearch =
    Boolean(payload.webSearch?.enabled && payload.webSearch?.native) &&
    !anthropicNativeSearchUnsupportedCache.has(cacheKey);
  const payloadHasImages = payload.messages.some(
    (m) => m.role === 'user' && Array.isArray(m.images) && m.images.length > 0,
  );
  let allowImages = payloadHasImages && !anthropicVisionUnsupportedCache.has(cacheKey);
  let cacheMode: AnthropicCacheMode = isDeepSeek
    ? 'none'
    : (anthropicCacheModeMap.get(cacheKey) ?? 'auto');

  let res: Response | null = null;
  for (let attempt = 0; attempt < 6; attempt++) {
    const reqBody = buildBody(
      payload,
      true,
      omitDisable,
      allowNativeWebSearch,
      allowImages,
      cacheMode,
    );
    const current = await fetch(endpoint, {
      method: 'POST',
      headers: buildHeaders(payload.profile),
      body: JSON.stringify(reqBody),
      signal,
    });
    if (current.ok) {
      if (!isDeepSeek && cacheMode !== 'auto') {
        anthropicCacheModeMap.set(cacheKey, cacheMode);
      }
      res = current;
      break;
    }

    const message = await extractErrorMessage(current);
    if (
      current.status === 400 &&
      cacheMode !== 'none' &&
      /cache_control|ephemeral|extra inputs|unknown field|not permitted|unexpected/i.test(message)
    ) {
      cacheMode = cacheMode === 'auto' ? 'system-block' : 'none';
      anthropicCacheModeMap.set(cacheKey, cacheMode);
      continue;
    }
    if (
      current.status === 400 &&
      allowImages &&
      /image|vision|multimodal|media_type|source|unsupported/i.test(message)
    ) {
      anthropicVisionUnsupportedCache.add(cacheKey);
      allowImages = false;
      continue;
    }
    if (
      current.status === 400 &&
      reqBody.tools &&
      /tool|deepseek_web_search|search|unsupported|invalid/i.test(message)
    ) {
      anthropicNativeSearchUnsupportedCache.add(cacheKey);
      allowNativeWebSearch = false;
      continue;
    }
    if (
      current.status === 400 &&
      !payload.profile.thinkingEnabled &&
      !omitDisable &&
      reqBody.thinking &&
      /reasoning|thinking|mandatory|disabled/i.test(message)
    ) {
      anthropicMandatoryThinkingCache.add(cacheKey);
      omitDisable = true;
      continue;
    }
    onEvent({ type: 'error', code: classifyHttpError(current.status), message });
    return;
  }

  if (!res) {
    onEvent({ type: 'error', code: 'UNKNOWN', message: '请求失败' });
    return;
  }

  if (!res.body) {
    onEvent({ type: 'error', code: 'NETWORK', message: '服务端未返回可读流' });
    return;
  }

  let inputTokens: number | undefined;
  let outputTokens: number | undefined;
  let cachedInputTokens: number | undefined;

  const applyAnthropicUsage = (usage?: {
    input_tokens?: number;
    output_tokens?: number;
    cache_creation_input_tokens?: number;
    cache_read_input_tokens?: number;
  }) => {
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
    if (typeof usage.cache_read_input_tokens === 'number' && usage.cache_read_input_tokens > 0) {
      cachedInputTokens = usage.cache_read_input_tokens;
    }
    if (typeof usage.output_tokens === 'number' && usage.output_tokens > 0) {
      outputTokens = usage.output_tokens;
    }
    if (inputTokens || outputTokens || cachedInputTokens) {
      onEvent({
        type: 'usage',
        usage: { inputTokens, outputTokens, cachedInputTokens },
      });
    }
  };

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
      applyAnthropicUsage(messageObj?.usage);
    } else if (eventType === 'content_block_start') {
      const block = parsed.content_block as
        | {
            type?: string;
            input?: { queries?: string[] };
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
      if (block?.type === 'server_tool_use' && Array.isArray(block.input?.queries)) {
        const queries = block.input.queries.filter((q): q is string => Boolean(q));
        if (queries.length > 0) {
          onEvent({ type: 'web_sources', sources: [], queries });
        }
      } else if (block?.type === 'web_search_tool_result' && Array.isArray(block.content)) {
        const sources: WebSearchSource[] = [];
        for (const item of block.content) {
          if (!item?.url) continue;
          sources.push({
            title: (item.title || '').trim() || item.url,
            url: item.url,
            snippet: item.snippet || undefined,
            siteName: item.site_name || undefined,
            publishedDate: item.page_age || undefined,
          });
        }
        if (sources.length > 0) {
          onEvent({ type: 'web_sources', sources });
        }
      }
    } else if (eventType === 'content_block_delta') {
      const delta = parsed.delta as
        | {
            type?: string;
            text?: string;
            thinking?: string;
            citation?: { url?: string; title?: string | null; cited_text?: string };
          }
        | undefined;
      if (delta?.type === 'thinking_delta' && delta.thinking) {
        onEvent({ type: 'thinking', delta: delta.thinking });
      } else if (delta?.type === 'text_delta' && delta.text) {
        onEvent({ type: 'text', delta: delta.text });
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
      const usage = parsed.usage as
        | {
            input_tokens?: number;
            output_tokens?: number;
            cache_creation_input_tokens?: number;
            cache_read_input_tokens?: number;
          }
        | undefined;
      applyAnthropicUsage(usage);
    } else if (eventType === 'error') {
      const errObj = parsed.error as { message?: string } | undefined;
      onEvent({
        type: 'error',
        code: 'UNKNOWN',
        message: errObj?.message || 'Anthropic 流式响应错误',
      });
      return;
    }
  }

  onEvent({ type: 'done' });
}

export async function testAnthropic(profile: ProviderProfile, signal: AbortSignal): Promise<Response> {
  const endpoint = resolveEndpoint(profile.baseUrl);
  const isDeepSeek = /deepseek/i.test(profile.baseUrl) || /deepseek/i.test(profile.model);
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
  const endpoint = resolveModelsEndpoint(profile.baseUrl);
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
    data?: Array<{ id?: string; display_name?: string; name?: string }>;
  };
  const rawList = Array.isArray(json.data) ? json.data : [];
  const seen = new Set<string>();
  const models: FetchedModelItem[] = [];
  for (const item of rawList) {
    const id = (item.id || '').trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const label = item.display_name || item.name;
    models.push({
      id,
      label: label && label !== id ? label : undefined,
    });
  }
  return models;
}
