import type {
  PageContext,
  ProviderProfile,
  WebSearchSettings,
  WebSearchSource,
} from '../types';
import { isDeepSeekOfficialUrl } from './defaults';
import { extractErrorMessage } from './llm/sse';

export type NativeWebSearchVendor = 'deepseek' | 'gemini' | 'openrouter' | 'openai';

export interface ResolvedWebSearchRoute {
  mode: 'exa' | 'tavily' | 'native' | 'unconfigured';
  nativeVendor?: NativeWebSearchVendor;
  /** True when Exa uses the official keyless hosted MCP endpoint (https://mcp.exa.ai/mcp) */
  exaKeyless?: boolean;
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

function isOfficialOpenAIUrl(baseUrl: string): boolean {
  return /^https?:\/\/api\.openai\.com(\/|$)/i.test(baseUrl.trim());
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

function extractJsonRpcPayload(raw: string, contentType: string): Record<string, unknown> | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (contentType.includes('application/json') || trimmed.startsWith('{')) {
    try {
      return JSON.parse(trimmed) as Record<string, unknown>;
    } catch {
      // fall through to SSE extraction
    }
  }

  // Streamable HTTP SSE format: event: message\ndata: {...}\n\n
  const blocks = raw.split(/\r?\n\r?\n/);
  for (const block of blocks) {
    const dataLines: string[] = [];
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trimStart());
      }
    }
    if (dataLines.length === 0) continue;
    const joined = dataLines.join('\n').trim();
    if (!joined || joined === '[DONE]') continue;
    try {
      const parsed = JSON.parse(joined) as Record<string, unknown>;
      if ('result' in parsed || 'error' in parsed) {
        return parsed;
      }
    } catch {
      continue;
    }
  }

  return null;
}

function parseExaMcpText(text: string): WebSearchSource[] {
  const trimmed = text.trim();
  if (!trimmed) return [];

  // Fallback if Exa MCP returns structured JSON inside text content
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed) as
        | { results?: Array<{ title?: string; url?: string; publishedDate?: string; highlights?: string[]; summary?: string; text?: string }> }
        | Array<{ title?: string; url?: string; publishedDate?: string; highlights?: string[]; summary?: string; text?: string }>;
      const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed.results) ? parsed.results : [];
      if (list.length > 0) {
        return list
          .filter((item): item is typeof item & { url: string } => Boolean(item?.url))
          .map((item) => {
            const hl = Array.isArray(item.highlights) ? item.highlights.filter(Boolean).join(' ... ') : '';
            const snippet = (hl || item.summary || item.text || '').replace(/\s+/g, ' ').trim().slice(0, 500);
            return {
              title: (item.title || '').trim() || extractDomain(item.url),
              url: item.url,
              snippet: snippet || undefined,
              siteName: extractDomain(item.url),
              publishedDate: item.publishedDate || undefined,
            };
          });
      }
    } catch {
      // fall through to Markdown text block parsing
    }
  }

  const rawBlocks = trimmed.split(/\r?\n\s*---+\s*\r?\n/);
  const blocks: string[] = [];
  for (const b of rawBlocks) {
    // Secondary split in case multiple Title: entries appear without --- divider
    const sub = b.split(/\r?\n(?=Title:\s)/i);
    for (const s of sub) {
      if (s.trim()) blocks.push(s.trim());
    }
  }

  const sources: WebSearchSource[] = [];
  for (const block of blocks) {
    const lines = block.split(/\r?\n/);
    let title = '';
    let url = '';
    let publishedDate: string | undefined;
    let bodyStartIdx = -1;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (/^Title:\s*/i.test(line)) {
        title = line.replace(/^Title:\s*/i, '').trim();
      } else if (/^URL:\s*/i.test(line)) {
        url = line.replace(/^URL:\s*/i, '').trim();
      } else if (/^Published(?:\s+Date)?:\s*/i.test(line)) {
        const val = line.replace(/^Published(?:\s+Date)?:\s*/i, '').trim();
        if (val && !/^(n\/a|none|null|unknown)$/i.test(val)) {
          publishedDate = val;
        }
      } else if (/^(Highlights|Text|Summary|Content):\s*/i.test(line)) {
        const inline = line.replace(/^(Highlights|Text|Summary|Content):\s*/i, '').trim();
        bodyStartIdx = i + 1;
        if (inline) {
          lines[i] = inline;
          bodyStartIdx = i;
        }
        break;
      }
    }

    if (!url || !/^https?:\/\//i.test(url)) continue;

    const snippet =
      bodyStartIdx >= 0
        ? lines
            .slice(bodyStartIdx)
            .join(' ')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 500)
        : '';

    sources.push({
      title: title || extractDomain(url),
      url,
      snippet: snippet || undefined,
      siteName: extractDomain(url),
      publishedDate,
    });
  }

  return sources;
}

/**
 * Exa official hosted MCP keyless search (https://mcp.exa.ai/mcp).
 * Uses Streamable HTTP JSON-RPC `tools/call` -> `web_search_exa` with no API key required.
 */
async function searchWithExaMcp(
  query: string,
  maxResults: number,
  signal?: AbortSignal,
): Promise<WebSearchSource[]> {
  const res = await fetch('https://mcp.exa.ai/mcp', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: Date.now(),
      method: 'tools/call',
      params: {
        name: 'web_search_exa',
        arguments: {
          query,
          numResults: Math.min(10, Math.max(1, maxResults)),
        },
      },
    }),
    signal,
  });

  if (res.status === 429) {
    throw new Error('Exa 免 Key 免费额度已达上限 (429)，可填写 Exa API Key 提升额度');
  }
  if (res.status === 403) {
    throw new Error('Exa 免 Key 模式当前网络受限 (403，需 IPv4 直连)，请填写 Exa API Key 或切换其他引擎');
  }
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res));
  }

  const rawText = await res.text();
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const rpc = extractJsonRpcPayload(rawText, contentType);
  if (!rpc) {
    throw new Error('Exa MCP 返回格式异常');
  }

  const rpcErr = rpc.error as { message?: string } | undefined;
  if (rpcErr) {
    throw new Error(rpcErr.message || 'Exa MCP 调用失败');
  }

  const result = rpc.result as
    | {
        isError?: boolean;
        content?: Array<{ type?: string; text?: string }>;
      }
    | undefined;
  const joinedText = Array.isArray(result?.content)
    ? result.content
        .filter((c) => c?.type === 'text' && typeof c.text === 'string')
        .map((c) => c.text!)
        .join('\n')
    : '';

  if (result?.isError) {
    throw new Error(joinedText.trim() || 'Exa MCP 检索失败');
  }

  return parseExaMcpText(joinedText);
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
  const timer = setTimeout(() => controller.abort(), 14000);

  const onExternalAbort = () => controller.abort();
  opts.signal?.addEventListener('abort', onExternalAbort, { once: true });

  try {
    const trimmedKey = opts.apiKey.trim();
    const sources =
      opts.engine === 'exa'
        ? trimmedKey
          ? await searchWithExa(trimmedKey, opts.query, maxResults, controller.signal)
          : await searchWithExaMcp(opts.query, maxResults, controller.signal)
        : await searchWithTavily(trimmedKey, opts.query, maxResults, controller.signal);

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
        message: '联网检索超时 (14s)',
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
  const trimmedKey = apiKey.trim();
  if (engine === 'tavily' && !trimmedKey) {
    return { ok: false, latencyMs: 0, message: '请先填写 API Key' };
  }
  const result = await executeExternalWebSearch({
    engine,
    apiKey: trimmedKey,
    query: 'Chrome Web Store',
    maxResults: 2,
  });
  if (result.ok) {
    const modeLabel = engine === 'exa' && !trimmedKey ? '免 Key ' : '';
    return {
      ok: true,
      latencyMs: result.latencyMs,
      message: `${modeLabel}连接成功 (${result.latencyMs}ms · 返回 ${result.sources.length} 条结果)`,
    };
  }
  return {
    ok: false,
    latencyMs: result.latencyMs,
    message: result.message || '连接失败',
  };
}
