// Request URL resolution for all three protocols. Kept free of heavy imports so the settings UI can
// preview the final URL without pulling the protocol adapters into the side panel bundle.
import type { OpenAIApiMode, ProviderProfile } from '../../types';
import { isDeepSeekOfficialUrl } from '../defaults';

const OPENAI_FALLBACK_BASE = 'https://api.openai.com/v1';
const ANTHROPIC_FALLBACK_BASE = 'https://api.anthropic.com';
const GEMINI_FALLBACK_BASE = 'https://generativelanguage.googleapis.com';

function trimBase(baseUrl: string, fallback: string): string {
  return (baseUrl || fallback).trim().replace(/\/+$/, '');
}

/**
 * OpenAI-compatible: a bare host (no path) gets the de-facto `/v1` prefix; any explicit path is kept
 * verbatim (e.g. `/api/paas/v4`, `/api/v3`, `/v1beta/openai`). DeepSeek official serves the root path.
 */
function withDefaultV1(base: string): string {
  try {
    const u = new URL(base);
    if ((u.pathname === '' || u.pathname === '/') && !u.search && !isDeepSeekOfficialUrl(base)) {
      return `${base}/v1`;
    }
  } catch {
    // Invalid URL: leave as-is and let the request report it
  }
  return base;
}

export function resolveOpenAIApiMode(profile: Pick<ProviderProfile, 'baseUrl' | 'openaiApiMode'>): OpenAIApiMode {
  if (profile.openaiApiMode === 'responses') return 'responses';
  if (trimBase(profile.baseUrl, '').endsWith('/responses')) return 'responses';
  return 'chat';
}

export function resolveOpenAIEndpoint(baseUrl: string, mode: OpenAIApiMode = 'chat'): string {
  let trimmed = trimBase(baseUrl, OPENAI_FALLBACK_BASE);
  if (mode === 'responses') {
    if (trimmed.endsWith('/responses')) return trimmed;
    if (trimmed.endsWith('/chat/completions')) {
      return `${trimmed.slice(0, -'/chat/completions'.length)}/responses`;
    }
    return `${withDefaultV1(trimmed)}/responses`;
  }
  if (trimmed.endsWith('/chat/completions')) return trimmed;
  if (trimmed.endsWith('/responses')) {
    trimmed = trimmed.slice(0, -'/responses'.length);
    return `${trimmed}/chat/completions`;
  }
  return `${withDefaultV1(trimmed)}/chat/completions`;
}

export function resolveOpenAIModelsEndpoint(baseUrl: string): string {
  const trimmed = trimBase(baseUrl, OPENAI_FALLBACK_BASE);
  if (trimmed.endsWith('/models')) return trimmed;
  if (trimmed.endsWith('/chat/completions')) {
    return `${trimmed.slice(0, -'/chat/completions'.length)}/models`;
  }
  if (trimmed.endsWith('/responses')) {
    return `${trimmed.slice(0, -'/responses'.length)}/models`;
  }
  return `${withDefaultV1(trimmed)}/models`;
}

export function resolveAnthropicEndpoint(baseUrl: string): string {
  const trimmed = trimBase(baseUrl, ANTHROPIC_FALLBACK_BASE);
  if (trimmed.endsWith('/messages')) return trimmed;
  if (trimmed.endsWith('/v1')) return `${trimmed}/messages`;
  return `${trimmed}/v1/messages`;
}

export function resolveAnthropicModelsEndpoint(baseUrl: string): string {
  let trimmed = trimBase(baseUrl, ANTHROPIC_FALLBACK_BASE);
  if (trimmed.endsWith('/messages')) {
    trimmed = trimmed.slice(0, -'/messages'.length);
  }
  if (trimmed.endsWith('/models')) return trimmed;
  if (trimmed.endsWith('/v1')) return `${trimmed}/models`;
  return `${trimmed}/v1/models`;
}

export function resolveGeminiApiBase(baseUrl: string): string {
  const trimmed = trimBase(baseUrl, GEMINI_FALLBACK_BASE);
  return /\/v1(beta)?$/.test(trimmed) ? trimmed : `${trimmed}/v1beta`;
}

export function resolveGeminiEndpoint(baseUrl: string, model: string, stream: boolean): string {
  const cleanModel = model.trim().replace(/^models\//, '');
  const action = stream ? 'streamGenerateContent?alt=sse' : 'generateContent';
  return `${resolveGeminiApiBase(baseUrl)}/models/${encodeURIComponent(cleanModel)}:${action}`;
}

/** Human-readable chat request URL for the settings preview. */
export function describeChatEndpoint(
  profile: Pick<ProviderProfile, 'protocol' | 'baseUrl' | 'model' | 'openaiApiMode'>,
): string {
  switch (profile.protocol) {
    case 'openai':
      return resolveOpenAIEndpoint(profile.baseUrl, resolveOpenAIApiMode(profile));
    case 'anthropic':
      return resolveAnthropicEndpoint(profile.baseUrl);
    case 'gemini': {
      const model = profile.model.trim().replace(/^models\//, '') || '{model}';
      return `${resolveGeminiApiBase(profile.baseUrl)}/models/${model}:streamGenerateContent`;
    }
    default:
      return profile.baseUrl;
  }
}
