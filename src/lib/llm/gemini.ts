import type {
  FetchedModelItem,
  LLMRequestPayload,
  ProviderProfile,
  StreamEvent,
  WebSearchSource,
} from '../../types';
import { classifyHttpError, extractErrorMessage, parseSSEStream } from './sse';

const geminiSearchUnsupportedCache = new Set<string>();
const geminiVisionUnsupportedCache = new Set<string>();

function resolveApiBase(baseUrl: string): string {
  const trimmed = (baseUrl || 'https://generativelanguage.googleapis.com')
    .trim()
    .replace(/\/+$/, '');
  return /\/v1(beta)?$/.test(trimmed) ? trimmed : `${trimmed}/v1beta`;
}

function resolveEndpoint(baseUrl: string, model: string, stream: boolean): string {
  const cleanModel = model.trim().replace(/^models\//, '');
  const apiBase = resolveApiBase(baseUrl);
  const action = stream ? 'streamGenerateContent?alt=sse' : 'generateContent';
  return `${apiBase}/models/${encodeURIComponent(cleanModel)}:${action}`;
}

function buildHeaders(profile: ProviderProfile): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    'x-goog-api-key': profile.apiKey.trim(),
  };
}

function buildBody(
  payload: LLMRequestPayload,
  allowNativeWebSearch = true,
  allowImages = true,
): Record<string, unknown> {
  const { profile, systemPrompt, messages } = payload;
  const cleanModel = profile.model.trim().toLowerCase().replace(/^models\//, '');

  const generationConfig: Record<string, unknown> = {
    temperature: profile.temperature,
    maxOutputTokens: profile.maxTokens,
  };

  if (/^gemini-[34]/.test(cleanModel)) {
    generationConfig.thinkingConfig = profile.thinkingEnabled
      ? { includeThoughts: true, thinkingLevel: 'MEDIUM' }
      : { includeThoughts: false, thinkingLevel: 'MINIMAL' };
  } else if (/^gemini-2\.5/.test(cleanModel)) {
    if (profile.thinkingEnabled) {
      generationConfig.thinkingConfig = {
        includeThoughts: true,
        thinkingBudget: profile.thinkingBudget ?? 2048,
      };
    } else {
      // Gemini 2.5 Flash supports budget 0 to disable thinking; 2.5 Pro minimum is 128
      generationConfig.thinkingConfig = {
        includeThoughts: false,
        thinkingBudget: cleanModel.includes('pro') ? 128 : 0,
      };
    }
  } else if (profile.thinkingEnabled) {
    generationConfig.thinkingConfig = {
      includeThoughts: true,
      thinkingBudget: profile.thinkingBudget ?? 2048,
    };
  }

  const body: Record<string, unknown> = {
    contents: messages.map((m) => {
      const role = m.role === 'assistant' ? 'model' : 'user';
      if (allowImages && m.role === 'user' && m.images && m.images.length > 0) {
        return {
          role,
          parts: [
            ...m.images.map((img) => ({
              inlineData: {
                mimeType: img.mimeType,
                data: img.base64,
              },
            })),
            { text: m.content },
          ],
        };
      }
      return {
        role,
        parts: [{ text: m.content }],
      };
    }),
    generationConfig,
  };

  if (systemPrompt.trim()) {
    body.systemInstruction = {
      parts: [{ text: systemPrompt }],
    };
  }

  if (
    allowNativeWebSearch &&
    payload.webSearch?.enabled &&
    payload.webSearch?.native
  ) {
    body.tools = [{ googleSearch: {} }];
  }

  return body;
}

export async function streamGemini(
  payload: LLMRequestPayload,
  onEvent: (event: StreamEvent) => void,
  signal: AbortSignal,
): Promise<void> {
  const endpoint = resolveEndpoint(payload.profile.baseUrl, payload.profile.model, true);
  const cacheKey = `${endpoint}`;
  let allowNativeSearch =
    Boolean(payload.webSearch?.enabled && payload.webSearch?.native) &&
    !geminiSearchUnsupportedCache.has(cacheKey);
  const payloadHasImages = payload.messages.some(
    (m) => m.role === 'user' && Array.isArray(m.images) && m.images.length > 0,
  );
  let allowImages = payloadHasImages && !geminiVisionUnsupportedCache.has(cacheKey);

  let res: Response | null = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    const current = await fetch(endpoint, {
      method: 'POST',
      headers: buildHeaders(payload.profile),
      body: JSON.stringify(buildBody(payload, allowNativeSearch, allowImages)),
      signal,
    });
    if (current.ok) {
      res = current;
      break;
    }

    const message = await extractErrorMessage(current);
    if (
      current.status === 400 &&
      allowImages &&
      /inlineData|image|vision|mimeType|multimodal|unsupported/i.test(message)
    ) {
      geminiVisionUnsupportedCache.add(cacheKey);
      allowImages = false;
      continue;
    }
    if (
      current.status === 400 &&
      allowNativeSearch &&
      /google_?search|search|tool|grounding|not supported|invalid/i.test(message)
    ) {
      geminiSearchUnsupportedCache.add(cacheKey);
      allowNativeSearch = false;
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

  for await (const msg of parseSSEStream(res.body, signal)) {
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(msg.data);
    } catch {
      continue;
    }

    const usageMeta = parsed.usageMetadata as
      | {
          promptTokenCount?: number;
          candidatesTokenCount?: number;
          cachedContentTokenCount?: number;
        }
      | undefined;
    if (usageMeta) {
      const cachedRaw = usageMeta.cachedContentTokenCount;
      onEvent({
        type: 'usage',
        usage: {
          inputTokens: usageMeta.promptTokenCount,
          outputTokens: usageMeta.candidatesTokenCount,
          cachedInputTokens:
            typeof cachedRaw === 'number' && cachedRaw > 0 ? cachedRaw : undefined,
        },
      });
    }

    const candidates = parsed.candidates as
      | Array<{
          content?: {
            parts?: Array<{ text?: string; thought?: boolean }>;
          };
          groundingMetadata?: {
            webSearchQueries?: string[];
            groundingChunks?: Array<{
              web?: { uri?: string; title?: string };
            }>;
          };
        }>
      | undefined;

    const grounding = candidates?.[0]?.groundingMetadata;
    if (grounding) {
      const queries = Array.isArray(grounding.webSearchQueries)
        ? grounding.webSearchQueries.filter((q): q is string => Boolean(q))
        : undefined;
      const sources: WebSearchSource[] = [];
      for (const chunk of grounding.groundingChunks || []) {
        if (chunk?.web?.uri) {
          sources.push({
            title: chunk.web.title || chunk.web.uri,
            url: chunk.web.uri,
          });
        }
      }
      if (sources.length > 0 || (queries && queries.length > 0)) {
        onEvent({ type: 'web_sources', sources, queries });
      }
    }

    const parts = candidates?.[0]?.content?.parts;
    if (!Array.isArray(parts)) continue;

    for (const part of parts) {
      if (!part.text) continue;
      if (part.thought) {
        onEvent({ type: 'thinking', delta: part.text });
      } else {
        onEvent({ type: 'text', delta: part.text });
      }
    }
  }

  onEvent({ type: 'done' });
}

export async function testGemini(profile: ProviderProfile, signal: AbortSignal): Promise<Response> {
  const endpoint = resolveEndpoint(profile.baseUrl, profile.model, false);
  return fetch(endpoint, {
    method: 'POST',
    headers: buildHeaders(profile),
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: 'ping' }] }],
      generationConfig: { maxOutputTokens: 8, temperature: 0 },
    }),
    signal,
  });
}

export async function fetchGeminiModels(
  profile: ProviderProfile,
  signal: AbortSignal,
): Promise<FetchedModelItem[]> {
  const endpoint = `${resolveApiBase(profile.baseUrl)}/models?pageSize=100`;
  const res = await fetch(endpoint, {
    method: 'GET',
    headers: buildHeaders(profile),
    signal,
  });
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res));
  }

  const json = (await res.json()) as {
    models?: Array<{
      name?: string;
      displayName?: string;
      supportedGenerationMethods?: string[];
    }>;
  };
  const rawList = Array.isArray(json.models) ? json.models : [];
  const seen = new Set<string>();
  const models: FetchedModelItem[] = [];
  for (const item of rawList) {
    const methods = item.supportedGenerationMethods;
    if (Array.isArray(methods) && !methods.includes('generateContent')) {
      continue;
    }
    const id = (item.name || '').trim().replace(/^models\//, '');
    if (!id || seen.has(id)) continue;
    seen.add(id);
    models.push({
      id,
      label: item.displayName && item.displayName !== id ? item.displayName : undefined,
    });
  }
  return models;
}
