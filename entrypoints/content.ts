import { Readability } from '@mozilla/readability';
import { extractBilibiliVideo, parseBilibiliUrl } from '../src/lib/extractors/bilibili';
import { extractDiscussionPage } from '../src/lib/extractors/discussion';
import type { PageParagraph } from '../src/types';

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
  if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
    return false;
  }
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function normalizeWhitespace(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function isExcludedContainer(el: Element): boolean {
  return Boolean(
    el.closest('nav, header, footer, aside, [role="navigation"], [aria-hidden="true"], script, style, noscript'),
  );
}

function findPrimaryContainer(): Element {
  const candidates = [
    document.querySelector('article'),
    document.querySelector('main'),
    document.querySelector('[role="main"]'),
    document.querySelector('.markdown-body'),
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
  return best;
}

function collectDomParagraphs(maxChars: number): {
  paragraphs: PageParagraph[];
  truncated: boolean;
  totalChars: number;
} {
  // Clear previous indices
  document.querySelectorAll('[data-zephyr-idx]').forEach((el) => {
    el.removeAttribute('data-zephyr-idx');
  });

  const root = findPrimaryContainer();
  const nodes = Array.from(root.querySelectorAll('h1, h2, h3, h4, p, li, blockquote, pre'));
  const paragraphs: PageParagraph[] = [];
  let accChars = 0;
  let truncated = false;
  const seenText = new Set<string>();

  for (const el of nodes) {
    if (isExcludedContainer(el) || !isVisibleElement(el)) continue;
    // Skip container elements that wrap other block elements we already visit
    if (el.tagName === 'LI' && el.querySelector('p, blockquote, pre')) continue;

    const text = normalizeWhitespace(el.textContent || '');
    const isHeading = /^H[1-4]$/.test(el.tagName);
    if (!text || (!isHeading && text.length < 18) || (isHeading && text.length < 3)) {
      continue;
    }
    if (seenText.has(text)) continue;
    seenText.add(text);

    if (accChars + text.length > maxChars) {
      truncated = true;
      break;
    }

    const index = paragraphs.length + 1;
    el.setAttribute('data-zephyr-idx', String(index));
    paragraphs.push({
      index,
      text,
      tag: el.tagName.toLowerCase(),
    });
    accChars += text.length;
  }

  return { paragraphs, truncated, totalChars: accChars };
}

function extractPageContent(maxChars: number) {
  // Structured forum / discussion extraction (Discourse, V2EX, GitHub, Reddit, HN, Q&A, comment threads)
  try {
    const discussion = extractDiscussionPage(maxChars);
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

  let readable: ReturnType<Readability['parse']> = null;
  try {
    const docClone = document.cloneNode(true) as Document;
    const reader = new Readability(docClone);
    readable = reader.parse();
  } catch {
    readable = null;
  }

  const domResult = collectDomParagraphs(maxChars);
  let paragraphs = domResult.paragraphs;
  let truncated = domResult.truncated;
  let content = paragraphs.map((p) => p.text).join('\n\n');

  // Fallback to Readability text when DOM extraction is sparse (e.g. div-heavy SPA layouts)
  const readableText = readable?.textContent
    ? readable.textContent
        .split(/\n{2,}/)
        .map((s) => normalizeWhitespace(s))
        .filter((s) => s.length >= 12)
    : [];
  const readableJoined = readableText.join('\n\n');

  if (content.length < 260 && readableJoined.length > content.length) {
    paragraphs = [];
    let acc = 0;
    truncated = false;
    for (const chunk of readableText) {
      if (acc + chunk.length > maxChars) {
        truncated = true;
        break;
      }
      paragraphs.push({
        index: paragraphs.length + 1,
        text: chunk,
        tag: 'p',
      });
      acc += chunk.length;
    }
    content = paragraphs.map((p) => p.text).join('\n\n');
  }

  // Last resort: raw body innerText
  if (!content) {
    const raw = normalizeWhitespace(document.body?.innerText || '');
    truncated = raw.length > maxChars;
    content = raw.slice(0, maxChars);
    if (content) {
      paragraphs = [{ index: 1, text: content, tag: 'p' }];
    }
  }

  return {
    url: window.location.href,
    title: readable?.title || document.title || '未命名页面',
    siteName: readable?.siteName || window.location.hostname,
    byline: readable?.byline || undefined,
    excerpt: readable?.excerpt || undefined,
    content,
    paragraphs,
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

export default defineContentScript({
  matches: ['<all_urls>'],
  runAt: 'document_idle',
  main() {
    // Guard against duplicate listener registration on dynamic injection
    const win = window as unknown as { __ZEPHYR_CONTENT_READY__?: boolean };
    if (win.__ZEPHYR_CONTENT_READY__) return;
    win.__ZEPHYR_CONTENT_READY__ = true;

    chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (!message || typeof message !== 'object') return false;

      if (message.type === 'ZEPHYR_EXTRACT_CONTENT') {
        const maxChars = typeof message.maxChars === 'number' ? message.maxChars : 60000;

        if (parseBilibiliUrl(window.location.href)) {
          extractBilibiliVideo(window.location.href, maxChars, document.title)
            .then((videoResult) => {
              if (videoResult) {
                sendResponse(videoResult);
              } else {
                sendResponse(extractPageContent(maxChars));
              }
            })
            .catch(() => {
              sendResponse(extractPageContent(maxChars));
            });
          return true;
        }

        const result = extractPageContent(maxChars);
        sendResponse(result);
        return false;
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
