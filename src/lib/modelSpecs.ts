import type { FetchedModelItem, LLMProtocol, ProviderProfile } from '../types';
import { DEFAULT_MAX_OUTPUT_TOKENS } from './defaults';

export type ModelSpecSource = 'api' | 'catalog' | 'inferred';

export interface ModelSpecRecommendation {
  contextWindow: number;
  contextSource: ModelSpecSource;
  /** Safe recommended context ceiling (caps >200k models at 200k to avoid long-context surcharge/decay) */
  recommendedContextWindow: number;
  maxOutputLimit: number;
  outputSource: ModelSpecSource;
  /** Overall highest-confidence source for badge display */
  source: ModelSpecSource;
  /** Safe recommended max_tokens for webpage reading & Q&A */
  recommendedMaxOutput: number;
  /** Model-aware 4-step output presets that never exceed maxOutputLimit */
  outputPresets: number[];
}

interface CatalogEntry {
  contextWindow: number;
  maxOutputLimit: number;
}

const SAFE_CONTEXT_WINDOW = 200000; // 200k (avoids >200k long-context pricing tiers & quality decay)
const SAFE_OUTPUT_NORMAL = 16384; // 16k
const SAFE_OUTPUT_THINKING = 32768; // 32k

function matchExplicitContextHint(modelLower: string): number | undefined {
  const explicitM = modelLower.match(/(?:^|[-_/:])(\d+)m(?:$|[-_/:])/);
  if (explicitM) {
    const n = Number(explicitM[1]);
    if (n >= 1 && n <= 10) return n * 1000000;
  }
  const explicitK = modelLower.match(/(?:^|[-_/:])(\d{1,3})k(?:$|[-_/:])/);
  if (explicitK) {
    const n = Number(explicitK[1]);
    if (n >= 4 && n <= 1024) return n * 1024;
  }
  return undefined;
}

/**
 * Offline built-in specification table for mainstream models (zero external requests).
 * Returns exact known contextWindow and maxOutputLimit when matched, or null to fall back to protocol defaults.
 */
function matchCatalogSpec(model: string): CatalogEntry | null {
  const m = model.trim().toLowerCase();
  if (!m) return null;
  const base = m.includes('/') ? m.slice(m.lastIndexOf('/') + 1) : m;

  // Google Gemini & Gemma
  if (base.includes('gemini')) {
    if (/gemini-(?:2\.5|3|4|5)/.test(base)) {
      return { contextWindow: 1048576, maxOutputLimit: 65536 };
    }
    if (base.includes('2.0')) {
      return { contextWindow: 1048576, maxOutputLimit: 8192 };
    }
    if (base.includes('1.5-pro')) {
      return { contextWindow: 2000000, maxOutputLimit: 8192 };
    }
    if (base.includes('1.5')) {
      return { contextWindow: 1048576, maxOutputLimit: 8192 };
    }
    return { contextWindow: 1048576, maxOutputLimit: 65536 };
  }
  if (base.includes('gemma')) {
    if (/gemma-4/.test(base)) return { contextWindow: 262144, maxOutputLimit: 32768 };
    return { contextWindow: 131072, maxOutputLimit: 8192 };
  }

  // Anthropic Claude
  if (base.includes('claude')) {
    // Claude 5+ / Fable / Mythos / 4.6-4.9 -> 1M context, 128k output
    if (
      /(?:sonnet|opus|haiku|fable|mythos)[-_](?:4[.-][6-9]|[5-9])/.test(base) ||
      /claude[-_](?:fable|mythos|[5-9])/.test(base) ||
      /claude[-_]4[.-][6-9]/.test(base)
    ) {
      return { contextWindow: 1000000, maxOutputLimit: 128000 };
    }
    // Claude 4.5 -> 200k default context (1M beta), 64k output
    if (/(?:sonnet|opus|haiku)[-_]4[.-]5|claude[-_]4[.-]5/.test(base)) {
      return { contextWindow: 200000, maxOutputLimit: 64000 };
    }
    // Claude 4 / 4.1 -> 200k context, Opus 4 = 32k, Sonnet 4 = 64k
    if (/(?:sonnet|opus|haiku)[-_]4|claude[-_]4/.test(base)) {
      return {
        contextWindow: 200000,
        maxOutputLimit: base.includes('opus') ? 32000 : 64000,
      };
    }
    // Claude 3.7 -> 200k context, 64k output
    if (/3[.-]7/.test(base)) {
      return { contextWindow: 200000, maxOutputLimit: 64000 };
    }
    // Claude 3.5 -> 200k context, 8k output
    if (/3[.-]5/.test(base)) {
      return { contextWindow: 200000, maxOutputLimit: 8192 };
    }
    return { contextWindow: 200000, maxOutputLimit: 4096 };
  }

  // OpenAI GPT-6 / GPT-5 / GPT-4 / o-series
  if (base.includes('gpt-6') || /gpt-5\.[4-9]/.test(base)) {
    return { contextWindow: 1050000, maxOutputLimit: 128000 };
  }
  if (base.includes('gpt-5')) {
    return { contextWindow: 400000, maxOutputLimit: 128000 };
  }
  if (base.includes('gpt-4.1')) {
    return { contextWindow: 1047576, maxOutputLimit: 32768 };
  }
  if (/^(o3|o4)($|[-.])/.test(base)) {
    return { contextWindow: 200000, maxOutputLimit: 100000 };
  }
  if (/^o1-mini/.test(base)) {
    return { contextWindow: 128000, maxOutputLimit: 65536 };
  }
  if (/^o1($|[-.])/.test(base)) {
    return { contextWindow: 200000, maxOutputLimit: 100000 };
  }
  if (base.includes('gpt-4o')) {
    return { contextWindow: 128000, maxOutputLimit: 16384 };
  }
  if (base.includes('gpt-4-turbo') || base.includes('gpt-4')) {
    return { contextWindow: 128000, maxOutputLimit: 4096 };
  }
  if (base.includes('gpt-3.5')) {
    return { contextWindow: 16385, maxOutputLimit: 4096 };
  }

  // DeepSeek
  if (/deepseek-(?:v[4-9]|flash)/.test(base)) {
    return { contextWindow: 1048576, maxOutputLimit: 65536 };
  }
  if (base.includes('deepseek-reasoner') || /deepseek-r1/.test(base)) {
    return { contextWindow: 131072, maxOutputLimit: 65536 };
  }
  if (base.includes('deepseek')) {
    return { contextWindow: 131072, maxOutputLimit: 8192 };
  }

  // Qwen / Tongyi
  if (m.includes('qwen-long')) {
    return { contextWindow: 1000000, maxOutputLimit: 32768 };
  }
  if (/qwen[-_]?4/.test(base)) {
    return { contextWindow: 1048576, maxOutputLimit: 65536 };
  }
  if (/qwen[-_]?3|qwq|qvq/.test(base)) {
    return { contextWindow: 131072, maxOutputLimit: 32768 };
  }
  if (m.includes('qwen')) {
    return { contextWindow: 131072, maxOutputLimit: 8192 };
  }

  // Kimi / Moonshot
  if (m.includes('kimi-k2') || m.includes('kimi')) {
    return { contextWindow: 262144, maxOutputLimit: 32768 };
  }
  if (m.includes('moonshot')) {
    return { contextWindow: 131072, maxOutputLimit: 8192 };
  }

  // xAI Grok
  if (m.includes('grok-4')) {
    return { contextWindow: 256000, maxOutputLimit: 65536 };
  }
  if (m.includes('grok-3') || m.includes('grok')) {
    return { contextWindow: 131072, maxOutputLimit: 32768 };
  }

  // Meta Llama
  if (m.includes('llama-4') || m.includes('llama4')) {
    return { contextWindow: 1048576, maxOutputLimit: 32768 };
  }
  if (m.includes('llama')) {
    return { contextWindow: 131072, maxOutputLimit: 8192 };
  }

  // Zhipu GLM
  if (/glm[-_]?(?:4\.5|4\.6|4\.7|5)/.test(base)) {
    return { contextWindow: 131072, maxOutputLimit: 32768 };
  }
  if (m.includes('glm')) {
    return { contextWindow: 131072, maxOutputLimit: 8192 };
  }

  // MiniMax / Mistral / Doubao / Hunyuan
  if (m.includes('minimax')) {
    return { contextWindow: 204800, maxOutputLimit: 32768 };
  }
  if (m.includes('mistral') || m.includes('doubao') || m.includes('hunyuan')) {
    return { contextWindow: 131072, maxOutputLimit: 16384 };
  }

  return null;
}

function getProtocolFallback(protocol: LLMProtocol): CatalogEntry {
  if (protocol === 'gemini') {
    return { contextWindow: 1048576, maxOutputLimit: 65536 };
  }
  if (protocol === 'anthropic') {
    return { contextWindow: 200000, maxOutputLimit: 16384 };
  }
  return { contextWindow: 131072, maxOutputLimit: 16384 };
}

export function buildOutputPresetsForLimit(maxOutputLimit: number): number[] {
  const cap = Math.max(1024, Math.round(maxOutputLimit));
  let candidates: number[];
  if (cap <= 4096) {
    candidates = [1024, 2048, 3072, cap];
  } else if (cap <= 8192) {
    candidates = [2048, 4096, 6144, cap];
  } else if (cap <= 16384) {
    candidates = [4096, 8192, 12288, cap];
  } else if (cap <= 32768) {
    candidates = [4096, 8192, 16384, cap];
  } else if (cap <= 65536) {
    candidates = [8192, 16384, 32768, cap];
  } else {
    candidates = [8192, 16384, 32768, 65536];
  }
  return Array.from(new Set(candidates.filter((v) => v <= cap && v >= 256))).sort((a, b) => a - b);
}

/**
 * Resolve model context window, max output ceiling, and safe recommended output tokens.
 * Priority: Provider /models API metadata > Offline built-in catalog > Protocol fallback.
 * Never makes any external network requests.
 */
export function getModelSpecRecommendation(
  model: string,
  protocol: LLMProtocol,
  options?: {
    availableModels?: FetchedModelItem[];
    thinkingEnabled?: boolean;
  },
): ModelSpecRecommendation {
  const trimmed = model.trim();
  const matchedApi = trimmed
    ? options?.availableModels?.find((item) => item.id === trimmed)
    : undefined;
  const explicitHint = matchExplicitContextHint(trimmed.toLowerCase());
  const catalog = matchCatalogSpec(trimmed);
  const fallback = getProtocolFallback(protocol);

  let contextWindow: number;
  let contextSource: ModelSpecSource;
  if (matchedApi?.contextWindow && matchedApi.contextWindow >= 4096) {
    contextWindow = matchedApi.contextWindow;
    contextSource = 'api';
  } else if (explicitHint) {
    contextWindow = explicitHint;
    contextSource = 'catalog';
  } else if (catalog) {
    contextWindow = catalog.contextWindow;
    contextSource = 'catalog';
  } else {
    contextWindow = fallback.contextWindow;
    contextSource = 'inferred';
  }

  let maxOutputLimit: number;
  let outputSource: ModelSpecSource;
  if (matchedApi?.maxOutputTokens && matchedApi.maxOutputTokens >= 256) {
    maxOutputLimit = matchedApi.maxOutputTokens;
    outputSource = 'api';
  } else if (catalog) {
    maxOutputLimit = catalog.maxOutputLimit;
    outputSource = 'catalog';
  } else {
    maxOutputLimit = fallback.maxOutputLimit;
    outputSource = 'inferred';
  }

  const recommendedContextWindow = Math.min(contextWindow, SAFE_CONTEXT_WINDOW);
  const targetSafe = options?.thinkingEnabled ? SAFE_OUTPUT_THINKING : SAFE_OUTPUT_NORMAL;
  const recommendedMaxOutput = Math.min(maxOutputLimit, targetSafe);
  const outputPresets = buildOutputPresetsForLimit(maxOutputLimit);

  const source: ModelSpecSource =
    contextSource === 'api' || outputSource === 'api'
      ? 'api'
      : contextSource === 'catalog' || outputSource === 'catalog'
        ? 'catalog'
        : 'inferred';

  return {
    contextWindow,
    contextSource,
    recommendedContextWindow,
    maxOutputLimit,
    outputSource,
    source,
    recommendedMaxOutput,
    outputPresets,
  };
}

/**
 * Compute consistent model/contextWindow/maxTokens updates when switching a profile
 * to a new model ID, preserving explicit user overrides while keeping defaults safe.
 */
export function resolveModelSwitchPatch(
  profile: Pick<
    ProviderProfile,
    'model' | 'protocol' | 'thinkingEnabled' | 'maxTokens' | 'contextWindow' | 'availableModels'
  >,
  nextModelId: string,
  availableModelsOverride?: FetchedModelItem[],
): { model: string; maxTokens: number; contextWindow: number | undefined } {
  const models =
    availableModelsOverride && availableModelsOverride.length > 0
      ? availableModelsOverride
      : profile.availableModels;

  if (nextModelId === profile.model) {
    return {
      model: nextModelId,
      maxTokens: profile.maxTokens,
      contextWindow: profile.contextWindow,
    };
  }

  const prevSpec = getModelSpecRecommendation(profile.model, profile.protocol, {
    availableModels: models,
    thinkingEnabled: profile.thinkingEnabled,
  });
  const nextSpec = getModelSpecRecommendation(nextModelId, profile.protocol, {
    availableModels: models,
    thinkingEnabled: profile.thinkingEnabled,
  });

  const shouldSyncMaxTokens =
    !profile.model.trim() ||
    profile.maxTokens === prevSpec.recommendedMaxOutput ||
    profile.maxTokens === DEFAULT_MAX_OUTPUT_TOKENS ||
    (nextSpec.outputSource !== 'inferred' && profile.maxTokens > nextSpec.maxOutputLimit);

  const prevRecommendedCtxSetting =
    prevSpec.recommendedContextWindow < prevSpec.contextWindow
      ? prevSpec.recommendedContextWindow
      : undefined;
  const nextRecommendedCtxSetting =
    nextSpec.recommendedContextWindow < nextSpec.contextWindow
      ? nextSpec.recommendedContextWindow
      : undefined;

  const shouldSyncContextWindow =
    !profile.model.trim() ||
    profile.contextWindow === undefined ||
    profile.contextWindow === prevRecommendedCtxSetting ||
    (nextSpec.contextSource !== 'inferred' && profile.contextWindow > nextSpec.contextWindow);

  return {
    model: nextModelId,
    maxTokens: shouldSyncMaxTokens ? nextSpec.recommendedMaxOutput : profile.maxTokens,
    contextWindow: shouldSyncContextWindow ? nextRecommendedCtxSetting : profile.contextWindow,
  };
}
