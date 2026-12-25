import type { ChatMessage, LLMChatMessage, LLMImageAttachment, StreamEvent } from '../../src/types';
import { estimateTokens } from '../../src/lib/contextUsage';
import { extractFollowUps } from '../../src/lib/prompts';
import { mergeWebSources } from '../../src/lib/webSearchRouting';

/* ---------- Pure reducers for assistant-message stream state ---------- */

function finishSteps(
  m: ChatMessage,
  status: 'done' | 'error',
  durationMs?: number,
): ChatMessage['steps'] {
  return m.steps?.map((s) =>
    s.status === 'running' ? { ...s, status, ...(durationMs !== undefined ? { durationMs } : {}) } : s,
  );
}

function applyWebSources(
  m: ChatMessage,
  event: Extract<StreamEvent, { type: 'web_sources' }>,
  isZh: boolean,
): ChatMessage {
  const mergedSources = mergeWebSources(m.webSources, event.sources);
  const queryText =
    event.queries && event.queries.length > 0 ? event.queries.join(' · ') : m.webSearchQuery;
  const prevSteps = m.steps || [];
  const hasSearchStep = prevSteps.some((s) => s.id === 'step-web-search');
  const isCompleted = mergedSources.length > 0 || Boolean(event.completed);
  const detailText =
    mergedSources.length > 0
      ? isZh
        ? `${mergedSources.length} 篇外部来源${queryText ? ` · ${queryText.slice(0, 40)}` : ''}`
        : `${mergedSources.length} web sources${queryText ? ` · ${queryText.slice(0, 40)}` : ''}`
      : event.completed
        ? isZh
          ? '未检索到相关外部来源'
          : 'No external sources found'
        : queryText
          ? isZh
            ? `正在检索：${queryText.slice(0, 48)}`
            : `Searching: ${queryText.slice(0, 48)}`
          : undefined;
  const nextSteps = hasSearchStep
    ? prevSteps.map((s) =>
        s.id === 'step-web-search'
          ? { ...s, detail: detailText, status: isCompleted ? ('done' as const) : s.status }
          : s,
      )
    : [
        ...prevSteps.slice(0, Math.max(0, prevSteps.length - 1)),
        {
          id: 'step-web-search',
          label: isZh ? '联网检索' : 'Web search',
          detail: detailText,
          status: isCompleted ? ('done' as const) : ('running' as const),
        },
        ...prevSteps.slice(Math.max(0, prevSteps.length - 1)),
      ];
  return { ...m, webSources: mergedSources, webSearchQuery: queryText, steps: nextSteps };
}

function applyDone(
  m: ChatMessage,
  event: Extract<StreamEvent, { type: 'done' }>,
  isZh: boolean,
): ChatMessage {
  const abnormalFinish =
    event.finishReason && event.finishReason !== 'stop' ? event.finishReason : undefined;
  const { cleanText, followUps } = extractFollowUps(m.content);
  const durationMs = Date.now() - m.createdAt;
  // A "successful" stream with no visible text is a failure from the user's point of view
  if (!cleanText.trim()) {
    const emptyMsg =
      abnormalFinish === 'content_filter'
        ? isZh
          ? '模型拒绝回答或内容被安全策略拦截'
          : 'The model refused or the response was blocked by a safety filter'
        : abnormalFinish === 'length'
          ? isZh
            ? '输出在产生正文前即达到最大输出 Token 上限（可能被思考过程耗尽），请调高最大输出或关闭思考'
            : 'Hit Max Output Tokens before any answer text (likely consumed by thinking). Raise the limit or disable thinking.'
          : isZh
            ? '模型返回了空响应，请重试'
            : 'The model returned an empty response. Please retry.';
    return {
      ...m,
      content: cleanText,
      status: 'error',
      error: emptyMsg,
      finishReason: abnormalFinish,
      durationMs,
      steps: finishSteps(m, 'error', durationMs),
    };
  }
  return {
    ...m,
    content: cleanText,
    followUps,
    status: 'done',
    finishReason: abnormalFinish,
    durationMs,
    steps: finishSteps(m, 'done', durationMs),
  };
}

/** Apply one background stream event to the assistant message it belongs to. */
export function applyStreamEvent(m: ChatMessage, event: StreamEvent, isZh: boolean): ChatMessage {
  switch (event.type) {
    case 'thinking':
      return { ...m, thinking: (m.thinking || '') + event.delta };
    case 'text':
      return { ...m, content: m.content + event.delta };
    case 'web_sources':
      return applyWebSources(m, event, isZh);
    case 'usage':
      return {
        ...m,
        usage: {
          inputTokens: event.usage.inputTokens ?? m.usage?.inputTokens,
          outputTokens: event.usage.outputTokens ?? m.usage?.outputTokens,
          cachedInputTokens: event.usage.cachedInputTokens ?? m.usage?.cachedInputTokens,
        },
      };
    case 'notice':
      return (m.notices || []).includes(event.message)
        ? m
        : { ...m, notices: [...(m.notices || []), event.message] };
    case 'done':
      return applyDone(m, event, isZh);
    case 'error': {
      const isAborted = event.code === 'ABORTED';
      const durationMs = Date.now() - m.createdAt;
      return {
        ...m,
        status: isAborted ? 'aborted' : 'error',
        error: isAborted ? undefined : event.message,
        durationMs,
        steps: finishSteps(m, isAborted ? 'done' : 'error', durationMs),
      };
    }
    default:
      return m;
  }
}

export function markStreamFailed(m: ChatMessage, message: string): ChatMessage {
  if (m.status !== 'streaming') return m;
  const durationMs = Date.now() - m.createdAt;
  return { ...m, status: 'error', error: message, durationMs, steps: finishSteps(m, 'error', durationMs) };
}

export function markStreamAborted(m: ChatMessage): ChatMessage {
  if (m.status !== 'streaming') return m;
  return { ...m, status: 'aborted', durationMs: Date.now() - m.createdAt, steps: finishSteps(m, 'done') };
}

/* ---------- Request history assembly ---------- */

/**
 * Drop historical user turns whose assistant reply ended in error/aborted (or had empty text)
 * so alternating-role APIs (Gemini/Anthropic) never receive consecutive user turns.
 */
export function cleanHistoryForRequest(history: ChatMessage[]): ChatMessage[] {
  const clean: ChatMessage[] = [];
  for (let idx = 0; idx < history.length; idx++) {
    const cur = history[idx];
    if (cur.role === 'user') {
      const next = history[idx + 1];
      if (next && next.role === 'assistant') {
        if (next.status === 'done' && next.content.trim().length > 0 && cur.content.trim().length > 0) {
          clean.push(cur, next);
        }
        idx++;
        continue;
      }
      if (cur.content.trim().length > 0) clean.push(cur);
    } else if (cur.status === 'done' && cur.content.trim().length > 0) {
      clean.push(cur);
    }
  }
  return clean;
}

/** The turn holding the page text, if it is still part of the request. */
export function findPageCarrier(
  history: ChatMessage[],
  cleanHistory: ChatMessage[],
  isEmbeddedSession: boolean,
): ChatMessage | undefined {
  const flagged = cleanHistory.findLast((m) => m.embedsPage);
  if (flagged || !isEmbeddedSession || history.some((m) => m.embedsPage)) return flagged;
  // Chats saved before the flag existed carry the page in their first turn
  const first = history.find((m) => m.role === 'user');
  return cleanHistory.find((m) => m === first);
}

/**
 * Context-window guard: once history no longer fits `budgetTokens`, drop the oldest turns (never the
 * pinned ones) instead of letting every later request fail with a 400. Only kicks in when over budget,
 * so normal conversations keep a stable, cacheable prefix. Mutates and returns the dropped turn count.
 */
export function trimHistoryToBudget(
  history: ChatMessage[],
  budgetTokens: number,
  pinnedIds: Array<string | undefined>,
): number {
  const pinned = new Set(pinnedIds.filter(Boolean));
  const msgTokens = (m: ChatMessage) => estimateTokens(m.content) + 6;
  let total = history.reduce((acc, m) => acc + msgTokens(m), 0);
  let dropped = 0;
  while (total > budgetTokens && history.length > 0) {
    const dropIdx = history.findIndex((m) => m.role === 'user' && !pinned.has(m.id));
    if (dropIdx < 0) break;
    // Drop the user turn together with its assistant reply to keep roles alternating
    const dropCount = history[dropIdx + 1]?.role === 'assistant' ? 2 : 1;
    for (const m of history.splice(dropIdx, dropCount)) total -= msgTokens(m);
    dropped++;
  }
  return dropped;
}

/** Map chat messages to the provider-agnostic request format, attaching page images to the anchor turn. */
export function toLLMMessages(
  messages: ChatMessage[],
  imageAnchorId: string | undefined,
  images: LLMImageAttachment[],
): LLMChatMessage[] {
  return messages
    .filter((m) => m.content.trim().length > 0)
    .map((m) =>
      m.role === 'user' && imageAnchorId && m.id === imageAnchorId && images.length > 0
        ? { role: m.role, content: m.content, images }
        : { role: m.role, content: m.content },
    );
}

/** The text behind the existing answers is gone, so their citation numbers lead nowhere. */
export function markCitationsStale(messages: ChatMessage[]): ChatMessage[] {
  return messages.map((m) => (m.role === 'assistant' ? { ...m, citationsStale: true } : m));
}
