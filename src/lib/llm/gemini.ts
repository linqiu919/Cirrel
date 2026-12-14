import type {
  FetchedModelItem,
  LLMRequestPayload,
  ProviderProfile,
  StreamEvent,
  WebSearchSource,
} from '../../types';
import { getSessionCache, hasSessionCache, hydrateSessionCache, setSessionCache } from '../sessionCache';
import {
  GEMINI_WEB_SEARCH_TOOL_PARAMETERS,
  MAX_WEB_SEARCH_TOOL_ROUNDS,
  WEB_SEARCH_TOOL_DESCRIPTION,
  WEB_SEARCH_TOOL_NAME,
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
import { createTextEmitter } from './shared';
import { resolveGeminiApiBase, resolveGeminiEndpoint } from './endpoints';
import { extractMagpieOrigin, isMagpieProfile, resolveEffectiveApiKey } from '../magpie';
import { fetchOpenAIModels } from './openai';

type GeminiThinkingMode =
  | 'level-minimal'
  | 'level-low'
  | 'level-medium'
  | 'level-high'
  | 'budget-on'
  | 'budget-zero'
  | 'budget-min'
  | 'omit';

const CAP_CACHE_TTL_MS = 30 * 60 * 1000;
const NS_GEM_SEARCH = 'gem_search_unsup';
const NS_GEM_VISION = 'gem_vision_unsup';
const NS_GEM_THINK = 'gem_think_mode';

function resolveGeminiThinkingFallbackModes(
  model: string,
  thinkingEnabled: boolean,
): GeminiThinkingMode[] {
  const cleanModel = model.trim().toLowerCase().replace(/^models\//, '');

  // Gemini 3+ / 4+ use thinkingLevel (thinkingBudget is deprecated on 3 and rejected on 4)
  if (/^gemini-([3-9]|\d{2,})/.test(cleanModel)) {
    const isGemini4Plus = /^gemini-([4-9]|\d{2,})/.test(cleanModel);
    // Gemini 4+, 3/3.1 Pro, and 3.7+/3.8+ Flash do not support MINIMAL
    const noMinimal =
      isGemini4Plus ||
      cleanModel.includes('pro') ||
      /^gemini-3\.[7-9]/.test(cleanModel);
    // Gemini 3 Pro (non-3.1) and Pro Image only support LOW/HIGH or HIGH
    const preferHighOn =
      !isGemini4Plus &&
      cleanModel.includes('pro') &&
      !cleanModel.startsWith('gemini-3.1-pro');

    if (thinkingEnabled) {
      return preferHighOn
        ? ['level-high', 'level-medium', 'omit']
        : ['level-medium', 'level-high', 'omit'];
    }
    return noMinimal
      ? ['level-low', 'omit']
      : ['level-minimal', 'level-low', 'omit'];
  }

  // Gemini 2.5 series uses thinkingBudget (2.5 Pro minimum is 128; Flash supports 0)
  if (/^gemini-2\.5/.test(cleanModel)) {
    if (thinkingEnabled) {
      return ['budget-on', 'omit'];
    }
    return cleanModel.includes('pro')
      ? ['budget-min', 'omit']
      : ['budget-zero', 'budget-min', 'omit'];
  }

  // Legacy models (gemini-1.5 / gemini-2.0 non-thinking / gemma) do not accept thinkingConfig
  if (
    /^gemini-(1\.|2\.0)(?!.*thinking)/.test(cleanModel) ||
    cleanModel.startsWith('gemma')
  ) {
    return ['omit'];
  }

  return thinkingEnabled ? ['budget-on', 'omit'] : ['omit'];
}

function buildThinkingConfig(
  mode: GeminiThinkingMode,
  thinkingBudget?: number,
): Record<string, unknown> | undefined {
  switch (mode) {
    case 'level-minimal':
      return { includeThoughts: false, thinkingLevel: 'MINIMAL' };
    case 'level-low':
      return { includeThoughts: false, thinkingLevel: 'LOW' };
    case 'level-medium':
      return { includeThoughts: true, thinkingLevel: 'MEDIUM' };
    case 'level-high':
      return { includeThoughts: true, thinkingLevel: 'HIGH' };
    case 'budget-on':
      return { includeThoughts: true, thinkingBudget: thinkingBudget ?? 2048 };
    case 'budget-zero':
      return { includeThoughts: false, thinkingBudget: 0 };
    case 'budget-min':
      return { includeThoughts: false, thinkingBudget: 128 };
    case 'omit':
      return undefined;
  }
}

function buildHeaders(profile: ProviderProfile): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    'x-goog-api-key': resolveEffectiveApiKey(profile),
  };
}

function buildBody(
  payload: LLMRequestPayload,
  thinkingMode: GeminiThinkingMode,
  allowWebSearch = true,
  allowImages = true,
  extraContents: Array<Record<string, unknown>> = [],
  disableFunctionCalling = false,
): Record<string, unknown> {
  const { profile, systemPrompt, messages } = payload;

  const generationConfig: Record<string, unknown> = {
    temperature: profile.temperature,
    maxOutputTokens: profile.maxTokens,
  };

  const thinkingConfig = buildThinkingConfig(thinkingMode, profile.thinkingBudget);
  if (thinkingConfig) {
    generationConfig.thinkingConfig = thinkingConfig;
  }

  const mergedBaseContents: Array<{ role: string; parts: Array<Record<string, unknown>> }> = [];
  for (const m of messages) {
    const role = m.role === 'assistant' ? 'model' : 'user';
    const parts: Array<Record<string, unknown>> =
      allowImages && m.role === 'user' && m.images && m.images.length > 0
        ? [
            ...m.images.map((img) => ({
              inlineData: {
                mimeType: img.mimeType,
                data: img.base64,
              },
            })),
            { text: m.content },
          ]
        : [{ text: m.content }];
    const prev = mergedBaseContents[mergedBaseContents.length - 1];
    if (prev && prev.role === role) {
      prev.parts.push(...parts);
    } else {
      mergedBaseContents.push({ role, parts });
    }
  }

  const body: Record<string, unknown> = {
    contents: [...mergedBaseContents, ...extraContents],
    generationConfig,
  };

  if (systemPrompt.trim()) {
    body.systemInstruction = {
      parts: [{ text: systemPrompt }],
    };
  }

  if (allowWebSearch && payload.webSearch?.enabled) {
    if (payload.webSearch.native) {
      body.tools = [{ googleSearch: {} }];
    } else if (payload.webSearch.toolEngine) {
      body.tools = [
        {
          functionDeclarations: [
            {
              name: WEB_SEARCH_TOOL_NAME,
              description: WEB_SEARCH_TOOL_DESCRIPTION,
              parameters: GEMINI_WEB_SEARCH_TOOL_PARAMETERS,
            },
          ],
        },
      ];
      if (disableFunctionCalling) {
        body.toolConfig = {
          functionCallingConfig: { mode: 'NONE' },
        };
      }
    }
  }

  return body;
}

export async function streamGemini(
  payload: LLMRequestPayload,
  onEvent: (event: StreamEvent) => void,
  signal: AbortSignal,
): Promise<void> {
  await hydrateSessionCache();
  const endpoint = resolveGeminiEndpoint(payload.profile.baseUrl, payload.profile.model, true);
  const cacheKey = `${endpoint}`;
  const searchCacheKey = `${cacheKey}::${payload.webSearch?.native ? 'native' : 'tool'}`;
  const thinkingCacheKey = `${cacheKey}::${payload.profile.thinkingEnabled ? 'on' : 'off'}`;
  const thinkingFallbackModes = resolveGeminiThinkingFallbackModes(
    payload.profile.model,
    payload.profile.thinkingEnabled,
  );
  const cachedThinkingMode = getSessionCache<GeminiThinkingMode>(NS_GEM_THINK, thinkingCacheKey);
  let thinkingIdx = cachedThinkingMode
    ? Math.max(0, thinkingFallbackModes.indexOf(cachedThinkingMode))
    : 0;

  const initialAllowWebSearch =
    Boolean(payload.webSearch?.enabled) && !hasSessionCache(NS_GEM_SEARCH, searchCacheKey);
  let allowWebSearch = initialAllowWebSearch;
  const payloadHasImages = payload.messages.some(
    (m) => m.role === 'user' && Array.isArray(m.images) && m.images.length > 0,
  );
  const initialAllowImages = payloadHasImages && !hasSessionCache(NS_GEM_VISION, cacheKey);
  let allowImages = initialAllowImages;
  let imageDropReason: 'unsupported' | 'invalid' | null = null;
  let imageNoticeSent = false;
  const extraContents: Array<Record<string, unknown>> = [];
  let totalOutputTokens = 0;
  const textOut = createTextEmitter(onEvent);

  for (let round = 0; round <= MAX_WEB_SEARCH_TOOL_ROUNDS; round++) {
    const isFinalToolRound =
      !payload.webSearch?.native &&
      Boolean(payload.webSearch?.toolEngine) &&
      round === MAX_WEB_SEARCH_TOOL_ROUNDS;
    const canExposeToolThisRound = allowWebSearch;
    let res: Response | null = null;
    let lastErrorMessage = '';

    for (let attempt = 0; attempt < 6; attempt++) {
      const thinkingMode = thinkingFallbackModes[thinkingIdx] ?? 'omit';
      const reqBody = buildBody(
        payload,
        thinkingMode,
        canExposeToolThisRound,
        allowImages,
        extraContents,
        isFinalToolRound,
      );
      const current = await fetch(endpoint, {
        method: 'POST',
        headers: buildHeaders(payload.profile),
        body: JSON.stringify(reqBody),
        signal,
      });
      if (current.ok) {
        if (thinkingIdx > 0) {
          setSessionCache(NS_GEM_THINK, thinkingCacheKey, thinkingMode, CAP_CACHE_TTL_MS);
        }
        if (initialAllowImages && !allowImages && imageDropReason === 'unsupported') {
          setSessionCache(NS_GEM_VISION, cacheKey, true, CAP_CACHE_TTL_MS);
        }
        if (payloadHasImages && !allowImages && !imageNoticeSent) {
          imageNoticeSent = true;
          onEvent({ type: 'notice', message: imagesDroppedNotice(imageDropReason ?? 'unsupported') });
        }
        if (initialAllowWebSearch && !allowWebSearch) {
          setSessionCache(NS_GEM_SEARCH, searchCacheKey, true, CAP_CACHE_TTL_MS);
        }
        res = current;
        break;
      }

      const message = await extractErrorMessage(current);
      lastErrorMessage = message;
      const imageRejection = allowImages ? classifyImageRejection(current.status, message) : null;
      if (imageRejection) {
        allowImages = false;
        imageDropReason = imageRejection;
        continue;
      }
      if (
        round === 0 &&
        current.status === 400 &&
        canExposeToolThisRound &&
        /google_?search|search|tool|function|grounding/i.test(message) &&
        !/thinking|thought|budget|level/i.test(message)
      ) {
        allowWebSearch = false;
        continue;
      }
      if (
        current.status === 400 &&
        thinkingIdx < thinkingFallbackModes.length - 1 &&
        thinkingMode !== 'omit' &&
        /thinking|thought|budget|level|minimal|medium|high|low|not supported|unsupported|invalid/i.test(
          message,
        )
      ) {
        thinkingIdx++;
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
    const modelRoundParts: Array<Record<string, unknown>> = [];
    const pendingFunctionCalls: Array<{
      id?: string;
      name: string;
      args: Record<string, unknown>;
    }> = [];

    for await (const msg of parseSSEStream(res.body, signal)) {
      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(msg.data);
      } catch {
        continue;
      }

      const inStreamError = extractInStreamError(parsed);
      if (inStreamError) {
        onEvent({ type: 'error', code: 'UNKNOWN', message: inStreamError });
        return;
      }
      const blockReason = (parsed.promptFeedback as { blockReason?: string } | undefined)?.blockReason;
      if (blockReason) {
        roundFinish = 'content_filter';
      }

      const usageMeta = parsed.usageMetadata as
        | {
            promptTokenCount?: number;
            candidatesTokenCount?: number;
            thoughtsTokenCount?: number;
            cachedContentTokenCount?: number;
          }
        | undefined;
      if (usageMeta) {
        const cachedRaw = usageMeta.cachedContentTokenCount;
        // Thinking tokens are billed as output but reported separately from candidatesTokenCount
        const roundOut = (usageMeta.candidatesTokenCount || 0) + (usageMeta.thoughtsTokenCount || 0);
        if (roundOut > 0) {
          roundOutputTokens = roundOut;
        }
        onEvent({
          type: 'usage',
          usage: {
            inputTokens: usageMeta.promptTokenCount,
            outputTokens: totalOutputTokens + roundOutputTokens || undefined,
            cachedInputTokens:
              typeof cachedRaw === 'number' && cachedRaw > 0 ? cachedRaw : undefined,
          },
        });
      }

      const candidates = parsed.candidates as
        | Array<{
            finishReason?: string;
            content?: {
              parts?: Array<{
                text?: string;
                thought?: boolean;
                thoughtSignature?: string;
                functionCall?: { id?: string; name?: string; args?: Record<string, unknown> };
              }>;
            };
            groundingMetadata?: {
              webSearchQueries?: string[];
              groundingChunks?: Array<{
                web?: { uri?: string; title?: string };
              }>;
            };
          }>
        | undefined;

      const candidateFinish = normalizeFinishReason(candidates?.[0]?.finishReason);
      if (candidateFinish) roundFinish = candidateFinish;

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
        if (part.functionCall?.name) {
          // Preserve exact part (including Gemini 3/4 thoughtSignature) for multi-turn function calling
          modelRoundParts.push({ ...part });
          pendingFunctionCalls.push({
            id: part.functionCall.id,
            name: part.functionCall.name,
            args: part.functionCall.args || {},
          });
          continue;
        }
        if (part.thought) {
          if (part.thoughtSignature) {
            modelRoundParts.push({ ...part });
          }
          if (part.text) {
            onEvent({ type: 'thinking', delta: part.text });
          }
          continue;
        }
        if (part.text) {
          modelRoundParts.push({ ...part });
          textOut.emit(part.text);
        } else if (part.thoughtSignature) {
          modelRoundParts.push({ ...part });
        }
      }
    }

    totalOutputTokens += roundOutputTokens;
    if (
      pendingFunctionCalls.length > 0 &&
      payload.webSearch?.toolEngine &&
      round < MAX_WEB_SEARCH_TOOL_ROUNDS
    ) {
      const responseParts: Array<Record<string, unknown>> = [];
      for (const call of pendingFunctionCalls) {
        const output =
          call.name === WEB_SEARCH_TOOL_NAME
            ? await executeWebSearchToolCall({
                config: payload.webSearch,
                rawArgs: call.args,
                onEvent,
                signal,
              })
            : `Unsupported tool "${call.name}".`;
        responseParts.push({
          functionResponse: {
            ...(call.id ? { id: call.id } : {}),
            name: call.name,
            response: { result: output },
          },
        });
      }
      extraContents.push(
        { role: 'model', parts: modelRoundParts },
        { role: 'user', parts: responseParts },
      );
      continue;
    }

    onEvent({ type: 'done', finishReason: roundFinish ?? 'interrupted' });
    return;
  }

  onEvent({ type: 'done' });
}

export async function testGemini(profile: ProviderProfile, signal: AbortSignal): Promise<Response> {
  const endpoint = resolveGeminiEndpoint(profile.baseUrl, profile.model, false);
  return fetch(endpoint, {
    method: 'POST',
    headers: buildHeaders(profile),
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: 'ping' }] }],
      generationConfig: { maxOutputTokens: 32 },
    }),
    signal,
  });
}

export async function fetchGeminiModels(
  profile: ProviderProfile,
  signal: AbortSignal,
): Promise<FetchedModelItem[]> {
  if (isMagpieProfile(profile)) {
    return fetchOpenAIModels(
      { ...profile, baseUrl: `${extractMagpieOrigin(profile.baseUrl)}/v1` },
      signal,
    );
  }
  const endpoint = `${resolveGeminiApiBase(profile.baseUrl)}/models?pageSize=100`;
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
      inputTokenLimit?: number;
      outputTokenLimit?: number;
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
    const contextWindow =
      typeof item.inputTokenLimit === 'number' && item.inputTokenLimit >= 4096
        ? Math.round(item.inputTokenLimit)
        : undefined;
    const maxOutputTokens =
      typeof item.outputTokenLimit === 'number' && item.outputTokenLimit >= 256
        ? Math.round(item.outputTokenLimit)
        : undefined;
    models.push({
      id,
      label: item.displayName && item.displayName !== id ? item.displayName : undefined,
      ...(contextWindow ? { contextWindow } : {}),
      ...(maxOutputTokens ? { maxOutputTokens } : {}),
    });
  }
  return models;
}
