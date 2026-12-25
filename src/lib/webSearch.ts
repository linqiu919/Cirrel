import type {
  ExternalWebSearchEngine,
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
  engine: ExternalWebSearchEngine;
  query: string;
  sources: WebSearchSource[];
  latencyMs: number;
  rateLimited?: boolean;
  timedOut?: boolean;
  message?: string;
}

class WebSearchRateLimitError extends Error {
  readonly rateLimited = true;
  constructor(message: string) {
    super(message);
    this.name = 'WebSearchRateLimitError';
  }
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
const ENGINE_COOLDOWN_NS = 'web_search_cooldown';
const KEYLESS_EXA_COOLDOWN_MS = 90 * 1000;
const KEYED_ENGINE_COOLDOWN_MS = 45 * 1000;

function makeCooldownKey(engine: ExternalWebSearchEngine, apiKey: string): string {
  return engine === 'exa' && !apiKey.trim() ? 'exa_keyless' : engine;
}

function getEngineDisplayName(engine: ExternalWebSearchEngine, apiKey: string): string {
  if (engine === 'exa') {
    return apiKey.trim() ? 'Exa' : rt('Exa 免 Key', 'Exa Keyless');
  }
  if (engine === 'tavily') return 'Tavily';
  return rt('Bing 备用搜索', 'Bing Fallback');
}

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

  // Build ordered candidate chain (primary + optional 'auto' failover backups)
  const rawCandidates: Array<{ engine: ExternalWebSearchEngine; apiKey: string }> = [
    { engine, apiKey: config.toolApiKey || '' },
    ...(config.fallbackEngines || []).map((f) => ({
      engine: f.engine,
      apiKey: f.apiKey || '',
    })),
  ];
  // Deduplicate identical (engine, hasKey) entries while keeping priority order
  const candidates: Array<{ engine: ExternalWebSearchEngine; apiKey: string }> = [];
  const seenKeys = new Set<string>();
  for (const cand of rawCandidates) {
    const ck = makeCooldownKey(cand.engine, cand.apiKey);
    if (seenKeys.has(ck)) continue;
    seenKeys.add(ck);
    candidates.push(cand);
  }

  // If primary is in short cooldown (e.g. Exa keyless just rate-limited) and we have backups,
  // try healthy backups first and keep the cooled-down candidate at the end as last resort.
  const orderedCandidates =
    candidates.length > 1
      ? [
          ...candidates.filter((c) => !getSessionCache<boolean>(ENGINE_COOLDOWN_NS, makeCooldownKey(c.engine, c.apiKey))),
          ...candidates.filter((c) => Boolean(getSessionCache<boolean>(ENGINE_COOLDOWN_NS, makeCooldownKey(c.engine, c.apiKey)))),
        ]
      : candidates;

  let finalRes: WebSearchResult | null = null;
  let finalCandidate: { engine: ExternalWebSearchEngine; apiKey: string } = candidates[0];
  let switchedFromLabel: string | null = null;
  let switchedToLabel: string | null = null;
  const primaryCandidate = candidates[0];
  const primaryCooldownHit = Boolean(
    candidates.length > 1 &&
      getSessionCache<boolean>(
        ENGINE_COOLDOWN_NS,
        makeCooldownKey(primaryCandidate.engine, primaryCandidate.apiKey),
      ),
  );

  for (let i = 0; i < orderedCandidates.length; i++) {
    if (signal.aborted) break;
    const cand = orderedCandidates[i];
    const cacheKey = `${makeCooldownKey(cand.engine, cand.apiKey)}::${maxResults}::${query.toLowerCase()}`;
    const cached = getSessionCache<WebSearchResult>(TOOL_SEARCH_CACHE_NS, cacheKey);
    const res =
      cached ??
      (await executeExternalWebSearch({
        engine: cand.engine,
        apiKey: cand.apiKey,
        query,
        maxResults,
        signal,
      }));

    if (!cached && res.ok && res.sources.length > 0) {
      setSessionCache(TOOL_SEARCH_CACHE_NS, cacheKey, res, TOOL_SEARCH_CACHE_TTL_MS);
    }

    if (res.ok && (res.sources.length > 0 || i === orderedCandidates.length - 1)) {
      finalRes = res;
      finalCandidate = cand;
      const usedPrimary =
        cand.engine === primaryCandidate.engine &&
        Boolean(cand.apiKey.trim()) === Boolean(primaryCandidate.apiKey.trim());
      if (!usedPrimary && (i > 0 || primaryCooldownHit)) {
        switchedFromLabel = getEngineDisplayName(primaryCandidate.engine, primaryCandidate.apiKey);
        switchedToLabel = getEngineDisplayName(cand.engine, cand.apiKey);
      }
      break;
    }

    // Record short cooldown when an engine hits rate-limit, a network block or a timeout so follow-ups switch immediately
    if (!res.ok && (res.rateLimited || res.timedOut || /\b403\b/i.test(res.message || ''))) {
      const cdKey = makeCooldownKey(cand.engine, cand.apiKey);
      const ttl = cdKey === 'exa_keyless' ? KEYLESS_EXA_COOLDOWN_MS : KEYED_ENGINE_COOLDOWN_MS;
      setSessionCache(ENGINE_COOLDOWN_NS, cdKey, true, ttl);
    }
    finalRes = res;
    finalCandidate = cand;
  }

  const res =
    finalRes ??
    ({
      ok: false,
      engine,
      query,
      sources: [],
      latencyMs: 0,
      message: rt('联网检索失败', 'Web search failed'),
    } satisfies WebSearchResult);

  if (res.ok) {
    if (switchedFromLabel && switchedToLabel) {
      onEvent({
        type: 'notice',
        message: rt(
          `${switchedFromLabel} 暂不可用，已自动切换至 ${switchedToLabel} 完成检索`,
          `${switchedFromLabel} unavailable — automatically switched to ${switchedToLabel}`,
        ),
      });
    }
    onEvent({ type: 'web_sources', sources: res.sources, queries: [query], completed: true });
    return formatToolSearchOutput(query, res.sources);
  }

  onEvent({ type: 'web_sources', sources: [], queries: [query], completed: true });
  if (res.rateLimited) {
    const isKeylessExa = finalCandidate.engine === 'exa' && !finalCandidate.apiKey.trim();
    onEvent({
      type: 'notice',
      message: isKeylessExa
        ? rt(
            'Exa 免 Key 公共通道当前触发频率限制（共享 IP 限频），前往「设置 → 功能」填入免费 Exa 或 Tavily Key 可独享高速配额',
            'Exa keyless public channel hit a temporary rate limit. Add a free Exa or Tavily API key in Settings → Features for dedicated quota.',
          )
        : rt(
            '联网搜索触发频率限制 (429)，已基于当前页面内容继续回答',
            'Web search hit a rate limit (429); continuing with current page content.',
          ),
    });
    return 'Web search is temporarily rate-limited right now. Continue answering based on existing context and briefly note that live web lookup was rate-limited without fabricating external facts.';
  }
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
    throw new WebSearchRateLimitError(
      rt(
        'Exa 免 Key 公共通道触发频率限制 (429)，可填写免费 Exa API Key 获得独立配额',
        'Exa keyless public channel rate limit reached (429). Add a free Exa API key for dedicated quota.',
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
        _meta?: Record<string, unknown>;
        content?: Array<{ type?: string; text?: string }>;
      }
    | undefined;
  const joinedText = Array.isArray(result?.content)
    ? result.content
        .filter((c) => c?.type === 'text' && typeof c.text === 'string')
        .map((c) => c.text!)
        .join('\n')
    : '';

  const isRateLimited =
    result?._meta?.['ai.exa/rateLimited'] === true ||
    /rate\s*limit/i.test(joinedText);

  if (result?.isError) {
    if (isRateLimited) {
      throw new WebSearchRateLimitError(
        rt(
          'Exa 免 Key 公共通道触发频率限制（共享 IP 限频），建议填写免费 Exa 或 Tavily Key',
          'Exa keyless public channel hit its rate limit. Add a free Exa or Tavily API key for dedicated quota.',
        ),
      );
    }
    throw new Error(joinedText.trim() || rt('Exa MCP 检索失败', 'Exa MCP search failed'));
  }

  return parseExaMcpText(joinedText);
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const cp = parseInt(hex, 16);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const cp = parseInt(dec, 10);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    })
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function extractXmlTag(block: string, tag: string): string {
  const match = block.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i'));
  return match ? decodeXmlEntities(match[1]).replace(/\s+/g, ' ').trim() : '';
}

/**
 * Cookie-less Bing RSS fallback search used only under 'auto' strategy when Exa keyless MCP
 * hits shared-IP rate limiting or is unreachable. Pure string XML parsing for MV3 SW safety.
 */
async function searchWithBingRss(
  query: string,
  maxResults: number,
  signal?: AbortSignal,
): Promise<WebSearchSource[]> {
  const limit = Math.min(10, Math.max(1, maxResults));
  const url = `https://www.bing.com/search?q=${encodeURIComponent(query)}&format=rss&count=${limit}`;
  const res = await fetch(url, {
    method: 'GET',
    credentials: 'omit',
    headers: {
      Accept: 'application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8',
    },
    signal,
  });

  if (res.status === 429) {
    throw new WebSearchRateLimitError(
      rt('Bing 备用搜索触发限流 (429)', 'Bing fallback search rate-limited (429)'),
    );
  }
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res));
  }

  const xml = await res.text();
  const sources: WebSearchSource[] = [];
  const itemRe = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
  let m: RegExpExecArray | null;
  while ((m = itemRe.exec(xml)) !== null && sources.length < limit) {
    const block = m[1];
    const link = extractXmlTag(block, 'link');
    if (!link || !/^https?:\/\//i.test(link)) continue;
    const title = extractXmlTag(block, 'title');
    const description = extractXmlTag(block, 'description').slice(0, 500);
    const pubDate = extractXmlTag(block, 'pubDate');
    sources.push({
      title: title || extractDomain(link),
      url: link,
      snippet: description || undefined,
      siteName: extractDomain(link),
      publishedDate: pubDate || undefined,
    });
  }
  return sources;
}

export async function executeExternalWebSearch(opts: {
  engine: ExternalWebSearchEngine;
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
        : opts.engine === 'tavily'
          ? await searchWithTavily(trimmedKey, opts.query, maxResults, controller.signal)
          : await searchWithBingRss(opts.query, maxResults, controller.signal);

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
        timedOut: true,
        message: rt('联网检索超时 (14s)', 'Web search timed out (14s)'),
      };
    }
    const msg = err instanceof Error ? err.message : String(err);
    const rateLimited =
      err instanceof WebSearchRateLimitError || /\b429\b|rate\s*limit/i.test(msg);
    return {
      ok: false,
      engine: opts.engine,
      query: opts.query,
      sources: [],
      latencyMs,
      ...(rateLimited ? { rateLimited: true } : {}),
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
