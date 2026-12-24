import type {
  LLMWebSearchConfig,
  ProviderProfile,
  StreamEvent,
  WebSearchSource,
} from '../../types';

/** DeepSeek detection shared by OpenAI-compatible and Anthropic-compatible adapters (base URL or model id). */
export function isDeepSeekProfile(profile: ProviderProfile): boolean {
  return /deepseek/i.test(profile.baseUrl) || /deepseek/i.test(profile.model);
}

/** Claude 4.7+ / 5+ / Fable / Mythos reject non-default temperature/top_p/top_k on every request. */
export function isClaudeSamplingRestricted(model: string): boolean {
  const m = model.trim().toLowerCase();
  if (!m.includes('claude')) return false;
  return (
    /(?:sonnet|opus|haiku|fable|mythos)[-_](?:4[.-][7-9]|[5-9])/.test(m) ||
    /claude[-_](?:fable|mythos)/.test(m) ||
    /claude[-_](?:4[.-][7-9]|[5-9])/.test(m)
  );
}

/** Map a provider search-result entry (caller has already checked `url`) into a full WebSearchSource. */
export function toWebSearchSource(
  url: string,
  fields: {
    title?: string | null;
    snippet?: string | null;
    siteName?: string | null;
    publishedDate?: string | null;
  },
): WebSearchSource {
  return {
    title: (fields.title || '').trim() || url,
    url,
    snippet: fields.snippet || undefined,
    siteName: fields.siteName || undefined,
    publishedDate: fields.publishedDate || undefined,
  };
}

/**
 * Text emitter that persists across tool rounds: before the first text of a later round it emits a
 * "\n" / "\n\n" separator so answers from consecutive rounds don't run together.
 */
export function createTextEmitter(onEvent: (event: StreamEvent) => void) {
  let emittedInAnyRound = false;
  let emittedInRound = false;
  let lastTail = '';
  let needsSeparator = false;
  return {
    startRound(round: number) {
      emittedInRound = false;
      needsSeparator = round > 0 && emittedInAnyRound && !lastTail.endsWith('\n\n');
    },
    emit(delta: string) {
      if (!delta) return;
      if (needsSeparator) {
        const sep = lastTail.endsWith('\n') ? '\n' : '\n\n';
        onEvent({ type: 'text', delta: sep });
        lastTail = '\n\n';
        needsSeparator = false;
      }
      emittedInRound = true;
      emittedInAnyRound = true;
      lastTail = (lastTail + delta).slice(-4);
      onEvent({ type: 'text', delta });
    },
    get emittedThisRound() {
      return emittedInRound;
    },
  };
}

const LEAKED_TAG_PREFIXES = [
  '<invoke',
  '<function_calls',
  '<tool_call',
  '<｜dsml｜',
  '<|dsml|',
];

/**
 * Detect when a model (e.g. DeepSeek in non-thinking mode) accidentally emits a raw XML/DSML
 * `web_search` tool call into visible assistant text instead of structured tool calling.
 */
export function parseLeakedWebSearchQuery(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed.startsWith('<')) return null;

  // 1. XML / DSML invoke form:
  //    <invoke name="web_search"><parameter name="query">...</parameter></invoke>
  //    <｜DSML｜invoke name="web_search"><｜DSML｜parameter name="query">...</｜DSML｜parameter></｜DSML｜invoke>
  const invokeMatch = trimmed.match(
    /<(?:[｜|]DSML[｜|])?invoke\b[^>]*\bname\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/(?:[｜|]DSML[｜|])?invoke>/i,
  );
  if (invokeMatch) {
    const toolName = invokeMatch[1].trim().toLowerCase();
    if (toolName.includes('search')) {
      const inner = invokeMatch[2];
      const paramMatch =
        inner.match(
          /<(?:[｜|]DSML[｜|])?parameter\b[^>]*\bname\s*=\s*["'](?:query|q|search_query)["'][^>]*>([\s\S]*?)<\/(?:[｜|]DSML[｜|])?parameter>/i,
        ) ||
        inner.match(
          /<(?:[｜|]DSML[｜|])?parameter\b[^>]*>([\s\S]*?)<\/(?:[｜|]DSML[｜|])?parameter>/i,
        );
      const q = paramMatch?.[1]?.trim();
      if (q) return q;
    }
  }

  // 2. JSON tool_call tag form: <tool_call>{"name":"web_search","arguments":{"query":"..."}}</tool_call>
  const toolCallMatch = trimmed.match(/<tool_call>\s*([\s\S]*?)\s*<\/tool_call>/i);
  if (toolCallMatch) {
    try {
      const obj = JSON.parse(toolCallMatch[1]) as {
        name?: string;
        arguments?: { query?: string; q?: string } | string;
      };
      if (typeof obj?.name === 'string' && obj.name.toLowerCase().includes('search')) {
        const args =
          typeof obj.arguments === 'string'
            ? (JSON.parse(obj.arguments) as { query?: string; q?: string })
            : obj.arguments;
        const q = (args?.query || args?.q || '').trim();
        if (q) return q;
      }
    } catch {
      // ignore malformed JSON
    }
  }

  return null;
}

/**
 * Stream guard that stays zero-latency passthrough for normal text while intercepting
 * raw `<invoke name="web_search">...</invoke>` / DSML / `<tool_call>` leaks anywhere in the stream
 * (at the start or after a short lead-in sentence) so raw markup never reaches the user.
 */
export function createLeakedSearchCallGuard(
  emit: (delta: string) => void,
  enabled: boolean,
) {
  let state: 'passthrough' | 'buffering' | 'captured' = 'passthrough';
  let buffer = '';
  let capturedQuery: string | null = null;

  const isPossibleLeakedPrefix = (lower: string): boolean => {
    if (!lower) return true;
    return LEAKED_TAG_PREFIXES.some(
      (prefix) => prefix.startsWith(lower) || lower.startsWith(prefix),
    );
  };

  const flushBufferAsText = () => {
    if (buffer) {
      emit(buffer);
      buffer = '';
    }
    state = 'passthrough';
  };

  const consumeChunk = (chunk: string) => {
    if (!chunk || state === 'captured') return;
    if (!enabled) {
      emit(chunk);
      return;
    }

    let remaining = chunk;
    while (remaining.length > 0 && state !== 'captured') {
      if (state === 'passthrough') {
        const ltIdx = remaining.indexOf('<');
        if (ltIdx === -1) {
          emit(remaining);
          return;
        }
        if (ltIdx > 0) {
          emit(remaining.slice(0, ltIdx));
        }
        state = 'buffering';
        buffer = '<';
        remaining = remaining.slice(ltIdx + 1);
      }

      if (state === 'buffering') {
        buffer += remaining;
        remaining = '';
        while (!isPossibleLeakedPrefix(buffer.toLowerCase()) || buffer.length > 700) {
          const nextLt = buffer.indexOf('<', 1);
          if (nextLt > 0) {
            emit(buffer.slice(0, nextLt));
            buffer = buffer.slice(nextLt);
          } else {
            flushBufferAsText();
            break;
          }
        }

        if (state === 'buffering') {
          const leaked = parseLeakedWebSearchQuery(buffer);
          if (leaked) {
            capturedQuery = leaked;
            state = 'captured';
            buffer = '';
          }
        }
      }
    }
  };

  return {
    push(delta: string) {
      consumeChunk(delta);
    },
    finalize(): string | null {
      if (state === 'captured') {
        return capturedQuery;
      }
      if (buffer) {
        const leaked = parseLeakedWebSearchQuery(buffer);
        if (leaked) {
          buffer = '';
          state = 'captured';
          capturedQuery = leaked;
          return leaked;
        }
        flushBufferAsText();
      }
      return null;
    },
  };
}

/**
 * Build an executable external web-search config from the current request's webSearch settings
 * (used when recovering a leaked text tool call on a native-search route).
 */
export function buildFallbackSearchConfig(
  webSearch?: LLMWebSearchConfig,
): LLMWebSearchConfig {
  if (webSearch?.toolEngine) {
    return {
      ...webSearch,
      enabled: true,
      native: false,
    };
  }
  const fallbacks = webSearch?.fallbackEngines || [];
  if (fallbacks.length > 0) {
    const [first, ...rest] = fallbacks;
    return {
      enabled: true,
      native: false,
      toolEngine: first.engine,
      toolApiKey: first.apiKey || '',
      fallbackEngines: rest,
      maxResults: webSearch?.maxResults || 5,
    };
  }
  return {
    enabled: true,
    native: false,
    toolEngine: 'exa',
    toolApiKey: '',
    fallbackEngines: [{ engine: 'bing', apiKey: '' }],
    maxResults: webSearch?.maxResults || 5,
  };
}
