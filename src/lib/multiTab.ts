import type { ChatMessage, PageContext, PageParagraph } from '../types';

/** Total source pages allowed in a single Multi-Tab Chat session (primary + up to 4 attached tabs). */
export const MAX_MULTI_TAB_PAGES = 5;
export const MULTI_TAB_KEY_PREFIX = 'multi:';

export function isMultiTabSessionKey(key: string): boolean {
  return key.startsWith(MULTI_TAB_KEY_PREFIX);
}

export function makeMultiTabSessionKey(): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 9);
  return `${MULTI_TAB_KEY_PREFIX}${Date.now()}-${rand}`;
}

export function isReadablePageContext(page: PageContext | null | undefined): page is PageContext {
  if (!page || page.restricted) return false;
  return Boolean(page.content.trim().length > 0 || (page.images && page.images.length > 0));
}

/**
 * Assemble ordered source list [primary?, ...extraPages] used for multi-tab prompting,
 * token estimation, and `[sourceIndex-paragraphIndex]` cross-tab citation lookup.
 */
export function buildSessionSourcePages(
  primary: PageContext | null,
  extraPages: PageContext[] = [],
): PageContext[] {
  const result: PageContext[] = [];
  if (primary && !primary.restricted) {
    result.push(primary);
  }
  for (const extra of extraPages) {
    if (!extra || extra.restricted) continue;
    result.push(extra);
  }
  return result;
}

/** Number of a source in `[source-paragraph]` citations */
export function getSourceNumber(source: PageContext, position: number): number {
  return source.sourceNumber ?? position + 1;
}

/** Give every added tab a fixed number, so removing one does not renumber the others. */
export function numberExtraPages(primary: PageContext | null, extraPages: PageContext[]): PageContext[] {
  const offset = primary && !primary.restricted ? 1 : 0;
  return extraPages.map((page, i) => ({ ...page, sourceNumber: getSourceNumber(page, i + offset) }));
}

/** The next free number. Numbers of removed tabs stay taken while an answer still cites them. */
export function nextSourceNumber(sources: PageContext[], messages: ChatMessage[]): number {
  let highest = 0;
  sources.forEach((source, i) => {
    highest = Math.max(highest, getSourceNumber(source, i));
  });
  for (const message of messages) {
    if (message.role !== 'assistant') continue;
    for (const match of message.content.matchAll(/\[(\d{1,2})-\d+\]/g)) {
      highest = Math.max(highest, Number(match[1]));
    }
  }
  return highest + 1;
}

/**
 * Compute per-page character budgets for multi-tab prompting:
 * - Single page: uses full `totalBudgetChars`.
 * - Multi-page (N >= 2): reserves ~40% for the primary tab (min 15k) and splits the
 *   remaining ~60% evenly across attached tabs (min 6k, max 45k per extra tab).
 */
export function computeMultiTabCharBudgets(
  totalBudgetChars: number,
  pageCount: number,
): number[] {
  const safeTotal = Math.max(20_000, Math.round(totalBudgetChars || 60_000));
  if (pageCount <= 1) return [safeTotal];

  const effectiveTotal = Math.max(36_000, safeTotal);
  const primaryBudget = Math.min(
    Math.max(15_000, Math.round(effectiveTotal * 0.4)),
    Math.min(effectiveTotal, 120_000),
  );
  const remaining = Math.max(6_000 * (pageCount - 1), effectiveTotal - primaryBudget);
  const extraBudget = Math.min(
    45_000,
    Math.max(6_000, Math.floor(remaining / (pageCount - 1))),
  );

  return [primaryBudget, ...Array.from({ length: pageCount - 1 }, () => extraBudget)];
}

/**
 * Recommended `maxChars` passed to background tab extraction when attaching an extra tab.
 */
export function computeExtraTabExtractMaxChars(
  totalBudgetChars: number,
  projectedPageCount: number,
): number {
  const budgets = computeMultiTabCharBudgets(
    totalBudgetChars,
    Math.max(2, Math.min(MAX_MULTI_TAB_PAGES, projectedPageCount)),
  );
  return budgets[1] ?? 20_000;
}

/**
 * Trim a PageContext to fit within `maxChars` while preserving original paragraph indices
 * (head 70% + tail 30%) so `[source-paragraph]` citations continue to match live DOM nodes.
 */
export function fitPageContextToCharBudget(
  page: PageContext,
  maxChars: number,
): { page: PageContext; trimmed: boolean } {
  if (page.charCount <= maxChars && page.content.length <= maxChars) {
    return { page, trimmed: false };
  }

  if (page.paragraphs.length > 0) {
    const headBudget = Math.floor(maxChars * 0.72);
    const tailBudget = maxChars - headBudget;
    const head: PageParagraph[] = [];
    let headChars = 0;
    let headEnd = 0;

    for (let i = 0; i < page.paragraphs.length; i++) {
      const p = page.paragraphs[i];
      if (headChars + p.text.length > headBudget && head.length > 0) break;
      head.push(p);
      headChars += p.text.length + 2;
      headEnd = i + 1;
    }

    const tail: PageParagraph[] = [];
    let tailChars = 0;
    for (let i = page.paragraphs.length - 1; i >= headEnd; i--) {
      const p = page.paragraphs[i];
      if (tailChars + p.text.length > tailBudget && tail.length > 0) break;
      tail.unshift(p);
      tailChars += p.text.length + 2;
    }

    const combined = [...head, ...tail];
    const content = combined.map((p) => p.text).join('\n\n');
    return {
      trimmed: true,
      page: {
        ...page,
        paragraphs: combined,
        content,
        charCount: content.length,
        truncated: true,
      },
    };
  }

  const headLen = Math.floor(maxChars * 0.72);
  const tailLen = Math.max(0, maxChars - headLen - 20);
  const content =
    tailLen > 0
      ? `${page.content.slice(0, headLen)}\n\n……\n\n${page.content.slice(-tailLen)}`
      : page.content.slice(0, maxChars);

  return {
    trimmed: true,
    page: {
      ...page,
      content,
      charCount: content.length,
      truncated: true,
    },
  };
}
