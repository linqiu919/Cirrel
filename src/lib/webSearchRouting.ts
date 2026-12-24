import type {
  ProviderProfile,
  WebSearchSettings,
  WebSearchSource,
} from '../types';
import { isDeepSeekOfficialUrl } from './defaults';

export type NativeWebSearchVendor = 'deepseek' | 'gemini' | 'openrouter' | 'openai' | 'magpie';

export interface ResolvedWebSearchRoute {
  mode: 'exa' | 'tavily' | 'native' | 'unconfigured';
  nativeVendor?: NativeWebSearchVendor;
  /** True when Exa uses the official keyless hosted MCP endpoint (https://mcp.exa.ai/mcp) */
  exaKeyless?: boolean;
}

export function isOpenRouterUrl(baseUrl: string): boolean {
  return /^https?:\/\/([^/]+\.)?openrouter\.ai(\/|$)/i.test(baseUrl.trim());
}

export function isGoogleGeminiOfficialUrl(baseUrl: string): boolean {
  return /^https?:\/\/generativelanguage\.googleapis\.com(\/|$)/i.test(baseUrl.trim());
}

export function isOfficialOpenAIUrl(baseUrl: string): boolean {
  return /^https?:\/\/api\.openai\.com(\/|$)/i.test(baseUrl.trim());
}

function isMagpieProfileLite(
  profile: Pick<ProviderProfile, 'id' | 'baseUrl' | 'providerKind'>,
): boolean {
  if (profile.providerKind === 'magpie' || profile.id === 'profile-magpie-local') return true;
  try {
    const u = new URL(profile.baseUrl.trim());
    const host = u.hostname.toLowerCase();
    return (host === '127.0.0.1' || host === 'localhost') && u.port === '3425';
  } catch {
    return false;
  }
}

/**
 * Determine whether the active provider profile supports native server-side web search.
 */
export function supportsNativeWebSearch(
  profile: ProviderProfile,
): NativeWebSearchVendor | null {
  if (isMagpieProfileLite(profile)) {
    return 'magpie';
  }
  if (profile.protocol === 'gemini' && isGoogleGeminiOfficialUrl(profile.baseUrl)) {
    return 'gemini';
  }
  if (
    (profile.protocol === 'openai' || profile.protocol === 'anthropic') &&
    isDeepSeekOfficialUrl(profile.baseUrl)
  ) {
    return 'deepseek';
  }
  if (profile.protocol === 'openai' && isOpenRouterUrl(profile.baseUrl)) {
    return 'openrouter';
  }
  if (
    profile.protocol === 'openai' &&
    isOfficialOpenAIUrl(profile.baseUrl) &&
    (profile.openaiApiMode === 'responses' ||
      profile.baseUrl.trim().replace(/\/+$/, '').endsWith('/responses'))
  ) {
    return 'openai';
  }
  return null;
}

/**
 * Resolve which web search engine should handle the current request.
 * Exa supports both BYOK API Key (api.exa.ai) and official keyless hosted MCP (mcp.exa.ai/mcp).
 */
export function resolveWebSearchRoute(
  settings: WebSearchSettings,
  profile: ProviderProfile,
): ResolvedWebSearchRoute {
  const hasExa = settings.exaApiKey.trim().length > 0;
  const hasTavily = settings.tavilyApiKey.trim().length > 0;
  const nativeVendor = supportsNativeWebSearch(profile);

  if (settings.provider === 'exa') {
    return { mode: 'exa', exaKeyless: !hasExa };
  }

  if (settings.provider === 'tavily') {
    if (hasTavily) return { mode: 'tavily' };
    if (hasExa) return { mode: 'exa', exaKeyless: false };
    if (nativeVendor) return { mode: 'native', nativeVendor };
    return { mode: 'exa', exaKeyless: true };
  }

  if (settings.provider === 'native') {
    if (nativeVendor) return { mode: 'native', nativeVendor };
    if (hasExa) return { mode: 'exa', exaKeyless: false };
    if (hasTavily) return { mode: 'tavily' };
    return { mode: 'exa', exaKeyless: true };
  }

  // 'auto': prefer user's own search key -> native search -> Exa keyless MCP fallback
  if (hasExa) return { mode: 'exa', exaKeyless: false };
  if (hasTavily) return { mode: 'tavily' };
  if (nativeVendor) return { mode: 'native', nativeVendor };
  return { mode: 'exa', exaKeyless: true };
}

export function getWebSearchRouteLabel(
  route: ResolvedWebSearchRoute,
  isZh: boolean,
): string {
  if (route.mode === 'exa') {
    return route.exaKeyless ? (isZh ? 'Exa 免 Key' : 'Exa Keyless') : 'Exa';
  }
  if (route.mode === 'tavily') return 'Tavily';
  if (route.mode === 'native') {
    if (route.nativeVendor === 'deepseek') {
      return isZh ? 'DeepSeek 原生联网' : 'DeepSeek Native';
    }
    if (route.nativeVendor === 'gemini') {
      return isZh ? 'Gemini Google 搜索' : 'Gemini Google Search';
    }
    if (route.nativeVendor === 'openrouter') {
      return isZh ? 'OpenRouter 联网' : 'OpenRouter Web';
    }
    if (route.nativeVendor === 'openai') {
      return isZh ? 'OpenAI 原生联网' : 'OpenAI Web Search';
    }
    if (route.nativeVendor === 'magpie') {
      return isZh ? 'Magpie 原生联网' : 'Magpie Native Web';
    }
    return isZh ? '模型原生联网' : 'Model Native';
  }
  return isZh ? '未配置' : 'Unconfigured';
}

/**
 * Validate and normalize an external link to http(s) only, rejecting javascript:/data:/file:/etc.
 */
export function sanitizeHttpUrl(raw?: string): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function extractDomain(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

export function mergeWebSources(
  existing: WebSearchSource[] | undefined,
  incoming: WebSearchSource[],
): WebSearchSource[] {
  const map = new Map<string, WebSearchSource>();
  for (const src of existing || []) {
    const safeUrl = sanitizeHttpUrl(src.url);
    if (!safeUrl) continue;
    map.set(safeUrl, { ...src, url: safeUrl });
  }
  for (const src of incoming) {
    const safeUrl = sanitizeHttpUrl(src.url);
    if (!safeUrl) continue;
    const prev = map.get(safeUrl);
    if (!prev) {
      map.set(safeUrl, {
        ...src,
        url: safeUrl,
        title: (src.title || '').trim() || extractDomain(safeUrl),
        siteName: src.siteName || extractDomain(safeUrl),
      });
    } else {
      map.set(safeUrl, {
        ...prev,
        title:
          prev.title && prev.title !== extractDomain(prev.url)
            ? prev.title
            : (src.title || '').trim() || prev.title,
        snippet: prev.snippet || src.snippet,
        siteName: prev.siteName || src.siteName || extractDomain(safeUrl),
        publishedDate: prev.publishedDate || src.publishedDate,
      });
    }
  }
  return Array.from(map.values());
}
