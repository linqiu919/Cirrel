import type {
  PageContext,
  ProviderProfile,
  WebSearchSettings,
  WebSearchSource,
} from '../types';
import { isDeepSeekOfficialUrl } from './defaults';
import { extractErrorMessage } from './llm/sse';

export type NativeWebSearchVendor = 'deepseek' | 'gemini' | 'openrouter';

export interface ResolvedWebSearchRoute {
  mode: 'exa' | 'tavily' | 'native' | 'unconfigured';
  nativeVendor?: NativeWebSearchVendor;
}

export interface WebSearchResult {
  ok: boolean;
  engine: 'exa' | 'tavily';
  query: string;
  sources: WebSearchSource[];
  latencyMs: number;
  message?: string;
}

function isOpenRouterUrl(baseUrl: string): boolean {
  return /^https?:\/\/([^/]+\.)?openrouter\.ai(\/|$)/i.test(baseUrl.trim());
}

function isGoogleGeminiOfficialUrl(baseUrl: string): boolean {
  return /^https?:\/\/generativelanguage\.googleapis\.com(\/|$)/i.test(baseUrl.trim());
}

/**
 * Determine whether the active provider profile supports native server-side web search.
 */
export function supportsNativeWebSearch(
  profile: ProviderProfile,
): NativeWebSearchVendor | null {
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
  return null;
}

/**
 * Resolve which web search engine should handle the current request.
 */
export function resolveWebSearchRoute(
  settings: WebSearchSettings,
  profile: ProviderProfile,
): ResolvedWebSearchRoute {
  const hasExa = settings.exaApiKey.trim().length > 0;
  const hasTavily = settings.tavilyApiKey.trim().length > 0;
  const nativeVendor = supportsNativeWebSearch(profile);

  if (settings.provider === 'exa') {
    if (hasExa) return { mode: 'exa' };
    if (hasTavily) return { mode: 'tavily' };
    if (nativeVendor) return { mode: 'native', nativeVendor };
    return { mode: 'unconfigured' };
  }

  if (settings.provider === 'tavily') {
    if (hasTavily) return { mode: 'tavily' };
    if (hasExa) return { mode: 'exa' };
    if (nativeVendor) return { mode: 'native', nativeVendor };
    return { mode: 'unconfigured' };
  }

  if (settings.provider === 'native') {
    if (nativeVendor) return { mode: 'native', nativeVendor };
    if (hasExa) return { mode: 'exa' };
    if (hasTavily) return { mode: 'tavily' };
    return { mode: 'unconfigured' };
  }

  // 'auto': prefer configured BYOK search API (works across all models), fallback to native
  if (hasExa) return { mode: 'exa' };
  if (hasTavily) return { mode: 'tavily' };
  if (nativeVendor) return { mode: 'native', nativeVendor };
  return { mode: 'unconfigured' };
}

export function getWebSearchRouteLabel(
  route: ResolvedWebSearchRoute,
  isZh: boolean,
): string {
  if (route.mode === 'exa') return 'Exa';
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
    return isZh ? '模型原生联网' : 'Model Native';
  }
  return isZh ? '未配置' : 'Unconfigured';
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
    if (!src.url) continue;
    map.set(src.url, src);
  }
  for (const src of incoming) {
    if (!src.url) continue;
    const prev = map.get(src.url);
    if (!prev) {
      map.set(src.url, {
        ...src,
        title: (src.title || '').trim() || extractDomain(src.url),
        siteName: src.siteName || extractDomain(src.url),
      });
    } else {
      map.set(src.url, {
        ...prev,
        title:
          prev.title && prev.title !== extractDomain(prev.url)
            ? prev.title
            : (src.title || '').trim() || prev.title,
        snippet: prev.snippet || src.snippet,
        siteName: prev.siteName || src.siteName || extractDomain(src.url),
        publishedDate: prev.publishedDate || src.publishedDate,
      });
    }
  }
  return Array.from(map.values());
}

const CONTEXT_REF_RE =
  /(这个|这篇|文中|文章|帖子|视频|作者|博主|楼主|他|她|它|上面|刚才|真伪|真的吗|靠谱吗|是不是|准确吗|可信吗|核实|核查|求证|查证|最新|现状|背景|来源|出处|this|that|article|post|video|author|claim|true|real|fake|verify|fact[\s-]?check|accurate|latest|update|they|he|she|it)/i;

/**
 * Construct a high-precision search query combining the user's question with
 * page title context when the question references the page being read.
 */
export function buildWebSearchQuery(
  userQuestion: string,
  page: PageContext | null,
): string {
  const cleanQuestion = userQuestion.replace(/\s+/g, ' ').trim();
  if (!page || page.restricted || !page.title) {
    return cleanQuestion.slice(0, 240);
  }

  // Strip common site suffixes like " - 知乎", " | GitHub", " _哔哩哔哩_bilibili"
  const cleanTitle = page.title
    .replace(/\s*[-_|–—·]\s*(哔哩哔哩|bilibili|YouTube|知乎|V2EX|Reddit|GitHub|Stack Overflow|Medium|Substack|Hacker News).*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleanTitle) return cleanQuestion.slice(0, 240);

  const needsPageContext =
    cleanQuestion.length < 48 || CONTEXT_REF_RE.test(cleanQuestion);

  if (!needsPageContext) {
    return cleanQuestion.slice(0, 240);
  }

  const titleSnippet = cleanTitle.slice(0, 90);
  // Avoid duplicating if the user already typed the title
  if (cleanQuestion.toLowerCase().includes(titleSnippet.toLowerCase().slice(0, 18))) {
    return cleanQuestion.slice(0, 240);
  }

  return `${titleSnippet} ${cleanQuestion}`.slice(0, 240);
}

/**
 * Format external search results into a clean, structured evidence block
 * injected alongside the user's question without colliding with page [n] citations.
 */
export function formatWebSearchContext(
  query: string,
  sources: WebSearchSource[],
): string {
  if (sources.length === 0) return '';
  const items = sources.map((src, idx) => {
    const header = `[W${idx + 1}] ${src.title}${src.siteName ? ` (${src.siteName})` : ''}${
      src.publishedDate ? ` · ${src.publishedDate.slice(0, 10)}` : ''
    }`;
    const snippet = src.snippet ? `\n摘要: ${src.snippet.slice(0, 480)}` : '';
    return `${header}\nURL: ${src.url}${snippet}`;
  });

  return [
    '',
    '---',
    `[实时联网检索参考资料 | 查询词: "${query}"]`,
    '以下为本次追问自动检索到的外部公开网页证据（与当前正在阅读的网页相互独立，可用于核查事实真伪、补充背景或确认最新进展）：',
    ...items,
    '',
    '联网证据引用规范：',
    '- 引用当前正在阅读的网页原文时，仍使用 [1]、[2] 等原网页段落编号；',
    '- 引用上述外部联网检索来源时，请用 Markdown 链接（如 [来源名](URL)）明确标明出处，不要与原网页 [1]、[2] 段落编号混用；',
    '- 若外部来源与当前网页说法存在冲突或无法证实，请客观指出差异与依据。',
  ].join('\n');
}

async function searchWithExa(
  apiKey: string,
  query: string,
  maxResults: number,
  signal?: AbortSignal,
): Promise<WebSearchSource[]> {
  const res = await fetch('https://api.exa.ai/search', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey.trim(),
    },
    body: JSON.stringify({
      query,
      type: 'auto',
      numResults: Math.min(10, Math.max(1, maxResults)),
      contents: {
        highlights: {
          maxCharacters: 600,
        },
      },
    }),
    signal,
  });

  if (!res.ok) {
    throw new Error(await extractErrorMessage(res));
  }

  const json = (await res.json()) as {
    results?: Array<{
      title?: string | null;
      url?: string;
      publishedDate?: string | null;
      highlights?: string[];
      summary?: string;
      text?: string;
    }>;
  };

  const results = Array.isArray(json.results) ? json.results : [];
  const sources: WebSearchSource[] = [];
  for (const item of results) {
    if (!item.url) continue;
    const highlightText = Array.isArray(item.highlights)
      ? item.highlights.filter(Boolean).join(' ... ')
      : '';
    const snippet = (highlightText || item.summary || item.text || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 500);
    sources.push({
      title: (item.title || '').trim() || extractDomain(item.url),
      url: item.url,
      snippet: snippet || undefined,
      siteName: extractDomain(item.url),
      publishedDate: item.publishedDate || undefined,
    });
  }
  return sources;
}

async function searchWithTavily(
  apiKey: string,
  query: string,
  maxResults: number,
  signal?: AbortSignal,
): Promise<WebSearchSource[]> {
  const res = await fetch('https://api.tavily.com/search', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey.trim()}`,
    },
    body: JSON.stringify({
      query,
      search_depth: 'basic',
      max_results: Math.min(10, Math.max(1, maxResults)),
      include_answer: false,
    }),
    signal,
  });

  if (!res.ok) {
    throw new Error(await extractErrorMessage(res));
  }

  const json = (await res.json()) as {
    results?: Array<{
      title?: string;
      url?: string;
      content?: string;
      published_date?: string | null;
    }>;
  };

  const results = Array.isArray(json.results) ? json.results : [];
  const sources: WebSearchSource[] = [];
  for (const item of results) {
    if (!item.url) continue;
    const snippet = (item.content || '').replace(/\s+/g, ' ').trim().slice(0, 500);
    sources.push({
      title: (item.title || '').trim() || extractDomain(item.url),
      url: item.url,
      snippet: snippet || undefined,
      siteName: extractDomain(item.url),
      publishedDate: item.published_date || undefined,
    });
  }
  return sources;
}

export async function executeExternalWebSearch(opts: {
  engine: 'exa' | 'tavily';
  apiKey: string;
  query: string;
  maxResults?: number;
  signal?: AbortSignal;
}): Promise<WebSearchResult> {
  const started = performance.now();
  const maxResults = opts.maxResults ?? 5;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);

  const onExternalAbort = () => controller.abort();
  opts.signal?.addEventListener('abort', onExternalAbort, { once: true });

  try {
    const sources =
      opts.engine === 'exa'
        ? await searchWithExa(opts.apiKey, opts.query, maxResults, controller.signal)
        : await searchWithTavily(opts.apiKey, opts.query, maxResults, controller.signal);

    return {
      ok: true,
      engine: opts.engine,
      query: opts.query,
      sources: mergeWebSources(undefined, sources),
      latencyMs: Math.round(performance.now() - started),
    };
  } catch (err) {
    const latencyMs = Math.round(performance.now() - started);
    if (controller.signal.aborted && !opts.signal?.aborted) {
      return {
        ok: false,
        engine: opts.engine,
        query: opts.query,
        sources: [],
        latencyMs,
        message: '联网检索超时 (12s)',
      };
    }
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      engine: opts.engine,
      query: opts.query,
      sources: [],
      latencyMs,
      message: msg || '联网检索失败',
    };
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener('abort', onExternalAbort);
  }
}

export async function testWebSearchConnection(
  engine: 'exa' | 'tavily',
  apiKey: string,
): Promise<{ ok: boolean; latencyMs: number; message: string }> {
  if (!apiKey.trim()) {
    return { ok: false, latencyMs: 0, message: '请先填写 API Key' };
  }
  const result = await executeExternalWebSearch({
    engine,
    apiKey,
    query: 'Chrome Web Store',
    maxResults: 1,
  });
  if (result.ok) {
    return {
      ok: true,
      latencyMs: result.latencyMs,
      message: `连接成功 (${result.latencyMs}ms · 返回 ${result.sources.length} 条结果)`,
    };
  }
  return {
    ok: false,
    latencyMs: result.latencyMs,
    message: result.message || '连接失败',
  };
}
