import { Readability } from '@mozilla/readability';
import {
  extractBilibiliVideo,
  fetchBilibiliMp4StreamUrl,
  parseBilibiliUrl,
} from '../src/lib/extractors/bilibili';
import {
  BLOCK_SELECTOR,
  createBlockReader,
  getBlockTag,
  listBlocks,
  pickHeadAndTail,
  readText,
} from '../src/lib/extractors/blocks';
import { extractDiscussionPage } from '../src/lib/extractors/discussion';
import { isVisibleElement, PageFolds } from '../src/lib/extractors/folds';
import { rt } from '../src/lib/locale';
import { getPagePart, type PagePart } from '../src/lib/pagePart';
import { PAGE_THEMES } from '../src/lib/pageTheme';
import { isPicking, startPicker, stepPicker } from '../src/lib/partPicker';
import { initSelectionAsk } from '../src/lib/selectionAsk';
import { FLOATING_EXPANDED_KEY, UI_PREFS_KEY, type UIPrefsMirror } from '../src/lib/storageKeys';
import type { AccentTheme, PageImage, PageParagraph, VideoFrameCaptureResult, VideoMeta } from '../src/types';

const HIGHLIGHT_STYLE_ID = 'zephyr-citation-highlight-style';

/** Light text means a dark page. Computed colors come as rgb(), oklch()/oklab() or lab()/lch(). */
function isOnDarkPage(target: HTMLElement): boolean {
  const color = window.getComputedStyle(target).color;
  const [a = 0, b = 0, c = 0] = (color.match(/[\d.]+/g) || []).map(Number);
  if (color.startsWith('rgb')) return (a * 0.299 + b * 0.587 + c * 0.114) / 255 > 0.55;
  return (color.startsWith('ok') ? a : a / 100) > 0.6;
}

function applyHighlightStyle(color: string) {
  let style = document.getElementById(HIGHLIGHT_STYLE_ID);
  if (!style) {
    style = document.createElement('style');
    style.id = HIGHLIGHT_STYLE_ID;
    document.head.appendChild(style);
  }
  // Two hex digits after the color are its opacity
  style.textContent = `
    @keyframes zephyrPulseHighlight {
      0% {
        background-color: ${color}40;
        box-shadow: 0 0 0 4px ${color}40;
      }
      70% {
        background-color: ${color}24;
        box-shadow: 0 0 0 4px ${color}24;
      }
      100% {
        background-color: transparent;
        box-shadow: 0 0 0 0 transparent;
      }
    }
    .zephyr-citation-flash {
      border-radius: 6px;
      animation: zephyrPulseHighlight 2.2s cubic-bezier(0.16, 1, 0.3, 1) forwards;
    }
  `;
}

/** Read on every jump: content scripts must not subscribe to storage changes. */
function withAccentTheme(run: (accent: AccentTheme) => void) {
  try {
    chrome.storage.local.get(UI_PREFS_KEY, (data) => {
      const accent = chrome.runtime?.lastError
        ? undefined
        : (data?.[UI_PREFS_KEY] as UIPrefsMirror | undefined)?.accentTheme;
      run(accent && accent in PAGE_THEMES ? accent : 'ink');
    });
  } catch {
    run('ink');
  }
}

function normalizeWhitespace(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

const EXCLUDED_SELECTOR =
  'nav, header, footer, aside, [role="navigation"], script, style, noscript, .suggested-topics, .more-topics__container, .topic-list-bottom, .powered-by-discourse';

function isExcludedContainer(el: Element, folds: PageFolds): boolean {
  return folds.isAriaHidden(el) || el.closest(EXCLUDED_SELECTOR) !== null;
}

const NON_CONTENT_IMG_RE =
  /(\/user_avatar\/|\/letter_avatar|\/images\/emoji\/|\/emoji\/|favicon|gravatar\.com\/avatar|\.svg(\?|$)|^data:image\/svg|pixel|spacer|beacon|1x1)/i;

function collectPageImages(
  root: Element,
  folds: PageFolds,
  maxImages = 8,
  isExcluded = (el: Element) => isExcludedContainer(el, folds),
): PageImage[] {
  const imgs = Array.from(root.querySelectorAll('img'));
  const seen = new Set<string>();
  const candidates: Array<PageImage & { area: number }> = [];

  for (const img of imgs) {
    if (isExcluded(img) || !isVisibleElement(img)) continue;
    const cls = (img.className || '').toString().toLowerCase();
    if (/(avatar|emoji|icon|logo|badge|reaction|smil)/.test(cls)) continue;
    if (img.closest('.avatar, .user-avatar, .author-avatar, .emoji')) continue;

    const rawSrc =
      img.closest('a.lightbox')?.getAttribute('href') ||
      img.currentSrc ||
      img.getAttribute('data-actualsrc') ||
      img.getAttribute('data-original') ||
      img.getAttribute('data-src') ||
      img.getAttribute('data-lazy-src') ||
      img.getAttribute('src');
    if (!rawSrc) continue;

    let absUrl: string;
    try {
      const u = new URL(rawSrc.trim(), window.location.href);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') continue;
      if (NON_CONTENT_IMG_RE.test(u.href)) continue;
      absUrl = u.href;
    } catch {
      continue;
    }

    if (seen.has(absUrl)) continue;

    const rect = img.getBoundingClientRect();
    const w = img.naturalWidth || Math.round(rect.width) || Number(img.getAttribute('width') || 0);
    const h = img.naturalHeight || Math.round(rect.height) || Number(img.getAttribute('height') || 0);

    // Filter out small icons, avatars & decorative thumbnails
    if ((w > 0 && w < 140) || (h > 0 && h < 100)) continue;
    if (w === 0 && h === 0 && rect.width < 140) continue;

    seen.add(absUrl);
    candidates.push({
      url: absUrl,
      alt: normalizeWhitespace(img.alt || '') || undefined,
      width: w || undefined,
      height: h || undefined,
      area: (w || 300) * (h || 200),
    });
    if (candidates.length >= maxImages * 2) break;
  }

  return candidates.slice(0, maxImages).map(({ area: _area, ...rest }) => rest);
}

function findPrimaryContainer(bodyLen: number): Element {

  // Prefer high-level main wrappers first; only pick a single <article>/content block
  // when the page does NOT contain multiple peer <article> sections.
  const articleCount = document.querySelectorAll('article').length;
  const markdownCount = document.querySelectorAll('.markdown-body').length;

  const candidates = [
    document.querySelector('main'),
    document.querySelector('[role="main"]'),
    articleCount === 1 ? document.querySelector('article') : null,
    markdownCount === 1 ? document.querySelector('.markdown-body') : null,
    document.querySelector('.article-content, .post-content, .entry-content'),
  ].filter((el): el is Element => Boolean(el));

  let best: Element = document.body;
  let bestLen = 0;

  for (const el of candidates) {
    const len = normalizeWhitespace(el.textContent || '').length;
    if (len > bestLen && len >= 240) {
      best = el;
      bestLen = len;
    }
  }

  // If the narrowed container misses more than half of the page's visible content
  // (e.g. multi-section landing pages or content outside <article>), use document.body.
  if (best !== document.body && bodyLen > 800 && bestLen < bodyLen * 0.45) {
    return document.body;
  }

  return best;
}

function clearParagraphIndices() {
  document.querySelectorAll('[data-zephyr-idx]').forEach((el) => {
    el.removeAttribute('data-zephyr-idx');
  });
}

/** A longer <div> is a wrapper, not a paragraph */
const MAX_DIV_CHARS = 2000;

interface PartReader {
  isExcluded: (el: Element) => boolean;
  /** Text of the element inside the part; `readWhole` reads all of it */
  read: (el: Element, readWhole: (el: Element) => string) => string;
}

function collectBlocks(
  root: Element,
  folds: PageFolds,
  maxChars: number,
  visibleLen: number,
  part?: PartReader,
): {
  blocks: Array<{ el: Element; index: number; text: string; tag: string }>;
  truncated: boolean;
} {
  const readWholeBlock = createBlockReader(root, folds);
  const readBlock = (el: Element) => (part ? part.read(el, readWholeBlock) : readWholeBlock(el));
  const isExcluded = part?.isExcluded ?? ((el: Element) => isExcludedContainer(el, folds));
  const minDivChars = part ? 2 : 24;
  const candidates: Array<{ el: Element; text: string; tag: string }> = [];
  const seenText = new Set<string>();

  for (const el of listBlocks(root, folds)) {
    if (isExcluded(el) || !folds.isReadable(el)) continue;
    const text = readBlock(el);
    if (!text) continue;
    // Loose text of a large open section is read piece by piece below
    if (text.length > MAX_DIV_CHARS && folds.isPanel(el) && isVisibleElement(el)) continue;
    if (seenText.has(text)) continue;
    seenText.add(text);
    candidates.push({ el, text, tag: getBlockTag(el, folds) });
  }

  const picked = pickHeadAndTail(candidates, maxChars);
  const middleOmitted = picked.truncated;
  let truncated = picked.truncated;
  let accChars = picked.chars;
  // `pos` keeps the original numbering when the middle is omitted (gap is marked in the prompt)
  const rawEntries: Array<{ el: Element; text: string; tag: string; pos?: number }> = picked.kept.map(
    ({ item, pos }) => ({ ...item, pos }),
  );
  const capturedEls = new Set<Element>(rawEntries.map((e) => e.el));
  const isInCaptured = (el: Element) => {
    for (let up: Element | null = el; up; up = up.parentElement) {
      if (capturedEls.has(up)) return true;
      if (up.matches(BLOCK_SELECTOR)) return false;
    }
    return false;
  };

  // Supplement div-heavy modern SPA layouts where text lives in leaf <div>/<section> blocks
  // rather than semantic <p>/<li> tags (common on landing pages, dashboards, docs, feeds).
  let addedDivs = false;
  const missesText = part
    ? visibleLen > accChars * 1.15
    : visibleLen > Math.max(accChars * 1.5, accChars + 600);
  if (!truncated && missesText) {
    let lastAdded: Element | null = null;
    for (const el of root.querySelectorAll('div, section')) {
      // Only consider leaf-ish containers without block text that is read on its own
      if (el.querySelector(`${BLOCK_SELECTOR}, table, article, section`)) continue;
      const text = part ? part.read(el, readText) : readText(el);
      if (text.length < minDivChars || text.length > MAX_DIV_CHARS) continue;
      if (lastAdded?.contains(el) || isExcluded(el) || !isVisibleElement(el)) continue;
      if (isInCaptured(el)) continue;
      // Skip wrappers that contain child divs with substantial text (let inner leaf divs match)
      const hasTextChildDiv = Array.from(el.children).some(
        (child) => child.tagName === 'DIV' && normalizeWhitespace(child.textContent || '').length >= 24,
      );
      if (hasTextChildDiv) continue;
      if (seenText.has(text)) continue;
      seenText.add(text);

      if (accChars + text.length > maxChars) {
        truncated = true;
        break;
      }

      lastAdded = el;
      rawEntries.push({
        el,
        text,
        tag: 'div',
      });
      accChars += text.length;
      addedDivs = true;
    }
  }

  // Restore true top-to-bottom DOM order when supplemental leaf <div> blocks were merged
  if (addedDivs && rawEntries.length > 1) {
    rawEntries.sort((a, b) => {
      if (a.el === b.el) return 0;
      const pos = a.el.compareDocumentPosition(b.el);
      if (pos & Node.DOCUMENT_POSITION_FOLLOWING) return -1;
      if (pos & Node.DOCUMENT_POSITION_PRECEDING) return 1;
      return 0;
    });
  }

  const blocks = rawEntries.map((entry, i) => ({
    el: entry.el,
    index: middleOmitted && entry.pos !== undefined ? entry.pos + 1 : i + 1,
    text: entry.text,
    tag: entry.tag,
  }));
  return { blocks, truncated };
}

/** Text of `el` that lies inside `range`, without the blocks nested in it */
function readInside(el: Element, range: Range): string {
  const inside = document.createRange();
  inside.selectNodeContents(el);
  if (range.compareBoundaryPoints(Range.START_TO_START, inside) > 0) {
    inside.setStart(range.startContainer, range.startOffset);
  }
  if (range.compareBoundaryPoints(Range.END_TO_END, inside) < 0) {
    inside.setEnd(range.endContainer, range.endOffset);
  }
  if (inside.collapsed) return '';
  const copy = document.createElement('div');
  copy.appendChild(inside.cloneContents());
  return readText(copy, (child) => child.matches(BLOCK_SELECTOR));
}

/**
 * Read only a part of the page. Paragraph numbers are not written to the page: they belong to the
 * chat about the whole page, and citations of a part are found by their text.
 */
function extractPagePart({ range, text }: PagePart, maxChars: number) {
  const ancestor =
    range.commonAncestorContainer instanceof Element
      ? range.commonAncestorContainer
      : range.commonAncestorContainer.parentElement;
  const root = ancestor?.closest(BLOCK_SELECTOR)?.parentElement ?? ancestor ?? document.body;
  const folds = new PageFolds(document);
  const isWhole = (el: Element) => {
    const outer = document.createRange();
    outer.selectNode(el);
    return (
      range.compareBoundaryPoints(Range.START_TO_START, outer) <= 0 &&
      range.compareBoundaryPoints(Range.END_TO_END, outer) >= 0
    );
  };
  const visibleLen = normalizeWhitespace(text).length;
  // Text picked inside a sidebar is wanted; a sidebar inside the picked block is not
  const isExcluded = (el: Element) => {
    const excluded = el.closest(EXCLUDED_SELECTOR);
    return excluded !== null && !excluded.contains(range.commonAncestorContainer);
  };
  const { blocks, truncated } = collectBlocks(root, folds, maxChars, visibleLen, {
    isExcluded,
    read: (el, readWhole) => {
      if (!range.intersectsNode(el)) return '';
      return isWhole(el) ? readWhole(el) : readInside(el, range);
    },
  });
  let paragraphs: PageParagraph[] = blocks.map(({ index, text: blockText, tag }) => ({
    index,
    text: blockText,
    tag,
  }));
  let isCut = truncated;
  const readLen = paragraphs.reduce((total, p) => total + p.text.length, 0);
  if (!truncated && readLen < visibleLen * 0.7) {
    const lines = text.split(/\n+/).map(normalizeWhitespace).filter((line) => line.length > 1);
    const picked = pickHeadAndTail(lines.map((line) => ({ text: line })), maxChars);
    isCut = picked.truncated;
    paragraphs = picked.kept.map(({ item, pos }) => ({ index: pos + 1, text: item.text, tag: 'p' }));
  }
  const content = paragraphs.map((p) => p.text).join('\n\n');
  const images = collectPageImages(
    root,
    folds,
    8,
    (el) => isExcluded(el) || !range.intersectsNode(el),
  );
  return {
    url: window.location.href,
    title: document.title || rt('未命名页面', 'Untitled Page'),
    siteName: window.location.hostname,
    content,
    paragraphs,
    images: images.length > 0 ? images : undefined,
    excerpt: content.replace(/\s+/g, ' ').slice(0, 24),
    charCount: content.length,
    truncated: isCut,
    extractedAt: Date.now(),
    documentTime: performance.timeOrigin,
    documentLoaded: true,
  };
}

/** Readability's plain text runs neighbouring paragraphs together, so read its blocks when they hold the text */
function splitReadable(readable: NonNullable<ReturnType<Readability['parse']>>): string[] {
  const plain = readable.textContent || '';
  if (readable.content) {
    const { body } = new DOMParser().parseFromString(readable.content, 'text/html');
    const readBlock = createBlockReader(body);
    const blocks = listBlocks(body).map(readBlock).filter(Boolean);
    const blockChars = blocks.reduce((total, text) => total + text.length, 0);
    if (blockChars >= normalizeWhitespace(plain).length * 0.8) return blocks;
  }
  return plain
    .split(/\n{2,}/)
    .map(normalizeWhitespace)
    .filter((text) => text.length >= 12);
}

async function extractPageContent(maxChars: number) {
  // Structured forum / discussion extraction (Discourse API/DOM, V2EX, GitHub, Reddit, HN, Q&A, comment threads)
  try {
    const discussion = await extractDiscussionPage(maxChars);
    if (discussion) {
      return {
        url: window.location.href,
        ...discussion,
        extractedAt: Date.now(),
      };
    }
  } catch {
    // Fall back to standard article extraction if structured discussion extraction fails
  }

  const bodyVisibleLen = normalizeWhitespace(
    document.body?.innerText || document.body?.textContent || '',
  ).length;
  const container = findPrimaryContainer(bodyVisibleLen);
  const folds = new PageFolds(container);
  clearParagraphIndices();
  const domResult = collectBlocks(container, folds, maxChars, bodyVisibleLen);
  // DOM attribute writes come after all layout reads (avoids layout thrashing)
  let paragraphs: PageParagraph[] = domResult.blocks.map(({ el, index, text, tag }) => {
    el.setAttribute('data-zephyr-idx', String(index));
    return { index, text, tag };
  });
  let truncated = domResult.truncated;
  let content = paragraphs.map((p) => p.text).join('\n\n');
  const images = collectPageImages(container, folds);

  // Only pay for full document.cloneNode(true) + Readability when DOM extraction looks sparse or incomplete
  const needsReadabilityCheck =
    content.length < 800 ||
    (!truncated && bodyVisibleLen > Math.max(content.length * 1.4, content.length + 500));

  let readable: ReturnType<Readability['parse']> = null;
  if (needsReadabilityCheck) {
    try {
      const docClone = document.cloneNode(true) as Document;
      const reader = new Readability(docClone);
      readable = reader.parse();
    } catch {
      readable = null;
    }
  }

  // Fallback to Readability text when DOM extraction is sparse or clearly missed a large portion of the article
  const readableText = readable ? splitReadable(readable) : [];
  const readableJoined = readableText.join('\n\n');

  if (
    (content.length < 260 && readableJoined.length > content.length) ||
    (!truncated && readableJoined.length > Math.max(content.length * 1.45, content.length + 500))
  ) {
    clearParagraphIndices();
    const pickedReadable = pickHeadAndTail(
      readableText.map((text) => ({ text })),
      maxChars,
    );
    truncated = pickedReadable.truncated;
    paragraphs = pickedReadable.kept.map(({ item, pos }) => ({
      index: pos + 1,
      text: item.text,
      tag: 'p',
    }));
    content = paragraphs.map((p) => p.text).join('\n\n');
  }

  // Last resort: raw body innerText
  if (!content) {
    clearParagraphIndices();
    const raw = normalizeWhitespace(document.body?.innerText || '');
    truncated = raw.length > maxChars;
    content = raw.slice(0, maxChars);
    if (content) {
      paragraphs = [{ index: 1, text: content, tag: 'p' }];
    }
  }

  return {
    url: window.location.href,
    title: readable?.title || document.title || rt('未命名页面', 'Untitled Page'),
    siteName: readable?.siteName || window.location.hostname,
    byline: readable?.byline || undefined,
    excerpt: readable?.excerpt || undefined,
    content,
    paragraphs,
    images: images.length > 0 ? images : undefined,
    charCount: content.length,
    truncated,
    extractedAt: Date.now(),
  };
}

interface HighlightTargetOptions {
  index: number;
  snippet?: string;
  /** The numbers come from an older version of the page: accept a numbered block only if its text matches */
  matchText?: boolean;
  postNumber?: number;
  postId?: number;
  expectedTopicId?: string;
}

let activeHighlightWaitSeq = 0;

function matchesExpectedDiscourseTopic(expectedTopicId?: string): boolean {
  if (!expectedTopicId) return true;
  const match = window.location.pathname.match(/\/t\/(?:[^/]+\/)?(\d+)(?:\/\d+)?\/?$/);
  return Boolean(match && match[1] === expectedTopicId);
}

function findDiscoursePostCooked(postNumber?: number, postId?: number): HTMLElement | null {
  const selectors: string[] = [];
  if (typeof postId === 'number' && Number.isSafeInteger(postId) && postId > 0) {
    selectors.push(`article[data-post-id="${postId}"] .cooked`);
  }
  if (typeof postNumber === 'number' && Number.isSafeInteger(postNumber) && postNumber > 0) {
    selectors.push(`#post_${postNumber} .cooked`);
    selectors.push(`[data-post-number="${postNumber}"] .cooked`);
  }
  for (const sel of selectors) {
    const el = document.querySelector(sel) as HTMLElement | null;
    if (el && el.isConnected && isVisibleElement(el)) {
      return el;
    }
  }
  return null;
}

/** Spaces and the `|` between table cells are added when a block is read, so matching ignores them */
const stripSeparators = (text: string) => text.replace(/[\s|]+/g, '');

const toSnippetKey = (snippet: string) => stripSeparators(snippet.replace(/…+\s*$/, '')).slice(0, 36);

const toMatchText = (el: Element) =>
  stripSeparators(
    el.querySelector('script, style, noscript') ? readText(el) : el.textContent || '',
  );

function findBestSnippetMatch(
  root: ParentNode,
  snippet: string,
  allowDivFallback: boolean,
  folds: PageFolds,
): HTMLElement | null {
  const key = toSnippetKey(snippet);
  if (key.length < 2) return null;

  let best: HTMLElement | null = null;
  let bestLen = Infinity;

  const scan = (selector: string) => {
    const nodes = root.querySelectorAll(selector);
    for (const el of nodes) {
      if (el.closest('aside.quote, .quote')) continue;
      const text = toMatchText(el);
      if (text.length < key.length || text.length >= bestLen || !folds.isReadable(el)) continue;
      // A few characters occur in many places, so they have to be the whole block
      if (key.length < 6 ? text === key : text.includes(key)) {
        best = el as HTMLElement;
        bestLen = text.length;
      }
    }
  };

  scan(`${BLOCK_SELECTOR}, .cooked`);
  if (best) return best;

  if (allowDivFallback) {
    scan('div');
  }
  return best;
}

function startsWithSnippet(el: HTMLElement, snippet?: string): boolean {
  const key = toSnippetKey(snippet || '');
  return key.length > 0 && toMatchText(el).includes(key);
}

function findHighlightTarget(opts: HighlightTargetOptions): HTMLElement | null {
  const hasDiscourseAnchor =
    (typeof opts.postNumber === 'number' && opts.postNumber > 0) ||
    (typeof opts.postId === 'number' && opts.postId > 0);

  if (hasDiscourseAnchor && !matchesExpectedDiscourseTopic(opts.expectedTopicId)) {
    return null;
  }

  const folds = new PageFolds(document);

  // 1. Direct tagged DOM node (O(1) fast path)
  if (Number.isSafeInteger(opts.index) && opts.index > 0) {
    const tagged = document.querySelector(`[data-zephyr-idx="${opts.index}"]`) as HTMLElement | null;
    if (
      tagged &&
      tagged.isConnected &&
      folds.isReadable(tagged) &&
      (!opts.matchText || startsWithSnippet(tagged, opts.snippet))
    ) {
      return tagged;
    }
  }

  // 2. Discourse post anchor (survives Ember virtual scrolling / cloaking / session restore)
  if (hasDiscourseAnchor) {
    const cooked = findDiscoursePostCooked(opts.postNumber, opts.postId);
    if (!cooked) {
      // Do NOT fall back to page-wide snippet search while the target post is unmounted,
      // otherwise we could falsely match a quote inside another post.
      return null;
    }
    if (opts.postNumber === 1 && opts.snippet) {
      const innerBlock = findBestSnippetMatch(cooked, opts.snippet, false, folds);
      if (innerBlock) return innerBlock;
    }
    return cooked;
  }

  // 3. Normalized snippet fallback for non-Discourse pages or legacy sessions
  if (opts.snippet) {
    return findBestSnippetMatch(document, opts.snippet, true, folds);
  }

  return null;
}

/** Time for a section to slide open */
const FOLD_OPEN_MS = 320;

function scrollAndFlashTarget(target: HTMLElement) {
  if (!new PageFolds(document).reveal(target)) {
    scrollToAndFlash(target);
    return;
  }
  const seq = activeHighlightWaitSeq;
  window.setTimeout(() => {
    if (seq === activeHighlightWaitSeq) scrollToAndFlash(target);
  }, FOLD_OPEN_MS);
}

function scrollToAndFlash(target: HTMLElement) {
  const rect = target.getBoundingClientRect();
  if (rect.height > window.innerHeight * 0.72) {
    // Tall post/block: align top neatly below sticky site headers (e.g. Discourse .d-header)
    const top = Math.max(0, window.scrollY + rect.top - 96);
    window.scrollTo({ top, behavior: 'smooth' });
  } else {
    target.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  withAccentTheme((accent) => {
    target.classList.remove('zephyr-citation-flash');
    applyHighlightStyle(PAGE_THEMES[accent][isOnDarkPage(target) ? 1 : 0].accent);
    // Force reflow to restart animation on repeated click
    void target.offsetWidth;
    target.classList.add('zephyr-citation-flash');
    window.setTimeout(() => {
      target.classList.remove('zephyr-citation-flash');
    }, 2300);
  });
}

function scrollAndHighlightParagraph(opts: HighlightTargetOptions): boolean {
  activeHighlightWaitSeq++;
  const target = findHighlightTarget(opts);
  if (!target) return false;
  scrollAndFlashTarget(target);
  return true;
}

function tryDiscourseContentFallbackJump(postNumber: number, expectedTopicId?: string): boolean {
  if (!matchesExpectedDiscourseTopic(expectedTopicId)) return false;

  // 1. If Discourse already rendered a cloaked placeholder for this post, scrolling it into view triggers uncloaking
  const placeholder = document.querySelector(`[data-post-number="${postNumber}"]`) as HTMLElement | null;
  if (placeholder) {
    placeholder.scrollIntoView({ behavior: 'auto', block: 'center' });
    return true;
  }

  // 2. Dispatch a guarded internal link click inside #main-outlet so Discourse's delegated SPA handler routes to it
  const match = window.location.pathname.match(/^(.*\/t\/(?:[^/]+\/)?(\d+))(?:\/\d+)?\/?$/);
  if (!match) return false;
  if (expectedTopicId && match[2] !== expectedTopicId) return false;
  const outlet = document.querySelector('#main-outlet');
  if (!outlet) return false;

  const link = document.createElement('a');
  link.href = `${match[1]}/${postNumber}`;
  link.style.display = 'none';
  let prevented = false;
  const guard = (e: MouseEvent) => {
    prevented = e.defaultPrevented;
    if (!e.defaultPrevented) {
      e.preventDefault();
    }
  };
  window.addEventListener('click', guard, false);
  outlet.appendChild(link);
  try {
    link.click();
  } finally {
    window.removeEventListener('click', guard, false);
    link.remove();
  }
  return prevented;
}

async function waitAndScrollAndHighlightParagraph(
  opts: HighlightTargetOptions & { waitForDomMs: number; discourseFallbackJump?: boolean },
): Promise<{ ok: boolean; superseded?: boolean }> {
  const seq = ++activeHighlightWaitSeq;
  if (
    (opts.postNumber || opts.postId) &&
    !matchesExpectedDiscourseTopic(opts.expectedTopicId)
  ) {
    return { ok: false };
  }

  if (opts.discourseFallbackJump && typeof opts.postNumber === 'number' && opts.postNumber > 0) {
    tryDiscourseContentFallbackJump(opts.postNumber, opts.expectedTopicId);
  } else if (typeof opts.postNumber === 'number' && opts.postNumber > 0 && !findHighlightTarget(opts)) {
    // If a cloaked placeholder is already present, nudge it into view to speed up uncloaking
    const placeholder = document.querySelector(`[data-post-number="${opts.postNumber}"]`) as HTMLElement | null;
    if (placeholder && !placeholder.querySelector('.cooked')) {
      placeholder.scrollIntoView({ behavior: 'auto', block: 'center' });
    }
  }

  const finishWithTarget = async (
    initialTarget: HTMLElement,
  ): Promise<{ ok: boolean; superseded?: boolean }> => {
    // Allow Discourse's post-route positioning & Glimmer microtask render to settle before final scroll/flash
    await new Promise<void>((resolve) => window.setTimeout(resolve, 140));
    if (seq !== activeHighlightWaitSeq) return { ok: false, superseded: true };
    const freshTarget = findHighlightTarget(opts) || (initialTarget.isConnected ? initialTarget : null);
    if (!freshTarget) return { ok: false };
    scrollAndFlashTarget(freshTarget);
    return { ok: true };
  };

  const immediate = findHighlightTarget(opts);
  if (immediate) {
    return finishWithTarget(immediate);
  }

  const matched = await new Promise<HTMLElement | null>((resolve) => {
    let settled = false;
    const cleanup = (el: HTMLElement | null) => {
      if (settled) return;
      settled = true;
      observer.disconnect();
      window.clearInterval(pollTimer);
      window.clearTimeout(timeoutTimer);
      resolve(el);
    };

    const check = () => {
      if (seq !== activeHighlightWaitSeq) {
        cleanup(null);
        return;
      }
      const el = findHighlightTarget(opts);
      if (el) {
        cleanup(el);
      }
    };

    const observeRoot =
      document.querySelector('.post-stream') || document.body || document.documentElement;
    const observer = new MutationObserver(check);
    if (observeRoot) {
      observer.observe(observeRoot, { childList: true, subtree: true });
    }
    const pollTimer = window.setInterval(check, 180);
    const timeoutTimer = window.setTimeout(() => cleanup(findHighlightTarget(opts)), Math.max(400, opts.waitForDomMs));
  });

  if (seq !== activeHighlightWaitSeq) return { ok: false, superseded: true };
  if (!matched) return { ok: false };
  return finishWithTarget(matched);
}

function findPrimaryVideoElement(): HTMLVideoElement | null {
  const prioritySelectors = [
    'video.html5-main-video',
    '.bpx-player-video-wrap video',
    '#bilibili-player video',
    'video',
  ];
  for (const selector of prioritySelectors) {
    const list = Array.from(document.querySelectorAll<HTMLVideoElement>(selector));
    if (list.length === 0) continue;
    const active = list.find((v) => v.readyState > 0 && v.getBoundingClientRect().width > 120);
    if (active) return active;
    const visible = list.find((v) => v.getBoundingClientRect().width > 120);
    if (visible) return visible;
    return list[0];
  }
  return null;
}

function seekVideoTo(seconds: number): boolean {
  const video = findPrimaryVideoElement();
  if (!video || !Number.isFinite(seconds)) return false;

  const targetSec = Math.max(0, seconds);
  try {
    video.currentTime = targetSec;
    if (video.paused) {
      video.play().catch(() => {
        // Autoplay may be restricted until user interacts with the page
      });
    }
    const rect = video.getBoundingClientRect();
    const inView = rect.top >= -40 && rect.bottom <= window.innerHeight + 40;
    if (!inView) {
      video.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    return true;
  } catch {
    return false;
  }
}

let darkProbeCanvas: HTMLCanvasElement | null = null;
let darkProbeCtx: CanvasRenderingContext2D | null = null;

function isDarkCanvasFrame(source: HTMLCanvasElement): boolean {
  if (!darkProbeCanvas) {
    darkProbeCanvas = document.createElement('canvas');
    darkProbeCanvas.width = 16;
    darkProbeCanvas.height = 9;
    darkProbeCtx = darkProbeCanvas.getContext('2d', { willReadFrequently: true });
  }
  if (!darkProbeCtx) return false;
  darkProbeCtx.drawImage(source, 0, 0, 16, 9);
  // Single GPU->CPU readback across 144 downsampled pixels instead of 9 separate readbacks
  const pixels = darkProbeCtx.getImageData(0, 0, 16, 9).data;
  let lumaSum = 0;
  const count = 16 * 9;
  for (let i = 0; i < pixels.length; i += 4) {
    lumaSum += Math.max(pixels[i], pixels[i + 1], pixels[i + 2]);
  }
  return lumaSum / count < 12;
}

function captureVideoCanvasFrame(video: HTMLVideoElement): {
  dataUrl: string;
  width: number;
  height: number;
  isDark: boolean;
} | null {
  if (video.readyState < 2 || !video.videoWidth || !video.videoHeight) return null;
  const maxWidth = 720;
  const scale = Math.min(1, maxWidth / video.videoWidth);
  const width = Math.max(1, Math.round(video.videoWidth * scale));
  const height = Math.max(1, Math.round(video.videoHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  try {
    ctx.drawImage(video, 0, 0, width, height);
    const isDark = isDarkCanvasFrame(canvas);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
    if (!dataUrl || !dataUrl.startsWith('data:image/')) return null;
    return { dataUrl, width, height, isDark };
  } catch {
    // Tainted canvas (DRM/EME or cross-origin media): silently skip HD capture
    return null;
  }
}

async function waitForVideoSeekReady(video: HTMLVideoElement, timeoutMs = 2200): Promise<void> {
  if (!video.seeking && video.readyState >= 2) {
    await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));
    return;
  }
  await new Promise<void>((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      video.removeEventListener('seeked', onReady);
      video.removeEventListener('loadeddata', onReady);
      window.requestAnimationFrame(() => resolve());
    };
    const onReady = () => {
      if (video.readyState >= 2) finish();
    };
    const timer = window.setTimeout(finish, timeoutMs);
    video.addEventListener('seeked', onReady, { once: true });
    video.addEventListener('loadeddata', onReady, { once: true });
  });
}

async function seekVideoAndCaptureFrame(seconds: number): Promise<{
  ok: boolean;
  frame?: {
    ok: true;
    dataUrl: string;
    width: number;
    height: number;
    quality: 'hd';
    actualTimeSec: number;
  };
}> {
  const ok = seekVideoTo(seconds);
  if (!ok) return { ok: false };

  const video = findPrimaryVideoElement();
  if (!video) return { ok: true };

  await waitForVideoSeekReady(video, 2200);
  let snap = captureVideoCanvasFrame(video);
  if (snap?.isDark) {
    // Give the decoder a brief moment to paint the first non-black frame after seek
    await new Promise<void>((resolve) => window.setTimeout(resolve, 260));
    const retry = captureVideoCanvasFrame(video);
    if (retry && !retry.isDark) snap = retry;
  }
  if (!snap || snap.isDark) {
    return { ok: true };
  }
  return {
    ok: true,
    frame: {
      ok: true,
      dataUrl: snap.dataUrl,
      width: snap.width,
      height: snap.height,
      quality: 'hd',
      actualTimeSec: Math.round(video.currentTime),
    },
  };
}

// ---------- Silent HD Keyframe Capture Queue (Offscreen Stream + Paused-Player Fallback) ----------

interface OffscreenVideoPool {
  url: string;
  video: HTMLVideoElement;
  idleTimer: number | null;
}

const MAX_FAILED_STREAM_URLS = 30;
let offscreenPool: OffscreenVideoPool | null = null;
const failedStreamUrls = new Set<string>();
let hdCaptureChain: Promise<unknown> = Promise.resolve();
let savedMainPlayerState: {
  video: HTMLVideoElement;
  time: number;
  muted: boolean;
  onUserPlay: () => void;
} | null = null;
let restoreMainPlayerTimer: number | null = null;

function markFailedStreamUrl(url: string) {
  failedStreamUrls.add(url);
  while (failedStreamUrls.size > MAX_FAILED_STREAM_URLS) {
    const oldest = failedStreamUrls.values().next().value;
    if (oldest === undefined) break;
    failedStreamUrls.delete(oldest);
  }
}

function isCurrentPageMatchingVideo(videoMeta?: VideoMeta): boolean {
  if (!videoMeta) return true;
  const href = window.location.href;
  if (videoMeta.platform === 'bilibili') {
    const ref = parseBilibiliUrl(href);
    if (!ref) return false;
    const currentId = ref.bvid || (ref.aid ? `av${ref.aid}` : '');
    return currentId.toLowerCase() === videoMeta.videoId.toLowerCase();
  }
  if (videoMeta.platform === 'youtube') {
    return href.includes(videoMeta.videoId);
  }
  return true;
}

function restoreSavedMainPlayerNow() {
  if (restoreMainPlayerTimer !== null) {
    window.clearTimeout(restoreMainPlayerTimer);
    restoreMainPlayerTimer = null;
  }
  const saved = savedMainPlayerState;
  if (!saved) return;
  savedMainPlayerState = null;
  saved.video.removeEventListener('play', saved.onUserPlay);
  try {
    if (saved.video.paused) {
      saved.video.currentTime = saved.time;
    }
    saved.video.muted = saved.muted;
  } catch {
    // ignore
  }
}

function scheduleMainPlayerRestore() {
  if (restoreMainPlayerTimer !== null) {
    window.clearTimeout(restoreMainPlayerTimer);
  }
  // Short coalesce window so 2-4 queued paused-player captures seek sequentially and restore ONCE
  restoreMainPlayerTimer = window.setTimeout(() => {
    restoreSavedMainPlayerNow();
  }, 160);
}

function disposeOffscreenPool() {
  if (!offscreenPool) return;
  if (offscreenPool.idleTimer !== null) {
    window.clearTimeout(offscreenPool.idleTimer);
  }
  try {
    offscreenPool.video.pause();
    offscreenPool.video.removeAttribute('src');
    offscreenPool.video.load();
  } catch {
    // ignore
  }
  offscreenPool = null;
}

function scheduleOffscreenPoolCleanup() {
  if (!offscreenPool) return;
  if (offscreenPool.idleTimer !== null) {
    window.clearTimeout(offscreenPool.idleTimer);
  }
  offscreenPool.idleTimer = window.setTimeout(() => {
    disposeOffscreenPool();
  }, 6000);
}

async function getReadyOffscreenVideo(streamUrl: string): Promise<HTMLVideoElement | null> {
  if (failedStreamUrls.has(streamUrl)) return null;

  if (offscreenPool && offscreenPool.url === streamUrl) {
    scheduleOffscreenPoolCleanup();
    return offscreenPool.video;
  }

  disposeOffscreenPool();
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'metadata';
  video.crossOrigin = 'anonymous';
  video.src = streamUrl;

  const loaded = await new Promise<boolean>((resolve) => {
    let done = false;
    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      video.removeEventListener('loadedmetadata', onMeta);
      video.removeEventListener('error', onErr);
      resolve(ok);
    };
    const onMeta = () => finish(true);
    const onErr = () => finish(false);
    const timer = window.setTimeout(() => finish(false), 5000);
    video.addEventListener('loadedmetadata', onMeta, { once: true });
    video.addEventListener('error', onErr, { once: true });
    video.load();
  });

  if (!loaded || !video.videoWidth || !video.videoHeight) {
    markFailedStreamUrl(streamUrl);
    try {
      video.removeAttribute('src');
      video.load();
    } catch {
      // ignore
    }
    return null;
  }

  offscreenPool = { url: streamUrl, video, idleTimer: null };
  scheduleOffscreenPoolCleanup();
  return video;
}

async function captureFromVideoAtTime(
  video: HTMLVideoElement,
  targetSec: number,
  seekTimeoutMs = 3200,
): Promise<VideoFrameCaptureResult> {
  const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : undefined;
  const preferred =
    duration && duration > 4
      ? Math.min(duration - 0.8, Math.max(0, targetSec + 1.5))
      : Math.max(0, targetSec);

  const seekAndSnap = async (sec: number) => {
    video.currentTime = sec;
    await waitForVideoSeekReady(video, seekTimeoutMs);
    return captureVideoCanvasFrame(video);
  };

  let snap = await seekAndSnap(preferred);
  if (snap?.isDark && (!duration || preferred + 0.8 < duration - 0.5)) {
    const retry = await seekAndSnap(preferred + 0.8);
    if (retry && !retry.isDark) snap = retry;
  }
  if (!snap || snap.isDark) {
    return { ok: false };
  }
  return {
    ok: true,
    dataUrl: snap.dataUrl,
    width: snap.width,
    height: snap.height,
    quality: 'hd',
    actualTimeSec: Math.round(video.currentTime),
  };
}

async function resolveOffscreenStreamUrl(videoMeta?: VideoMeta): Promise<string | null> {
  if (!videoMeta) return null;
  if (videoMeta.platform === 'bilibili') {
    return fetchBilibiliMp4StreamUrl(videoMeta.videoId, videoMeta.cid);
  }
  if (videoMeta.platform === 'youtube' && videoMeta.hdStreamUrl) {
    return videoMeta.hdStreamUrl;
  }
  return null;
}

function enqueueSilentHdCapture(
  seconds: number,
  videoMeta?: VideoMeta,
): Promise<VideoFrameCaptureResult> {
  const run = async (): Promise<VideoFrameCaptureResult> => {
    if (!Number.isFinite(seconds) || seconds < 0) return { ok: false };
    // Guard against SPA navigation to another video while older capture tasks are still queued
    if (!isCurrentPageMatchingVideo(videoMeta)) {
      restoreSavedMainPlayerNow();
      return { ok: false };
    }

    // 1. Primary: completely non-intrusive offscreen <video> stream (works even while playing)
    const streamUrl = await resolveOffscreenStreamUrl(videoMeta);
    if (streamUrl && !failedStreamUrls.has(streamUrl)) {
      const offVideo = await getReadyOffscreenVideo(streamUrl);
      if (offVideo) {
        try {
          const res = await captureFromVideoAtTime(offVideo, seconds, 3500);
          scheduleOffscreenPoolCleanup();
          if (res.ok) return res;
        } catch {
          markFailedStreamUrl(streamUrl);
          disposeOffscreenPool();
        }
      }
    }

    if (!isCurrentPageMatchingVideo(videoMeta)) {
      restoreSavedMainPlayerNow();
      return { ok: false };
    }

    // 2. Fallback: if the main player is currently paused, silently seek & restore once per batch
    const mainVideo = findPrimaryVideoElement();
    if (!mainVideo || !mainVideo.paused || mainVideo.readyState < 1) {
      return { ok: false };
    }

    if (restoreMainPlayerTimer !== null) {
      window.clearTimeout(restoreMainPlayerTimer);
      restoreMainPlayerTimer = null;
    }

    if (!savedMainPlayerState || savedMainPlayerState.video !== mainVideo) {
      restoreSavedMainPlayerNow();
      const origMuted = mainVideo.muted;
      const origTime = mainVideo.currentTime;
      const onUserPlay = () => {
        // User manually hit play mid-batch: immediately unmute and drop restore lock
        if (savedMainPlayerState?.video === mainVideo) {
          savedMainPlayerState = null;
          if (restoreMainPlayerTimer !== null) {
            window.clearTimeout(restoreMainPlayerTimer);
            restoreMainPlayerTimer = null;
          }
          try {
            mainVideo.muted = origMuted;
          } catch {
            // ignore
          }
        }
      };
      savedMainPlayerState = {
        video: mainVideo,
        time: origTime,
        muted: origMuted,
        onUserPlay,
      };
      mainVideo.addEventListener('play', onUserPlay, { once: true });
      mainVideo.muted = true;
    }

    try {
      return await captureFromVideoAtTime(mainVideo, seconds, 2400);
    } catch {
      return { ok: false };
    } finally {
      scheduleMainPlayerRestore();
    }
  };

  const task = hdCaptureChain.then(run, run);
  hdCaptureChain = task.catch(() => {});
  return task;
}

const FLOATING_HOST_ID = 'zephyr-floating-modal-host';
const FLOATING_EXPANDED_STORAGE_KEY = FLOATING_EXPANDED_KEY;
let persistedFloatingExpanded = false;
let persistedThemeMode: 'system' | 'light' | 'dark' = 'system';

interface FloatingModalController {
  host: HTMLDivElement;
  backdrop: HTMLDivElement;
  dialog: HTMLDivElement;
  iframe: HTMLIFrameElement;
  cleanup: () => void;
  closeTimer: number | null;
}

function resolveFloatingDark(mode: 'system' | 'light' | 'dark'): boolean {
  if (mode === 'dark') return true;
  if (mode === 'light') return false;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

function parseThemeMode(raw: unknown): 'system' | 'light' | 'dark' {
  return raw === 'light' || raw === 'dark' ? raw : 'system';
}

function applyFloatingDialogTheme(dialog: HTMLDivElement, mode: 'system' | 'light' | 'dark') {
  dialog.classList.toggle('zephyr-dark', resolveFloatingDark(mode));
}

let activeFloatingModal: FloatingModalController | null = null;

function destroyFloatingModal(ctrl: FloatingModalController) {
  if (ctrl.closeTimer !== null) {
    window.clearTimeout(ctrl.closeTimer);
    ctrl.closeTimer = null;
  }
  ctrl.cleanup();
  ctrl.host.remove();
  if (activeFloatingModal === ctrl) {
    activeFloatingModal = null;
  }
}

function closeFloatingModal(immediate = false): boolean {
  if (!activeFloatingModal) {
    const stray = document.getElementById(FLOATING_HOST_ID);
    if (stray) stray.remove();
    return false;
  }
  const ctrl = activeFloatingModal;
  if (immediate || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    destroyFloatingModal(ctrl);
    return true;
  }
  if (ctrl.closeTimer !== null) return true;
  // Spatial consistency + interruptible exit (wxad Fluid Interfaces)
  ctrl.backdrop.classList.remove('open');
  ctrl.backdrop.style.pointerEvents = 'none';
  ctrl.closeTimer = window.setTimeout(() => {
    destroyFloatingModal(ctrl);
  }, 170);
  return true;
}

function openFloatingModal(
  tabId?: number,
  windowId?: number,
  floatingToken?: string,
): { alreadyOpen: boolean } {
  if (activeFloatingModal && document.documentElement.contains(activeFloatingModal.host)) {
    // Interruptible re-open if user clicked again during exit transition
    if (activeFloatingModal.closeTimer !== null) {
      window.clearTimeout(activeFloatingModal.closeTimer);
      activeFloatingModal.closeTimer = null;
      activeFloatingModal.backdrop.style.pointerEvents = 'auto';
      window.requestAnimationFrame(() => {
        activeFloatingModal?.backdrop.classList.add('open');
      });
    }
    activeFloatingModal.iframe.focus();
    return { alreadyOpen: true };
  }
  closeFloatingModal(true);

  const extensionUrl = chrome.runtime.getURL('sidepanel.html');
  const extensionOrigin = new URL(extensionUrl).origin;
  // With `use_dynamic_url: true`, runtime.getURL() uses a per-session dynamic host,
  // while postMessage from the loaded iframe carries the real extension ID origin.
  const allowedExtensionOrigins = new Set<string>([extensionOrigin]);
  if (chrome.runtime?.id) {
    allowedExtensionOrigins.add(`chrome-extension://${chrome.runtime.id}`);
  }
  const query = new URLSearchParams({ mode: 'floating' });
  if (typeof tabId === 'number' && tabId > 0) query.set('tabId', String(tabId));
  if (typeof windowId === 'number' && windowId > 0) query.set('windowId', String(windowId));
  if (floatingToken) query.set('ft', floatingToken);
  if (window.location.origin && window.location.origin !== 'null') {
    query.set('parentOrigin', window.location.origin);
  }
  const iframeSrc = `${extensionUrl}?${query.toString()}`;

  const host = document.createElement('div');
  host.id = FLOATING_HOST_ID;
  host.style.cssText =
    'all: initial; position: fixed; inset: 0; z-index: 2147483647; display: block; pointer-events: auto;';

  const shadow = host.attachShadow({ mode: 'closed' });

  const style = document.createElement('style');
  style.textContent = `
    :host {
      all: initial;
      position: fixed;
      inset: 0;
      z-index: 2147483647;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
    .zephyr-backdrop {
      position: fixed;
      inset: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px;
      box-sizing: border-box;
      background: rgba(15, 23, 42, 0.36);
      backdrop-filter: blur(4px);
      -webkit-backdrop-filter: blur(4px);
      opacity: 0;
      transition:
        opacity 160ms cubic-bezier(0.16, 1, 0.3, 1),
        padding 200ms cubic-bezier(0.16, 1, 0.3, 1);
    }
    .zephyr-backdrop.open {
      opacity: 1;
    }
    .zephyr-backdrop.expanded {
      padding: 16px;
    }
    .zephyr-dialog {
      position: relative;
      width: min(760px, calc(100vw - 48px));
      height: min(82vh, 840px);
      min-width: 340px;
      min-height: 440px;
      border-radius: 16px;
      overflow: hidden;
      background: #f4f4f4;
      border: 1px solid rgba(29, 26, 28, 0.12);
      box-shadow:
        0 24px 64px -12px rgba(0, 0, 0, 0.28),
        0 8px 24px -8px rgba(0, 0, 0, 0.14);
      transform: translateY(8px) scale(0.975);
      opacity: 0;
      transition:
        transform 180ms cubic-bezier(0.16, 1, 0.3, 1),
        opacity 160ms cubic-bezier(0.16, 1, 0.3, 1),
        width 200ms cubic-bezier(0.16, 1, 0.3, 1),
        height 200ms cubic-bezier(0.16, 1, 0.3, 1),
        border-radius 200ms cubic-bezier(0.16, 1, 0.3, 1);
    }
    .zephyr-dialog.expanded {
      width: min(1240px, calc(100vw - 32px));
      height: calc(100vh - 32px);
      border-radius: 14px;
    }
    .zephyr-dialog.zephyr-dark {
      background: #181818;
      border-color: rgba(255, 255, 255, 0.12);
    }
    .zephyr-backdrop.open .zephyr-dialog {
      transform: translateY(0) scale(1);
      opacity: 1;
    }
    .zephyr-frame {
      width: 100%;
      height: 100%;
      border: 0;
      display: block;
      background: transparent;
    }
    @media (max-width: 640px) {
      .zephyr-backdrop {
        padding: 12px;
      }
      .zephyr-backdrop.expanded {
        padding: 6px;
      }
      .zephyr-dialog {
        width: calc(100vw - 24px);
        height: min(88vh, 840px);
        border-radius: 14px;
      }
      .zephyr-dialog.expanded {
        width: calc(100vw - 12px);
        height: calc(100vh - 12px);
        border-radius: 12px;
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .zephyr-backdrop,
      .zephyr-dialog {
        transition: none;
        transform: none;
      }
    }
  `;

  const backdrop = document.createElement('div');
  backdrop.className = persistedFloatingExpanded
    ? 'zephyr-backdrop expanded'
    : 'zephyr-backdrop';

  const dialog = document.createElement('div');
  dialog.className = persistedFloatingExpanded
    ? 'zephyr-dialog expanded'
    : 'zephyr-dialog';
  applyFloatingDialogTheme(dialog, persistedThemeMode);
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('aria-label', 'Cirrel');

  const iframe = document.createElement('iframe');
  iframe.className = 'zephyr-frame';
  iframe.src = persistedFloatingExpanded ? `${iframeSrc}&expanded=1` : iframeSrc;
  iframe.setAttribute('allow', 'clipboard-write');

  // Reconcile with storage in case this content script was just dynamically injected
  try {
    chrome.storage?.local?.get([FLOATING_EXPANDED_STORAGE_KEY, UI_PREFS_KEY], (data) => {
      if (chrome.runtime?.lastError) return;
      const stored = Boolean(data?.[FLOATING_EXPANDED_STORAGE_KEY]);
      persistedFloatingExpanded = stored;
      persistedThemeMode = parseThemeMode((data?.[UI_PREFS_KEY] as UIPrefsMirror | undefined)?.themeMode);
      if (activeFloatingModal?.backdrop === backdrop) {
        dialog.classList.toggle('expanded', stored);
        backdrop.classList.toggle('expanded', stored);
        applyFloatingDialogTheme(dialog, persistedThemeMode);
      }
    });
  } catch {
    // ignore storage access errors
  }

  dialog.appendChild(iframe);
  backdrop.appendChild(dialog);
  shadow.appendChild(style);
  shadow.appendChild(backdrop);

  const onBackdropClick = (e: MouseEvent) => {
    if (e.target === backdrop) {
      closeFloatingModal();
    }
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && !isPicking()) {
      closeFloatingModal();
    }
  };
  const onWindowMessage = (e: MessageEvent) => {
    if (!allowedExtensionOrigins.has(e.origin) || e.source !== iframe.contentWindow) return;
    if (!e.data || typeof e.data !== 'object') return;
    if (e.data.type === 'ZEPHYR_CLOSE_FLOATING') {
      closeFloatingModal();
    } else if (e.data.type === 'ZEPHYR_SET_FLOATING_EXPANDED') {
      const expanded = Boolean(e.data.expanded);
      persistedFloatingExpanded = expanded;
      dialog.classList.toggle('expanded', expanded);
      backdrop.classList.toggle('expanded', expanded);
      try {
        chrome.storage?.local?.set({ [FLOATING_EXPANDED_STORAGE_KEY]: expanded });
      } catch {
        // ignore
      }
    } else if (e.data.type === 'ZEPHYR_SET_FLOATING_THEME') {
      persistedThemeMode = parseThemeMode(e.data.themeMode);
      applyFloatingDialogTheme(dialog, persistedThemeMode);
    }
  };

  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  const onThemeMediaChange = () => {
    if (persistedThemeMode === 'system') {
      applyFloatingDialogTheme(dialog, persistedThemeMode);
    }
  };
  mq.addEventListener('change', onThemeMediaChange);

  backdrop.addEventListener('click', onBackdropClick);
  window.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('message', onWindowMessage);

  const cleanup = () => {
    mq.removeEventListener('change', onThemeMediaChange);
    backdrop.removeEventListener('click', onBackdropClick);
    window.removeEventListener('keydown', onKeyDown, true);
    window.removeEventListener('message', onWindowMessage);
  };

  (document.documentElement || document.body).appendChild(host);
  activeFloatingModal = { host, backdrop, dialog, iframe, cleanup, closeTimer: null };

  window.requestAnimationFrame(() => {
    backdrop.classList.add('open');
  });

  return { alreadyOpen: false };
}

/** The floating window covers the page, so it steps aside while a block is being picked */
function setFloatingModalHidden(hidden: boolean) {
  if (!activeFloatingModal) return;
  const { host, iframe } = activeFloatingModal;
  host.style.visibility = hidden ? 'hidden' : '';
  host.style.pointerEvents = hidden ? 'none' : 'auto';
  if (hidden) iframe.blur();
}

function toggleFloatingModal(tabId?: number, windowId?: number, floatingToken?: string): boolean {
  if (
    activeFloatingModal &&
    document.documentElement.contains(activeFloatingModal.host) &&
    activeFloatingModal.closeTimer === null
  ) {
    closeFloatingModal();
    return false;
  }
  openFloatingModal(tabId, windowId, floatingToken);
  return true;
}

export default defineContentScript({
  // The default message would show the extension's ID to the page
  noScriptStartedPostMessage: true,
  matches: ['<all_urls>'],
  runAt: 'document_idle',
  main() {
    // Guard against duplicate listener registration on dynamic injection
    const win = window as unknown as { __ZEPHYR_CONTENT_READY__?: boolean };
    if (win.__ZEPHYR_CONTENT_READY__) return;
    win.__ZEPHYR_CONTENT_READY__ = true;

    // Preload floating expanded & theme preferences. Only the non-sensitive UI mirror is read here,
    // and no storage.onChanged listener is registered: that event would stream every storage write
    // (settings with API keys, multi-MB sessions) into this web page's renderer process.
    // Live theme changes arrive from the floating iframe via postMessage instead.
    try {
      chrome.storage?.local?.get([FLOATING_EXPANDED_STORAGE_KEY, UI_PREFS_KEY], (data) => {
        if (!chrome.runtime?.lastError) {
          persistedFloatingExpanded = Boolean(data?.[FLOATING_EXPANDED_STORAGE_KEY]);
          persistedThemeMode = parseThemeMode((data?.[UI_PREFS_KEY] as UIPrefsMirror | undefined)?.themeMode);
        }
      });
    } catch {
      // ignore
    }

    initSelectionAsk();

    chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (!message || typeof message !== 'object') return false;

      if (message.type === 'ZEPHYR_TOGGLE_FLOATING') {
        const open = toggleFloatingModal(
          typeof message.tabId === 'number' ? message.tabId : undefined,
          typeof message.windowId === 'number' ? message.windowId : undefined,
          typeof message.floatingToken === 'string' ? message.floatingToken : undefined,
        );
        sendResponse({ ok: true, open });
        return false;
      }

      if (message.type === 'ZEPHYR_OPEN_FLOATING') {
        const { alreadyOpen } = openFloatingModal(
          typeof message.tabId === 'number' ? message.tabId : undefined,
          typeof message.windowId === 'number' ? message.windowId : undefined,
          typeof message.floatingToken === 'string' ? message.floatingToken : undefined,
        );
        sendResponse({ ok: true, open: true, alreadyOpen });
        return false;
      }

      if (message.type === 'ZEPHYR_CLOSE_FLOATING') {
        closeFloatingModal(Boolean(message.immediate));
        sendResponse({ ok: true });
        return false;
      }

      if (message.type === 'ZEPHYR_DOCUMENT_TIME') {
        sendResponse({ documentTime: performance.timeOrigin });
        return false;
      }

      if (message.type === 'ZEPHYR_EXTRACT_CONTENT') {
        const maxChars = typeof message.maxChars === 'number' ? message.maxChars : 60000;
        const documentInfo = {
          documentTime: performance.timeOrigin,
          documentLoaded: document.readyState === 'complete',
        };

        if (parseBilibiliUrl(window.location.href)) {
          extractBilibiliVideo(window.location.href, maxChars, document.title)
            .then(async (videoResult) => {
              if (videoResult) {
                sendResponse(videoResult);
              } else {
                sendResponse(await extractPageContent(maxChars));
              }
            })
            .catch(async () => {
              sendResponse(await extractPageContent(maxChars));
            });
          return true;
        }

        extractPageContent(maxChars)
          .then((page) => sendResponse({ ...page, ...documentInfo }))
          .catch((err) => {
            sendResponse({
              url: window.location.href,
              title: document.title || rt('未命名页面', 'Untitled Page'),
              content: '',
              paragraphs: [],
              charCount: 0,
              truncated: false,
              extractedAt: Date.now(),
              error: err instanceof Error ? err.message : String(err),
            });
          });
        return true;
      }

      if (message.type === 'ZEPHYR_EXTRACT_PART') {
        const part = getPagePart();
        const maxChars = typeof message.maxChars === 'number' ? message.maxChars : 60000;
        sendResponse(part ? extractPagePart(part, maxChars) : undefined);
        return false;
      }

      if (message.type === 'ZEPHYR_PICK_PART') {
        if (message.step === 'larger' || message.step === 'smaller' || message.step === 'stop') {
          stepPicker(message.step);
        } else {
          setFloatingModalHidden(true);
          startPicker((picked) => {
            setFloatingModalHidden(false);
            void chrome.runtime
              .sendMessage({ type: picked ? 'ZEPHYR_SUMMARIZE_PART' : 'ZEPHYR_PICK_ENDED' })
              .catch(() => {});
          }).catch(() => setFloatingModalHidden(false));
        }
        sendResponse({ ok: true });
        return false;
      }

      if (message.type === 'ZEPHYR_CAPTURE_VIDEO_HD_FRAME') {
        if (typeof message.seconds !== 'number') {
          sendResponse({ ok: false });
          return false;
        }
        enqueueSilentHdCapture(message.seconds, message.video as VideoMeta | undefined)
          .then(sendResponse)
          .catch(() => sendResponse({ ok: false }));
        return true;
      }

      if (message.type === 'ZEPHYR_SEEK_VIDEO') {
        if (typeof message.seconds !== 'number') {
          sendResponse({ ok: false });
          return false;
        }
        if (message.captureHd) {
          seekVideoAndCaptureFrame(message.seconds)
            .then(sendResponse)
            .catch(() => sendResponse({ ok: false }));
          return true;
        }
        const ok = seekVideoTo(message.seconds);
        sendResponse({ ok });
        return false;
      }

      if (message.type === 'ZEPHYR_SCROLL_HIGHLIGHT') {
        if (typeof message.seekTime === 'number') {
          const ok = seekVideoTo(message.seekTime);
          sendResponse({ ok });
          return false;
        }
        const opts: HighlightTargetOptions = {
          index: typeof message.index === 'number' ? message.index : 0,
          snippet: typeof message.snippet === 'string' ? message.snippet : undefined,
          matchText: Boolean(message.matchText),
          postNumber: typeof message.postNumber === 'number' ? message.postNumber : undefined,
          postId: typeof message.postId === 'number' ? message.postId : undefined,
          expectedTopicId:
            typeof message.expectedTopicId === 'string' ? message.expectedTopicId : undefined,
        };
        const waitForDomMs = typeof message.waitForDomMs === 'number' ? message.waitForDomMs : 0;
        if (waitForDomMs > 0) {
          waitAndScrollAndHighlightParagraph({
            ...opts,
            waitForDomMs,
            discourseFallbackJump: Boolean(message.discourseFallbackJump),
          })
            .then((result) => sendResponse(result))
            .catch(() => sendResponse({ ok: false }));
          return true;
        }
        const ok = scrollAndHighlightParagraph(opts);
        sendResponse({ ok });
        return false;
      }

      return false;
    });
  },
});
