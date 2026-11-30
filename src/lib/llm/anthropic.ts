import type {
  FetchedModelItem,
  LLMRequestPayload,
  ProviderProfile,
  StreamEvent,
} from '../../types';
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

function buildBody(payload: LLMRequestPayload, stream: boolean): Record<string, unknown> {
  const { profile, systemPrompt, messages } = payload;
  const body: Record<string, unknown> = {
    model: profile.model,
    messages: messages.map((m) => ({ role: m.role, content: m.content })),
    stream,
  };

  if (systemPrompt.trim()) {
    body.system = systemPrompt;
  }

  if (profile.thinkingEnabled) {
    const budget = Math.max(1024, profile.thinkingBudget ?? 2048);
    body.max_tokens = Math.max(profile.maxTokens, budget + 512);
    body.thinking = { type: 'enabled', budget_tokens: budget };
  } else {
    body.max_tokens = profile.maxTokens;
    body.temperature = Math.min(1, Math.max(0, profile.temperature));
    // Explicitly disable thinking for DeepSeek Anthropic-compatible & Claude 3.7+/4+ endpoints
    if (
      /deepseek/i.test(profile.baseUrl) ||
      /deepseek/i.test(profile.model) ||
      /claude-(3-7|sonnet-4|opus-4|haiku-4|4)/i.test(profile.model)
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
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: buildHeaders(payload.profile),
    body: JSON.stringify(buildBody(payload, true)),
    signal,
  });

  if (!res.ok) {
    const message = await extractErrorMessage(res);
    onEvent({ type: 'error', code: classifyHttpError(res.status), message });
    return;
  }

  if (!res.body) {
    onEvent({ type: 'error', code: 'NETWORK', message: '服务端未返回可读流' });
    return;
  }

  let inputTokens: number | undefined;
  let outputTokens: number | undefined;

  for await (const msg of parseSSEStream(res.body, signal)) {
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(msg.data);
    } catch {
      continue;
    }

    const eventType = (parsed.type as string | undefined) || msg.event;

    if (eventType === 'message_start') {
      const messageObj = parsed.message as { usage?: { input_tokens?: number } } | undefined;
      if (messageObj?.usage?.input_tokens) {
        inputTokens = messageObj.usage.input_tokens;
        onEvent({ type: 'usage', usage: { inputTokens, outputTokens } });
      }
    } else if (eventType === 'content_block_delta') {
      const delta = parsed.delta as
        | { type?: string; text?: string; thinking?: string }
        | undefined;
      if (delta?.type === 'thinking_delta' && delta.thinking) {
        onEvent({ type: 'thinking', delta: delta.thinking });
      } else if (delta?.type === 'text_delta' && delta.text) {
        onEvent({ type: 'text', delta: delta.text });
      }
    } else if (eventType === 'message_delta') {
      const usage = parsed.usage as { output_tokens?: number } | undefined;
      if (usage?.output_tokens) {
        outputTokens = usage.output_tokens;
        onEvent({ type: 'usage', usage: { inputTokens, outputTokens } });
      }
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
  return fetch(endpoint, {
    method: 'POST',
    headers: buildHeaders(profile),
    body: JSON.stringify({
      model: profile.model,
      max_tokens: 8,
      messages: [{ role: 'user', content: 'ping' }],
      stream: false,
    }),
    signal,
  });
}

export async function fetchAnthropicModels(
  profile: ProviderProfile,
  signal: AbortSignal,
): Promise<FetchedModelItem[]> {
  const endpoint = resolveModelsEndpoint(profile.baseUrl);
  const res = await fetch(endpoint, {
    method: 'GET',
    headers: buildHeaders(profile),
    signal,
  });
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res));
  }

  const json = (await res.json()) as {
    data?: Array<{ id?: string; display_name?: string }>;
  };
  const rawList = Array.isArray(json.data) ? json.data : [];
  const seen = new Set<string>();
  const models: FetchedModelItem[] = [];
  for (const item of rawList) {
    const id = (item.id || '').trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    models.push({
      id,
      label: item.display_name && item.display_name !== id ? item.display_name : undefined,
    });
  }
  return models;
}
