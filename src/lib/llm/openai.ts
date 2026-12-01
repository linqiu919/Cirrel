import type {
  FetchedModelItem,
  LLMRequestPayload,
  ProviderProfile,
  StreamEvent,
} from '../../types';
import { classifyHttpError, extractErrorMessage, parseSSEStream } from './sse';

function resolveEndpoint(baseUrl: string): string {
  const trimmed = (baseUrl || 'https://api.openai.com/v1').trim().replace(/\/+$/, '');
  if (trimmed.endsWith('/chat/completions')) return trimmed;
  return `${trimmed}/chat/completions`;
}

function resolveModelsEndpoint(baseUrl: string): string {
  let trimmed = (baseUrl || 'https://api.openai.com/v1').trim().replace(/\/+$/, '');
  if (trimmed.endsWith('/chat/completions')) {
    trimmed = trimmed.slice(0, -'/chat/completions'.length);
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
const openRouterOffModeCache = new Map<string, OpenRouterOffMode>();

function buildOpenRouterOffReasoning(mode: OpenRouterOffMode): Record<string, unknown> {
  if (mode === 'disabled') return { enabled: false };
  if (mode === 'minimal') return { effort: 'minimal', exclude: true };
  if (mode === 'low') return { effort: 'low', exclude: true };
  return { exclude: true };
}

function isReasoningRejection(status: number, message: string): boolean {
  return status === 400 && /reasoning|thinking|mandatory|effort|disabled/i.test(message);
}

function buildBody(
  payload: LLMRequestPayload,
  stream: boolean,
  openRouterOffMode: OpenRouterOffMode = 'disabled',
): Record<string, unknown> {
  const { profile, systemPrompt, messages } = payload;
  const fullMessages = [
    ...(systemPrompt.trim() ? [{ role: 'system', content: systemPrompt }] : []),
    ...messages.map((m) => ({ role: m.role, content: m.content })),
  ];

  const openRouter = isOpenRouter(profile.baseUrl);
  const reasoning = isReasoningSeries(profile.model);
  const deepseek = isDeepSeekProfile(profile);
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
    } else if (profile.thinkingEnabled && !isOfficialOpenAI(profile.baseUrl)) {
      // Allow manual thinking opt-in for OpenAI-compatible gateways/providers
      body.thinking = { type: 'enabled' };
    }
  }

  return body;
}

export async function streamOpenAI(
  payload: LLMRequestPayload,
  onEvent: (event: StreamEvent) => void,
  signal: AbortSignal,
): Promise<void> {
  const endpoint = resolveEndpoint(payload.profile.baseUrl);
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

  for (let i = 0; i < attempts.length; i++) {
    const mode = attempts[i];
    const current = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(buildBody(payload, true, mode)),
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
      | { prompt_tokens?: number; completion_tokens?: number }
      | undefined;
    if (usage && (usage.prompt_tokens || usage.completion_tokens)) {
      onEvent({
        type: 'usage',
        usage: {
          inputTokens: usage.prompt_tokens,
          outputTokens: usage.completion_tokens,
        },
      });
    }

    const choices = parsed.choices as
      | Array<{
          delta?: {
            content?: string | null;
            reasoning_content?: string | null;
            reasoning?: string | null;
          };
        }>
      | undefined;
    const delta = choices?.[0]?.delta;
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
  const endpoint = resolveEndpoint(profile.baseUrl);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (profile.apiKey.trim()) {
    headers.Authorization = `Bearer ${profile.apiKey.trim()}`;
  }

  const reasoning = isReasoningSeries(profile.model);
  const deepseek = isDeepSeekProfile(profile);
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
