import type {
  LLMWebSearchConfig,
  StreamEvent,
  WebSearchSource,
} from '../types';
import { extractErrorMessage } from './llm/sse';
import { rt } from './locale';
import { getSessionCache, hydrateSessionCache, setSessionCache } from './sessionCache';
import { extractDomain, mergeWebSources } from './webSearchRouting';

export {
  extractDomain,
  getWebSearchRouteLabel,
  isGoogleGeminiOfficialUrl,
  isOfficialOpenAIUrl,
  isOpenRouterUrl,
  mergeWebSources,
  resolveWebSearchRoute,
  sanitizeHttpUrl,
  supportsNativeWebSearch,
  type NativeWebSearchVendor,
  type ResolvedWebSearchRoute,
} from './webSearchRouting';

export interface WebSearchResult {
  ok: boolean;
  engine: 'exa' | 'tavily';
  query: string;
  sources: WebSearchSource[];
  latencyMs: number;
  message?: string;
}

export const WEB_SEARCH_TOOL_NAME = 'web_search';
export const MAX_WEB_SEARCH_TOOL_ROUNDS = 2;

export const WEB_SEARCH_TOOL_DESCRIPTION =
  'Search the public web whenever the user asks a factual question that is not answered by the current webpage context (such as project tech stack/programming language, GitHub repo details, author background, pricing, versions, comparisons, latest updates, or fact-checking). Do NOT reply "not mentioned in the article" when you can look it up with this tool. Skip this tool only for greetings/acknowledgments (e.g. "thanks", "ok"), pure text transformations (translation, rewriting, formatting), or questions already answered by the webpage.';

export const WEB_SEARCH_TOOL_PARAMETERS = {
  type: 'object',
  properties: {
    query: {
      type: 'string',
      description: 'Concise search query keywords (3-12 words).',
    },
  },
  required: ['query'],
  additionalProperties: false,
} as const;

/** Gemini OpenAPI 3.0 subset does not accept `additionalProperties`. */
export const GEMINI_WEB_SEARCH_TOOL_PARAMETERS = {
  type: 'OBJECT',
  properties: {
    query: {
      type: 'STRING',
      description: 'Concise search query keywords (3-12 words).',
    },
  },
  required: ['query'],
} as const;

const TOOL_SEARCH_CACHE_TTL_MS = 5 * 60 * 1000;
const TOOL_SEARCH_CACHE_NS = 'web_search_tool';

export function parseWebSearchToolQuery(rawArgs: unknown): string {
  if (typeof rawArgs === 'string') {
    const trimmed = rawArgs.trim();
    if (!trimmed) return '';
    try {
      const parsed = JSON.parse(trimmed) as { query?: unknown; q?: unknown };
      if (typeof parsed?.query === 'string') return parsed.query.trim();
      if (typeof parsed?.q === 'string') return parsed.q.trim();
    } catch {
      return trimmed.replace(/^["']|["']$/g, '').trim();
    }
    return '';
  }
  if (rawArgs && typeof rawArgs === 'object') {
    const obj = rawArgs as { query?: unknown; q?: unknown };
    if (typeof obj.query === 'string') return obj.query.trim();
    if (typeof obj.q === 'string') return obj.q.trim();
  }
  return '';
}

function formatToolSearchOutput(query: string, sources: WebSearchSource[]): string {
  if (sources.length === 0) {
    return `No web search results found for query: "${query}". Answer based on existing context and note the lack of external results if relevant.`;
  }
  const lines = sources.slice(0, 6).map((src, idx) => {
    const meta = [src.siteName || extractDomain(src.url), src.publishedDate]
      .filter(Boolean)
      .join(' · ');
    const snippet = src.snippet ? `\n   Snippet: ${src.snippet.slice(0, 320)}` : '';
    return `[${idx + 1}] ${src.title}${meta ? ` (${meta})` : ''}\n   URL: ${src.url}${snippet}`;
  });
  return `Web search results for "${query}":\n${lines.join('\n')}`;
}

/**
 * Execute an external `web_search` function call requested by the LLM, emitting live
 * `web_sources` stream events so the UI shows real-time search progress and citations.
 */
export async function executeWebSearchToolCall(params: {
  config: LLMWebSearchConfig;
  rawArgs: unknown;
  onEvent: (event: StreamEvent) => void;
  signal: AbortSignal;
}): Promise<string> {
  const { config, rawArgs, onEvent, signal } = params;
  const engine = config.toolEngine;
  if (!engine) {
    return 'External web search tool is not configured.';
  }

  const query = parseWebSearchToolQuery(rawArgs);
  if (!query) {
    return 'Missing required parameter "query".';
  }

  // Emit search-start event immediately so UI reflects the model's actual query
  onEvent({ type: 'web_sources', sources: [], queries: [query] });

  await hydrateSessionCache();
  const maxResults = config.maxResults || 5;
  const cacheKey = `${engine}::${maxResults}::${query.toLowerCase()}`;
  const cached = getSessionCache<WebSearchResult>(TOOL_SEARCH_CACHE_NS, cacheKey);
  let res: WebSearchResult;

  if (cached) {
    res = cached;
  } else {
    res = await executeExternalWebSearch({
      engine,
      apiKey: config.toolApiKey || '',
      query,
      maxResults,
      signal,
    });
    if (res.ok && res.sources.length > 0) {
      setSessionCache(TOOL_SEARCH_CACHE_NS, cacheKey, res, TOOL_SEARCH_CACHE_TTL_MS);
    }
  }

  if (res.ok) {
    onEvent({ type: 'web_sources', sources: res.sources, queries: [query], completed: true });
    return formatToolSearchOutput(query, res.sources);
  }

  onEvent({ type: 'web_sources', sources: [], queries: [query], completed: true });
  return `Web search failed (${res.message || 'unknown error'}). Continue answering using existing context without fabricating external facts.`;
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
    throw new Error(
      rt(
        'Exa 免 Key 免费额度已达上限 (429)，可填写 Exa API Key 提升额度',
        'Exa keyless rate limit reached (429). Add an Exa API key for higher limits.',
      ),
    );
  }
  if (res.status === 403) {
    throw new Error(
      rt(
        'Exa 免 Key 模式当前网络受限 (403，需 IPv4 直连)，请填写 Exa API Key 或切换其他引擎',
        'Exa keyless mode blocked on this network (403). Add an Exa API key or switch engine.',
      ),
    );
  }
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res));
  }

  const rawText = await res.text();
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const rpc = extractJsonRpcPayload(rawText, contentType);
  if (!rpc) {
    throw new Error(rt('Exa MCP 返回格式异常', 'Unexpected Exa MCP response format'));
  }

  const rpcErr = rpc.error as { message?: string } | undefined;
  if (rpcErr) {
    throw new Error(rpcErr.message || rt('Exa MCP 调用失败', 'Exa MCP call failed'));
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
    throw new Error(joinedText.trim() || rt('Exa MCP 检索失败', 'Exa MCP search failed'));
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
        message: rt('联网检索超时 (14s)', 'Web search timed out (14s)'),
      };
    }
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      engine: opts.engine,
      query: opts.query,
      sources: [],
      latencyMs,
      message: msg || rt('联网检索失败', 'Web search failed'),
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
    return { ok: false, latencyMs: 0, message: rt('请先填写 API Key', 'Please enter an API key first') };
  }
  const result = await executeExternalWebSearch({
    engine,
    apiKey: trimmedKey,
    query: 'Chrome Web Store',
    maxResults: 2,
  });
  if (result.ok) {
    const modeLabel = engine === 'exa' && !trimmedKey ? rt('免 Key ', 'Keyless ') : '';
    return {
      ok: true,
      latencyMs: result.latencyMs,
      message: rt(
        `${modeLabel}连接成功 (${result.latencyMs}ms · 返回 ${result.sources.length} 条结果)`,
        `${modeLabel}Connected (${result.latencyMs}ms · ${result.sources.length} results)`,
      ),
    };
  }
  return {
    ok: false,
    latencyMs: result.latencyMs,
    message: result.message || rt('连接失败', 'Connection failed'),
  };
}
