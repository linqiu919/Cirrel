import { Readability } from '@mozilla/readability';
import { extractBilibiliVideo, parseBilibiliUrl } from '../src/lib/extractors/bilibili';
import { extractDiscussionPage } from '../src/lib/extractors/discussion';
import { rt } from '../src/lib/locale';
import { FLOATING_EXPANDED_KEY, UI_PREFS_KEY, type UIPrefsMirror } from '../src/lib/storageKeys';
import type { PageImage, PageParagraph } from '../src/types';

const HIGHLIGHT_STYLE_ID = 'zephyr-citation-highlight-style';

function ensureHighlightStyle() {
  if (document.getElementById(HIGHLIGHT_STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = HIGHLIGHT_STYLE_ID;
  style.textContent = `
    @keyframes zephyrPulseHighlight {
      0% {
        background-color: rgba(99, 102, 241, 0.28);
        box-shadow: 0 0 0 4px rgba(99, 102, 241, 0.22);
      }
      70% {
        background-color: rgba(99, 102, 241, 0.16);
        box-shadow: 0 0 0 4px rgba(99, 102, 241, 0.10);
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
  document.head.appendChild(style);
}

function isVisibleElement(el: Element): boolean {
  const htmlEl = el as HTMLElement;
  if (htmlEl.hidden) return false;
  const style = window.getComputedStyle(el);
  // Note: intentionally allow opacity: 0 so below-the-fold scroll-reveal blocks are NOT dropped
  if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse') {
    return false;
  }
  const rect = el.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) return false;
  // Exclude 1x1 screen-reader-only visually hidden clips
  if (rect.width <= 1 && rect.height <= 1 && style.overflow === 'hidden') return false;
  return true;
}

function normalizeWhitespace(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function isExcludedContainer(el: Element): boolean {
  return Boolean(
    el.closest(
      'nav, header, footer, aside, [role="navigation"], [aria-hidden="true"], script, style, noscript, .suggested-topics, .more-topics__container, .topic-list-bottom, .powered-by-discourse',
    ),
  );
}

const NON_CONTENT_IMG_RE =
  /(\/user_avatar\/|\/letter_avatar|\/images\/emoji\/|\/emoji\/|favicon|gravatar\.com\/avatar|\.svg(\?|$)|^data:image\/svg|pixel|spacer|beacon|1x1)/i;

function collectPageImages(root: Element, maxImages = 8): PageImage[] {
  const imgs = Array.from(root.querySelectorAll('img'));
  const seen = new Set<string>();
  const candidates: Array<PageImage & { area: number }> = [];

  for (const img of imgs) {
    if (isExcludedContainer(img) || !isVisibleElement(img)) continue;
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

function findPrimaryContainer(): Element {
  const bodyLen = normalizeWhitespace(document.body?.innerText || document.body?.textContent || '').length;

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

function extractNodeText(el: Element): string {
  if (el.tagName === 'TR') {
    const cells = Array.from(el.querySelectorAll(':scope > th, :scope > td'))
      .map((c) => normalizeWhitespace(c.textContent || ''))
      .filter(Boolean);
    return cells.join(' | ');
  }
  if (el.tagName === 'PRE') {
    // Keep line structure for code; only trim trailing spaces and collapse long blank runs
    return (el.textContent || '')
      .replace(/\r\n?/g, '\n')
      .split('\n')
      .map((line) => line.replace(/\s+$/, ''))
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }
  return normalizeWhitespace(el.textContent || '');
}

/**
 * Fit items into `maxChars` keeping ~70% of the budget for the head and the rest for the tail,
 * so an article's conclusion survives truncation. Returns kept items with their original positions.
 */
function pickHeadAndTail<T extends { text: string }>(
  items: T[],
  maxChars: number,
): { kept: Array<{ item: T; pos: number }>; truncated: boolean; chars: number } {
  const total = items.reduce((acc, it) => acc + it.text.length, 0);
  if (total <= maxChars) {
    return { kept: items.map((item, pos) => ({ item, pos })), truncated: false, chars: total };
  }
  const headBudget = Math.floor(maxChars * 0.7);
  let chars = 0;
  let headEnd = 0;
  // Always keep the opening paragraph if it fits at all; never trade the intro for the tail
  while (
    headEnd < items.length &&
    chars + items[headEnd].text.length <= (headEnd === 0 ? maxChars : headBudget)
  ) {
    chars += items[headEnd].text.length;
    headEnd++;
  }
  let tailStart = items.length;
  while (tailStart - 1 > headEnd && chars + items[tailStart - 1].text.length <= maxChars) {
    tailStart--;
    chars += items[tailStart].text.length;
  }
  const kept: Array<{ item: T; pos: number }> = [];
  for (let i = 0; i < headEnd; i++) kept.push({ item: items[i], pos: i });
  for (let i = tailStart; i < items.length; i++) kept.push({ item: items[i], pos: i });
  return { kept, truncated: true, chars };
}

function clearParagraphIndices() {
  document.querySelectorAll('[data-zephyr-idx]').forEach((el) => {
    el.removeAttribute('data-zephyr-idx');
  });
}

function collectDomParagraphs(maxChars: number): {
  paragraphs: PageParagraph[];
  truncated: boolean;
  totalChars: number;
  bodyVisibleLen: number;
} {
  clearParagraphIndices();

  const root = findPrimaryContainer();
  const nodes = Array.from(
    root.querySelectorAll('h1, h2, h3, h4, h5, h6, p, li, blockquote, pre, tr, dd, figcaption'),
  );
  const candidates: Array<{ el: Element; text: string; tag: string }> = [];
  const seenText = new Set<string>();

  for (const el of nodes) {
    if (isExcludedContainer(el) || !isVisibleElement(el)) continue;
    // Skip container elements that wrap other block elements we already visit
    if (el.tagName === 'LI' && el.querySelector('p, blockquote, pre')) continue;
    if (el.tagName === 'TR' && el.querySelector('table')) continue;

    const text = extractNodeText(el);
    const isHeading = /^H[1-6]$/.test(el.tagName);
    const minLen = isHeading ? 3 : el.tagName === 'TR' ? 10 : 18;
    if (!text || text.length < minLen) {
      continue;
    }
    if (seenText.has(text)) continue;
    seenText.add(text);
    candidates.push({ el, text, tag: el.tagName.toLowerCase() });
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

  // Supplement div-heavy modern SPA layouts where text lives in leaf <div>/<section> blocks
  // rather than semantic <p>/<li> tags (common on landing pages, dashboards, docs, feeds).
  const bodyVisibleLen = normalizeWhitespace(document.body?.innerText || '').length;
  let addedDivs = false;
  if (!truncated && bodyVisibleLen > Math.max(accChars * 1.5, accChars + 600)) {
    const divCandidates = Array.from(root.querySelectorAll('div, section'));
    for (const el of divCandidates) {
      if (capturedEls.has(el) || isExcludedContainer(el) || !isVisibleElement(el)) continue;
      // Only consider leaf-ish containers without nested block text nodes already captured
      if (
        el.querySelector(
          'h1, h2, h3, h4, h5, h6, p, li, blockquote, pre, tr, table, article, section',
        )
      ) {
        continue;
      }
      let containsCaptured = false;
      for (const cap of capturedEls) {
        if (el.contains(cap)) {
          containsCaptured = true;
          break;
        }
      }
      if (containsCaptured) continue;
      // Skip wrappers that contain child divs with substantial text (let inner leaf divs match)
      const hasTextChildDiv = Array.from(el.children).some(
        (child) => child.tagName === 'DIV' && normalizeWhitespace(child.textContent || '').length >= 24,
      );
      if (hasTextChildDiv) continue;

      const text = normalizeWhitespace(el.textContent || '');
      if (text.length < 24 || text.length > 2000) continue;
      if (seenText.has(text)) continue;
      seenText.add(text);

      if (accChars + text.length > maxChars) {
        truncated = true;
        break;
      }

      capturedEls.add(el);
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

  // Batch DOM attribute writes after all layout reads complete (avoids layout thrashing)
  const paragraphs: PageParagraph[] = rawEntries.map((entry, i) => {
    const index = middleOmitted && entry.pos !== undefined ? entry.pos + 1 : i + 1;
    entry.el.setAttribute('data-zephyr-idx', String(index));
    return {
      index,
      text: entry.text,
      tag: entry.tag,
    };
  });

  return { paragraphs, truncated, totalChars: accChars, bodyVisibleLen };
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

  const domResult = collectDomParagraphs(maxChars);
  let paragraphs = domResult.paragraphs;
  let truncated = domResult.truncated;
  let content = paragraphs.map((p) => p.text).join('\n\n');
  const images = collectPageImages(findPrimaryContainer());

  // Only pay for full document.cloneNode(true) + Readability when DOM extraction looks sparse or incomplete
  const needsReadabilityCheck =
    content.length < 800 ||
    (!truncated && domResult.bodyVisibleLen > Math.max(content.length * 1.4, content.length + 500));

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
  const readableText = readable?.textContent
    ? readable.textContent
        .split(/\n{2,}/)
        .map((s) => normalizeWhitespace(s))
        .filter((s) => s.length >= 12)
    : [];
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

function scrollAndHighlightParagraph(index: number, snippet?: string) {
  ensureHighlightStyle();
  let target = document.querySelector(`[data-zephyr-idx="${index}"]`) as HTMLElement | null;

  if (!target && snippet) {
    const key = snippet.slice(0, 32).trim();
    if (key.length >= 8) {
      const candidates = document.querySelectorAll('p, li, h1, h2, h3, h4, blockquote, div');
      for (const el of candidates) {
        if ((el.textContent || '').includes(key) && isVisibleElement(el)) {
          target = el as HTMLElement;
          break;
        }
      }
    }
  }

  if (!target) return false;

  target.scrollIntoView({ behavior: 'smooth', block: 'center' });
  target.classList.remove('zephyr-citation-flash');
  // Force reflow to restart animation on repeated click
  void target.offsetWidth;
  target.classList.add('zephyr-citation-flash');
  window.setTimeout(() => {
    target?.classList.remove('zephyr-citation-flash');
  }, 2300);
  return true;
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
      background: #ffffff;
      border: 1px solid rgba(148, 163, 184, 0.28);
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
      background: #0d0f14;
      border-color: rgba(226, 232, 240, 0.14);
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
    if (e.key === 'Escape') {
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

      if (message.type === 'ZEPHYR_EXTRACT_CONTENT') {
        const maxChars = typeof message.maxChars === 'number' ? message.maxChars : 60000;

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
          .then(sendResponse)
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

      if (message.type === 'ZEPHYR_SEEK_VIDEO') {
        const ok = typeof message.seconds === 'number' ? seekVideoTo(message.seconds) : false;
        sendResponse({ ok });
        return false;
      }

      if (message.type === 'ZEPHYR_SCROLL_HIGHLIGHT') {
        if (typeof message.seekTime === 'number') {
          const ok = seekVideoTo(message.seekTime);
          sendResponse({ ok });
          return false;
        }
        const ok = scrollAndHighlightParagraph(message.index, message.snippet);
        sendResponse({ ok });
        return false;
      }

      return false;
    });
  },
});
