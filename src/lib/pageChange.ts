import type { PageContext, PageFingerprint, PageParagraph } from '../types';

/** Shorter pieces are mostly counters, dates and labels that change on every visit */
const MIN_MARK_CHARS = 12;
/** In paragraphs up to this length a changed number is a view count or a date */
const COUNTER_LINE_CHARS = 60;
const MAX_MARKS = 600;
/** 4 characters of hash + 1 character of length */
const MARK_WIDTH = 5;
const HASH_SPACE = 36 ** 4;
const CHARS_PER_UNIT = 20;
/** Share of the text that has to differ, or the growth that is enough on its own */
const CHANGED_RATIO = 0.05;
/** Rewording one short sentence is never a change, however short the page */
const CHANGED_MIN_UNITS = 3;
const CHANGED_NEW_UNITS = 400 / CHARS_PER_UNIT;
const SHORT_TEXT_CHARS = 200;

const normalizeText = (text: string) => text.toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '');

function toMark(normalized: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < normalized.length; i++) {
    hash = Math.imul(hash ^ normalized.charCodeAt(i), 0x01000193);
  }
  const units = Math.min(35, Math.ceil(normalized.length / CHARS_PER_UNIT));
  return ((hash >>> 0) % HASH_SPACE).toString(36).padStart(4, '0') + units.toString(36);
}

/** One mark per sentence, so a few edited words do not make a whole paragraph look new */
function toMarks(paragraph: string): string[] {
  const text =
    normalizeText(paragraph).length <= COUNTER_LINE_CHARS
      ? paragraph.replace(/\d[\d.,]*/g, '0')
      : paragraph;
  return text
    .split(/[。！？；!?;\n]+|\.\s+/)
    .map(normalizeText)
    .filter((sentence) => sentence.length >= MIN_MARK_CHARS)
    .map(toMark);
}

export function fingerprintPage(page: PageContext): PageFingerprint | undefined {
  if (page.restricted || page.contentType === 'video') return undefined;
  let marks = page.paragraphs.flatMap((p) => toMarks(p.text));
  if (marks.length > MAX_MARKS) {
    marks = [...marks.slice(0, MAX_MARKS / 2), ...marks.slice(-MAX_MARKS / 2)];
  }
  const replies = page.discussion
    ? page.discussion.totalCommentCount ?? page.discussion.commentCount
    : undefined;
  if (marks.length === 0 && replies === undefined) return undefined;
  return {
    marks: marks.join(''),
    paragraphs: page.paragraphs.length,
    ...(replies !== undefined ? { replies } : {}),
    // Large or cut-off threads are sampled around the reading position, so their text differs on every read
    ...(page.discussion?.coverageMode && page.discussion.coverageMode !== 'full'
      ? { sampled: true }
      : {}),
  };
}

function readMarks(marks: string): Map<string, number> {
  const map = new Map<string, number>();
  for (let i = 0; i + MARK_WIDTH <= marks.length; i += MARK_WIDTH) {
    const mark = marks.slice(i, i + MARK_WIDTH);
    map.set(mark, parseInt(mark[MARK_WIDTH - 1], 36));
  }
  return map;
}

/** Differences below the threshold are small edits, counters and dates. */
function hasTextChanged(before: PageFingerprint, after: PageFingerprint): boolean {
  const oldMarks = readMarks(before.marks);
  const newMarks = readMarks(after.marks);
  let oldUnits = 0;
  let newUnits = 0;
  let removed = 0;
  let added = 0;
  for (const [mark, units] of oldMarks) {
    oldUnits += units;
    if (!newMarks.has(mark)) removed += units;
  }
  for (const [mark, units] of newMarks) {
    newUnits += units;
    if (!oldMarks.has(mark)) added += units;
  }
  if (oldUnits === 0 || newUnits === 0 || added + removed < CHANGED_MIN_UNITS) return false;
  return (
    added - removed >= CHANGED_NEW_UNITS ||
    Math.max(added, removed) / Math.max(oldUnits, newUnits) >= CHANGED_RATIO
  );
}

/** True when the page differs enough for its summary to be out of date. */
function hasPageChanged(before?: PageFingerprint, after?: PageFingerprint): boolean {
  if (!before || !after) return false;
  if (before.replies !== undefined && after.replies !== undefined) {
    const diff = Math.abs(after.replies - before.replies);
    if (diff >= Math.max(3, before.replies * CHANGED_RATIO)) return true;
  }
  if (before.sampled || after.sampled) return false;
  return hasTextChanged(before, after);
}

const hasCaptions = (page: PageContext) =>
  page.video !== undefined &&
  page.video.subtitleSource !== 'description' &&
  page.video.subtitleSource !== 'none';

const hasAllParagraphs = (page: PageContext) =>
  page.paragraphs.length > 0 &&
  page.paragraphs.reduce(
    // `charCount` includes the blank lines between paragraphs and the author labels of a thread
    (total, p) => total + p.text.length + 2 + (p.role ? (p.author?.length ?? 0) + 6 : 0),
    0,
  ) >=
    page.charCount * 0.9;

/** What a saved page looked like. Records from before fingerprints existed are read from their stored text. */
function getSavedFingerprint(page: PageContext): PageFingerprint | undefined {
  if (page.fingerprint) return page.fingerprint;
  // The stored text of a long page is cut, so it cannot be compared with the full page
  return hasAllParagraphs(page) ? fingerprintPage(page) : undefined;
}

/** Version 0.2.3 and older skipped or merged short lines, lists and tables, so only these compare */
const plainParagraphs = (page: PageContext): PageContext => ({
  ...page,
  paragraphs: page.paragraphs.filter((p) => /^(h\d|p|pre|div)$/.test(p.tag) && p.text.length >= 18),
});

export function isPageOutdated(saved: PageContext, fresh: PageContext): boolean {
  if (!saved.fingerprint && !saved.seenFingerprint && hasAllParagraphs(saved)) {
    return hasPageChanged(fingerprintPage(plainParagraphs(saved)), fingerprintPage(plainParagraphs(fresh)));
  }
  return hasPageChanged(saved.seenFingerprint ?? getSavedFingerprint(saved), fresh.fingerprint);
}

/** The page is still loading: almost no text where the saved page had plenty. */
export function isStillLoading(saved: PageContext, fresh: PageContext): boolean {
  return fresh.charCount < SHORT_TEXT_CHARS && saved.charCount >= SHORT_TEXT_CHARS;
}

/** True when paragraph numbers of the saved page still lead to the same paragraphs of the fresh one. */
function keepsParagraphNumbers(saved: PageContext, fresh: PageContext, outdated: boolean): boolean {
  if (saved.paragraphs.length === 0) {
    const count = saved.fingerprint?.paragraphs;
    return !outdated && (count === undefined || count === fresh.paragraphs.length);
  }
  let movedShortLines = 0;
  const freshByIndex = new Map(fresh.paragraphs.map((p) => [p.index, p.text]));
  for (const para of saved.paragraphs) {
    if (freshByIndex.get(para.index)?.startsWith(para.text)) continue;
    // Edited in place is fine for a small change; found under another number means the page shifted
    if (outdated || para.added) return false;
    if (!fresh.paragraphs.some((p) => p.text.startsWith(para.text))) continue;
    // One or two short lines can repeat by chance
    if (normalizeText(para.text).length >= MIN_MARK_CHARS || ++movedShortLines > 2) return false;
  }
  // Only the first paragraphs of a long page are stored; a big change may sit in the rest
  return !outdated || hasAllParagraphs(saved);
}

const isSectionTitle = (tag: string) => /^(h\d|summary)$/.test(tag);

/**
 * Text that appeared since the page was last read, such as a section that loads when it is opened.
 * It goes after the known paragraphs, below its title, so earlier citations keep their numbers.
 * What `lastRead` already had is left out: an edited page is only used once the user updates the summary.
 */
export function addNewText(
  saved: PageContext,
  lastRead: PageContext,
  fresh: PageContext,
  maxChars: number,
): PageContext {
  if (saved.truncated || saved.paragraphs.length === 0) return saved;
  const knownParagraphs = [...saved.paragraphs, ...lastRead.paragraphs];
  const known = new Set(knownParagraphs.map((p) => normalizeText(p.text)));
  // A line that differs only in its numbers is a clock or a counter
  const toShape = (text: string) => normalizeText(text.replace(/\d[\d.,]*/g, '0'));
  const knownShapes = new Set(knownParagraphs.map((p) => toShape(p.text)));

  const added: PageParagraph[] = [];
  let index = Math.max(...saved.paragraphs.map((p) => p.index));
  let chars = saved.charCount;
  let title: PageParagraph | undefined;
  let run: PageParagraph[] = [];
  const closeRun = () => {
    const newChars = run
      .filter((p) => !isSectionTitle(p.tag) && !knownShapes.has(toShape(p.text)))
      .reduce((total, p) => total + normalizeText(p.text).length, 0);
    const items = title && !isSectionTitle(run[0]?.tag ?? '') ? [title, ...run] : run;
    const cost = items.reduce((total, p) => total + p.text.length + 2, 0);
    if (newChars >= MIN_MARK_CHARS && chars + cost <= maxChars) {
      for (const p of items) added.push({ ...p, index: ++index, added: true });
      chars += cost;
    }
    run = [];
  };
  for (const para of fresh.paragraphs) {
    const isTitle = isSectionTitle(para.tag);
    if (known.has(normalizeText(para.text))) {
      if (run.length > 0) closeRun();
    } else {
      if (isTitle && run.length > 0) closeRun();
      run.push(para);
    }
    if (isTitle) title = para;
  }
  if (run.length > 0) closeRun();
  if (added.length === 0) return saved;
  return {
    ...saved,
    paragraphs: [...saved.paragraphs, ...added],
    content: [saved.content, ...added.map((p) => p.text)].join('\n\n'),
    charCount: chars,
  };
}

export interface ReconciledPage {
  page: PageContext;
  /** The page differs enough to offer a new summary */
  outdated: boolean;
  /** Existing citations have lost the text they pointed to */
  citationsStale: boolean;
}

/**
 * Choose the page text for an existing chat. Its answers and citations rely on the saved text, so that
 * text stays in use unless the fresh page still has the same paragraphs under the same numbers.
 */
export function reconcilePage(
  saved: PageContext,
  fresh: PageContext,
  isFreshReliable = true,
): ReconciledPage {
  const hasBody = saved.paragraphs.length > 0;
  const outdated = isPageOutdated(saved, fresh);
  const isUnusable = !isFreshReliable || isStillLoading(saved, fresh);
  // A record without a fingerprint starts from this read, because older versions read pages differently
  const baseline =
    saved.fingerprint ??
    (isUnusable ? undefined : outdated ? getSavedFingerprint(saved) : fresh.fingerprint);
  const keepSaved: PageContext = {
    ...saved,
    tabId: fresh.tabId,
    url: fresh.url,
    favIconUrl: fresh.favIconUrl || saved.favIconUrl,
    fingerprint: baseline,
  };
  if (fresh.restricted || fresh.contentType === 'video' || saved.contentType === 'video') {
    // Captions and text can be missing this time (signed out, blocked); the chat still has the earlier ones
    const isWorse =
      hasBody && !saved.restricted && (fresh.restricted || (hasCaptions(saved) && !hasCaptions(fresh)));
    return { page: isWorse ? keepSaved : fresh, outdated: false, citationsStale: false };
  }
  const useFresh: PageContext = {
    ...fresh,
    fingerprint: baseline ?? fresh.fingerprint,
    seenFingerprint: saved.seenFingerprint,
  };
  if (isUnusable) {
    return { page: hasBody ? keepSaved : useFresh, outdated: false, citationsStale: false };
  }

  if (keepsParagraphNumbers(saved, fresh, outdated)) {
    return { page: useFresh, outdated, citationsStale: false };
  }
  // A cut text would leave follow-up questions without the end of the page, so it only stays for real changes
  if (hasBody && (outdated || hasAllParagraphs(saved))) {
    return { page: keepSaved, outdated, citationsStale: false };
  }
  return { page: useFresh, outdated, citationsStale: true };
}

/** The last read of a tab */
export interface PageRead {
  urlKey: string;
  documentTime?: number;
  documentLoaded?: boolean;
  fingerprint?: PageFingerprint;
}

/**
 * Single-page apps often change the address first and the text later. Returns true while the tab still
 * shows the text of the previous address, or only a loading placeholder.
 */
export function isLeftoverText(
  previous: PageRead | undefined,
  page: PageContext,
  urlKey: string,
): boolean {
  if (
    !previous ||
    page.restricted ||
    page.contentType === 'video' ||
    previous.urlKey === urlKey ||
    previous.documentTime === undefined ||
    previous.documentTime !== page.documentTime
  ) {
    return false;
  }
  if (page.charCount < SHORT_TEXT_CHARS) return !page.images?.length;
  return Boolean(
    previous.fingerprint?.marks &&
      page.fingerprint?.marks &&
      !hasTextChanged(previous.fingerprint, page.fingerprint),
  );
}
