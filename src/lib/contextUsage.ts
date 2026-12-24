import type { ChatMessage, FetchedModelItem, LLMProtocol, PageContext } from '../types';
import { INTELLIGENT_UI_SYSTEM_PROMPT } from './iui';
import { getModelSpecRecommendation } from './modelSpecs';

export interface TokenSpeedStats {
  tokensPerSec: number;
  source: 'api' | 'estimate';
  streaming: boolean;
}

export interface ContextPageBreakdownItem {
  title: string;
  url: string;
  tokens: number;
  isPrimary?: boolean;
}

export interface ContextUsageStats {
  usedTokens: number;
  contextWindow: number;
  windowSource: 'custom' | 'inferred';
  ratio: number; // 0..1 clamped
  percent: number; // 0..100+
  source: 'api' | 'estimate';
  pageTokens: number;
  sourceCount: number;
  pageBreakdown?: ContextPageBreakdownItem[];
  historyTokens: number;
  systemTokens: number;
  draftTokens: number;
  messageCount: number;
  lastTokenSpeed?: TokenSpeedStats;
}

/**
 * Lightweight CJK-aware token estimator for real-time context feedback before API usage arrives.
 * CJK characters average ~0.65-0.75 tokens/char; ASCII/Latin averages ~0.25 tokens/char.
 */
// Memo for long, stable strings (page content, finished messages) so per-keystroke / per-token
// recomputation of context usage doesn't rescan 100k+ characters. V8 caches string hashes, so lookups are cheap.
const LONG_TEXT_THRESHOLD = 2000;
const MAX_TOKEN_CACHE_ENTRIES = 64;
const tokenEstimateCache = new Map<string, number>();

export function estimateTokens(text: string): number {
  if (!text) return 0;
  if (text.length >= LONG_TEXT_THRESHOLD) {
    const cached = tokenEstimateCache.get(text);
    if (cached !== undefined) {
      // True LRU: refresh on hit so stable entries survive the churn of a growing streaming message
      tokenEstimateCache.delete(text);
      tokenEstimateCache.set(text, cached);
      return cached;
    }
    const computed = scanTokens(text);
    if (tokenEstimateCache.size >= MAX_TOKEN_CACHE_ENTRIES) {
      const oldest = tokenEstimateCache.keys().next().value;
      if (oldest !== undefined) tokenEstimateCache.delete(oldest);
    }
    tokenEstimateCache.set(text, computed);
    return computed;
  }
  return scanTokens(text);
}

function scanTokens(text: string): number {
  let cjk = 0;
  let other = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (
      (code >= 0x4e00 && code <= 0x9fff) ||
      (code >= 0x3040 && code <= 0x30ff) ||
      (code >= 0xac00 && code <= 0xd7af) ||
      (code >= 0x3000 && code <= 0x303f) ||
      (code >= 0xff00 && code <= 0xffef)
    ) {
      cjk++;
    } else {
      other++;
    }
  }
  return Math.ceil(cjk * 0.72 + other * 0.27);
}

/**
 * Infer approximate model context window (tokens) from API metadata, offline catalog, or protocol fallback.
 */
export function inferModelContextWindow(
  model: string,
  protocol: LLMProtocol,
  availableModels?: FetchedModelItem[],
): number {
  return getModelSpecRecommendation(model, protocol, { availableModels }).contextWindow;
}

export function formatCompactTokens(tokens: number): string {
  if (tokens >= 1000000) {
    const val = tokens / 1000000;
    return `${val >= 10 ? Math.round(val) : val.toFixed(val % 1 === 0 ? 0 : 1)}M`;
  }
  if (tokens >= 10000) {
    return `${Math.round(tokens / 1000)}k`;
  }
  if (tokens >= 1000) {
    return `${(tokens / 1000).toFixed(1)}k`;
  }
  return String(Math.max(0, Math.round(tokens)));
}

export function formatWindowLabel(tokens: number): string {
  if (tokens >= 1000000) {
    if (tokens <= 1060000) return '1M';
    if (tokens >= 2000000 && tokens <= 2100000) return '2M';
    const m = Math.round((tokens / 1000000) * 10) / 10;
    return `${m % 1 === 0 ? m.toFixed(0) : m}M`;
  }
  if (tokens >= 1000 && tokens % 1000 === 0) {
    return `${tokens / 1000}k`;
  }
  if (tokens >= 1024 && tokens % 1024 === 0) {
    return `${tokens / 1024}k`;
  }
  return `${Math.round(tokens / 1000)}k`;
}

export function computeMessageTokenSpeed(
  msg: ChatMessage,
  now = Date.now(),
): TokenSpeedStats | null {
  if (msg.role !== 'assistant') return null;
  const isStreaming = msg.status === 'streaming';
  if (!isStreaming && msg.status !== 'done' && msg.status !== 'aborted') return null;

  const elapsedMs = isStreaming
    ? Math.max(0, now - msg.createdAt)
    : typeof msg.durationMs === 'number'
      ? msg.durationMs
      : 0;
  const minElapsedMs = isStreaming ? 300 : 100;
  if (elapsedMs < minElapsedMs) return null;

  const apiOut = msg.usage?.outputTokens;
  let tokens = 0;
  let source: 'api' | 'estimate' = 'estimate';
  if (typeof apiOut === 'number' && apiOut > 0) {
    tokens = apiOut;
    source = 'api';
  } else {
    tokens = estimateTokens(msg.content) + (msg.thinking ? estimateTokens(msg.thinking) : 0);
  }
  if (tokens <= 0) return null;

  const tokensPerSec = tokens / (elapsedMs / 1000);
  if (!Number.isFinite(tokensPerSec) || tokensPerSec <= 0) return null;
  return { tokensPerSec, source, streaming: isStreaming };
}

export function formatTokenSpeed(tokensPerSec: number): string {
  if (tokensPerSec >= 100) {
    return `${Math.round(tokensPerSec)} tok/s`;
  }
  return `${tokensPerSec.toFixed(1)} tok/s`;
}

export function computeContextUsage(params: {
  model: string;
  protocol: LLMProtocol;
  customContextWindow?: number;
  availableModels?: FetchedModelItem[];
  globalSystemPrompt: string;
  intelligentUIEnabled: boolean;
  pageContext: PageContext | null;
  extraPages?: PageContext[];
  messages: ChatMessage[];
  draftText: string;
}): ContextUsageStats {
  const {
    model,
    protocol,
    customContextWindow,
    availableModels,
    globalSystemPrompt,
    intelligentUIEnabled,
    pageContext,
    extraPages = [],
    messages,
    draftText,
  } = params;

  const hasCustomWindow =
    typeof customContextWindow === 'number' && customContextWindow >= 4096;
  const contextWindow = hasCustomWindow
    ? customContextWindow
    : inferModelContextWindow(model, protocol, availableModels);
  const windowSource: 'custom' | 'inferred' = hasCustomWindow ? 'custom' : 'inferred';
  const systemTokens =
    estimateTokens(globalSystemPrompt) +
    (intelligentUIEnabled ? estimateTokens(INTELLIGENT_UI_SYSTEM_PROMPT) : 0);

  const pageBreakdown: ContextPageBreakdownItem[] = [];
  let pageTokens = 0;
  if (pageContext && !pageContext.restricted && pageContext.content) {
    const tok = estimateTokens(pageContext.content);
    pageTokens += tok;
    pageBreakdown.push({
      title: pageContext.title || pageContext.url,
      url: pageContext.url,
      tokens: tok,
      isPrimary: true,
    });
  }
  for (const extra of extraPages) {
    if (!extra || extra.restricted || !extra.content) continue;
    const tok = estimateTokens(extra.content);
    pageTokens += tok;
    pageBreakdown.push({
      title: extra.title || extra.url,
      url: extra.url,
      tokens: tok,
      isPrimary: false,
    });
  }
  const sourceCount = pageBreakdown.length;

  const draftTokens = estimateTokens(draftText.trim());

  const validMessages = messages.filter(
    (m) => (m.status === 'done' || m.status === 'streaming' || m.role === 'user') && m.content.trim().length > 0,
  );
  const historyTokens = validMessages.reduce((acc, m) => acc + estimateTokens(m.content) + 6, 0);

  // Check if the latest completed assistant message has authoritative API token usage
  let latestUsageIndex = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    if (msg.role === 'assistant' && msg.usage?.inputTokens && msg.usage.inputTokens > 0) {
      latestUsageIndex = i;
      break;
    }
  }

  let usedTokens: number;
  let source: 'api' | 'estimate';

  if (latestUsageIndex >= 0) {
    const anchor = messages[latestUsageIndex];
    const base = (anchor.usage?.inputTokens || 0) + (anchor.usage?.outputTokens || 0);
    const trailingMessages = messages.slice(latestUsageIndex + 1);
    const trailingTokens = trailingMessages.reduce(
      (acc, m) => acc + estimateTokens(m.content) + 6,
      0,
    );
    usedTokens = base + trailingTokens + draftTokens;
    source = 'api';
  } else {
    usedTokens = systemTokens + pageTokens + historyTokens + draftTokens;
    source = 'estimate';
  }

  const rawRatio = contextWindow > 0 ? usedTokens / contextWindow : 0;
  const ratio = Math.min(1, Math.max(0, rawRatio));
  const percent = rawRatio * 100;

  let lastTokenSpeed: TokenSpeedStats | undefined;
  for (let i = messages.length - 1; i >= 0; i--) {
    const speed = computeMessageTokenSpeed(messages[i]);
    if (speed) {
      lastTokenSpeed = speed;
      break;
    }
  }

  return {
    usedTokens,
    contextWindow,
    windowSource,
    ratio,
    percent,
    source,
    pageTokens,
    sourceCount,
    pageBreakdown: sourceCount > 1 ? pageBreakdown : undefined,
    historyTokens,
    systemTokens,
    draftTokens,
    messageCount: validMessages.length,
    lastTokenSpeed,
  };
}
