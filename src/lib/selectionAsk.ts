import type { AccentTheme } from '../types';
import { BLOCK_SELECTOR, readText } from './extractors/blocks';
import { FEATHER_STROKES } from './featherStrokes';
import { resolveUILocale } from './locale';
import { setPagePart } from './pagePart';
import { PAGE_THEMES } from './pageTheme';
import {
  MAX_SELECTION_CHARS,
  MIN_SUMMARY_CHARS,
  NEARBY_CHARS,
  SELECTION_PORT,
  type SelectionAction,
  type SelectionPortMessage,
  type SelectionRequest,
} from './selectionPrompts';
import { SELECTION_ACTION_KEY, UI_PREFS_KEY, type UIPrefsMirror } from './storageKeys';

const HOST_ID = 'zephyr-selection-host';
/** Lets a double or triple click finish */
const SETTLE_MS = 180;
const CARD_WIDTH = 360;
const DOT_SIZE = 26;
/** Room for the button with a label */
const WIDE_DOT_WIDTH = 270;
const GAP = 8;

const STYLE = `
  :host { all: initial; }
  * { box-sizing: border-box; }
  button {
    margin: 0; border: 0; background: none; color: inherit; font: inherit; cursor: pointer;
    display: inline-flex; align-items: center; justify-content: center;
  }
  button:focus-visible { outline: 2px solid var(--ac); outline-offset: 1px; }
  svg { display: block; }
  .dot, .card {
    position: fixed; z-index: 2147483647; background: var(--surface); color: var(--text);
    box-shadow: var(--shadow); font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang SC", "Microsoft YaHei", sans-serif;
    animation: in 140ms cubic-bezier(0.16, 1, 0.3, 1);
  }
  .dot { width: ${DOT_SIZE}px; height: ${DOT_SIZE}px; padding: 0; border-radius: 50%; color: var(--ac); }
  .dot:hover { background: var(--hover); }
  .dot.wide { width: auto; height: 32px; padding: 0 13px 0 10px; gap: 6px; border-radius: 16px; font-size: 13px; line-height: 1; white-space: nowrap; }
  .dot svg { flex: none; width: 15px; height: 15px; fill: currentColor; }
  .card {
    width: min(${CARD_WIDTH}px, calc(100vw - ${GAP * 2}px)); display: flex; flex-direction: column;
    border-radius: 14px; overflow: hidden; text-align: start;
  }
  .bar { flex: none; display: flex; align-items: center; gap: 2px; padding: 6px 6px 0; font-size: 13px; line-height: 1; }
  .bar button { height: 30px; padding: 0 10px; border-radius: 9px; color: var(--muted); }
  .bar button:hover { color: var(--text); }
  .bar button[aria-pressed="true"] { background: var(--hover); color: var(--text); }
  .bar .ask { gap: 4px; color: var(--ac); }
  .bar .space { margin-inline-start: auto; }
  .bar .ask:hover { background: var(--hover); color: var(--ac); }
  .bar svg { width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
  .body {
    flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: 10px 16px 14px;
    font-size: 14px; line-height: 1.7; white-space: pre-wrap; overflow-wrap: anywhere;
    user-select: text; -webkit-user-select: text; cursor: auto;
    scrollbar-width: thin; scrollbar-color: var(--hover) transparent;
  }
  .wait { color: var(--muted); animation: wait 1.4s ease-in-out infinite; }
  .retry { margin-top: 8px; height: 30px; padding: 0 12px; border-radius: 9px; background: var(--hover); font-size: 13px; }
  @keyframes in { from { opacity: 0; transform: scale(0.94); } }
  @keyframes wait { 50% { opacity: 0.45; } }
  @media (prefers-reduced-motion: reduce) { .dot, .card, .wait { animation: none; } }
  @media print { :host { display: none !important; } }
`;

const ARROW_PATHS = ['M5 12h14', 'm13 6 6 6-6 6'];

interface Spot {
  x: number;
  lineTop: number;
  lineBottom: number;
}

export interface PagePrefs {
  enabled: boolean;
  isZh: boolean;
  dark: boolean;
  accent: AccentTheme;
  action: SelectionAction;
}

interface Answer {
  text: string;
  status: 'loading' | 'done' | 'error';
  error?: string;
}

const collapseSpaces = (text: string) => text.replace(/\s+/g, ' ').trim();

const elementOf = (node: Node): Element | null =>
  node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement;

/** After the extension is updated or removed, scripts of the old version stay in open pages. */
const isOrphaned = () => !chrome.runtime?.id;

function icon(paths: string[]): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  for (const d of paths) {
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', d);
    svg.appendChild(path);
  }
  return svg;
}

function readSelection(): { text: string; range: Range } | null {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  // Text being written is not text being read
  if (document.activeElement?.matches('input, textarea, select')) return null;
  const container = elementOf(range.commonAncestorContainer);
  if (!container || (container as HTMLElement).isContentEditable) return null;
  const text = selection
    .toString()
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n\s*/g, '\n')
    .trim();
  if (!/\p{Script=Han}|\p{L}\S*\p{L}/u.test(text)) return null;
  return { text, range };
}

/** Text of the blocks before or after `block`, nearest first until the budget is used up */
function readNeighbors(block: Element, side: 'before' | 'after', budget: number): string {
  let result = '';
  let el: Element | null = block;
  while (el && el !== document.body && result.length < budget) {
    const next: Element | null =
      side === 'before' ? el.previousElementSibling : el.nextElementSibling;
    if (!next) {
      el = el.parentElement;
      continue;
    }
    el = next;
    if (next.id === HOST_ID || next.matches('nav, aside, footer, script, style, noscript, template')) continue;
    const text = readText(next);
    if (text) result = side === 'before' ? `${text}\n${result}` : `${result}\n${text}`;
  }
  return result;
}

function readNearby(range: Range): { before: string; after: string } {
  try {
    const first = elementOf(range.startContainer);
    const last = elementOf(range.endContainer);
    if (!first || !last) return { before: '', after: '' };
    const firstBlock = first.closest(BLOCK_SELECTOR) ?? first;
    const lastBlock = last.closest(BLOCK_SELECTOR) ?? last;
    const head = document.createRange();
    head.setStart(firstBlock, 0);
    head.setEnd(range.startContainer, range.startOffset);
    const tail = document.createRange();
    tail.setStart(range.endContainer, range.endOffset);
    tail.setEnd(lastBlock, lastBlock.childNodes.length);
    const before = collapseSpaces(head.toString());
    const after = collapseSpaces(tail.toString());
    return {
      before: `${readNeighbors(firstBlock, 'before', NEARBY_CHARS - before.length)}${before}`
        .slice(-NEARBY_CHARS)
        .trim(),
      after: `${after}${readNeighbors(lastBlock, 'after', NEARBY_CHARS - after.length)}`
        .slice(0, NEARBY_CHARS)
        .trim(),
    };
  } catch {
    // The page replaced the selected elements
    return { before: '', after: '' };
  }
}

/** The selected line nearest to the pointer */
function findSpot(range: Range, x: number, y: number): Spot {
  let best: DOMRect | undefined;
  let bestDistance = Infinity;
  for (const rect of range.getClientRects()) {
    if (rect.width === 0 || rect.height === 0) continue;
    const distance = Math.max(rect.top - y, y - rect.bottom, 0);
    if (distance < bestDistance) {
      best = rect;
      bestDistance = distance;
    }
  }
  if (!best) return { x, lineTop: y - 12, lineBottom: y + 6 };
  return {
    x: Math.max(best.left, Math.min(x, best.right)),
    lineTop: best.top,
    lineBottom: best.bottom,
  };
}

export async function readPrefs(): Promise<PagePrefs> {
  const data = await chrome.storage.local.get([UI_PREFS_KEY, SELECTION_ACTION_KEY]);
  const prefs = data[UI_PREFS_KEY] as UIPrefsMirror | undefined;
  return {
    enabled: prefs?.selectionAskEnabled !== false,
    isZh: resolveUILocale(prefs?.uiLanguage) === 'zh-CN',
    dark:
      prefs?.themeMode === 'dark' ||
      (prefs?.themeMode !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches),
    accent: prefs?.accentTheme && prefs.accentTheme in PAGE_THEMES ? prefs.accentTheme : 'ink',
    action: data[SELECTION_ACTION_KEY] === 'translate' ? 'translate' : 'explain',
  };
}

/** Colors for the UI drawn on the page */
export function pageThemeVars(prefs: PagePrefs): Record<string, string> {
  const theme = PAGE_THEMES[prefs.accent][prefs.dark ? 1 : 0];
  return {
    '--ac': theme.accent,
    '--surface': theme.surface,
    '--hover': theme.hover,
    '--text': prefs.dark ? '#edeaec' : '#1d1a1c',
    '--muted': prefs.dark ? '#bababa' : '#636363',
    '--shadow': prefs.dark
      ? '0 0 0 1px rgba(255,255,255,.08), 0 14px 36px -6px rgba(0,0,0,.8)'
      : '0 0 0 1px rgba(29,26,28,.06), 0 12px 32px -6px rgba(29,26,28,.18), 0 3px 8px rgba(29,26,28,.06)',
  };
}

/**
 * Explain, translate, summarize or ask about text selected on the page. An open side panel takes the selection
 * itself; without one, a small button appears next to it.
 */
export function initSelectionAsk() {
  let host: HTMLDivElement | null = null;
  let stopCurrent: (() => void) | null = null;
  let settleTimer: number | undefined;
  let checkSeq = 0;
  let isInPanel = false;

  const close = () => {
    checkSeq++;
    window.clearTimeout(settleTimer);
    stopCurrent?.();
    stopCurrent = null;
    host?.remove();
    host = null;
  };

  const mount = (prefs: PagePrefs, content: HTMLElement) => {
    host = document.createElement('div');
    host.id = HOST_ID;
    const shadow = host.attachShadow({ mode: 'closed' });
    for (const [name, value] of Object.entries(pageThemeVars(prefs))) content.style.setProperty(name, value);
    const style = document.createElement('style');
    style.textContent = STYLE;
    shadow.append(style, content);
    // Page scripts must not take clicks in here as clicks on the page
    for (const type of ['mousedown', 'mouseup', 'pointerdown', 'pointerup', 'click']) {
      host.addEventListener(type, (e) => e.stopPropagation());
    }
    (document.documentElement || document.body).appendChild(host);
  };

  /** Continue in the side panel */
  const sendToPanel = (message: { type: string; text?: string }) => {
    try {
      // Sent straight from the click: browsers only open the side panel in response to one
      void chrome.runtime.sendMessage(message).catch(() => {});
    } catch {
      // The extension was updated while the card was open
    }
    close();
  };

  const openCard = (text: string, range: Range, spot: Spot, prefs: PagePrefs) => {
    close();
    const t = (zh: string, en: string) => (prefs.isZh ? zh : en);
    const nearby = readNearby(range);
    const answers = new Map<SelectionAction, Answer>();
    let action = prefs.action;

    const card = document.createElement('div');
    card.className = 'card';
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-label', 'Cirrel');
    const bar = document.createElement('div');
    bar.className = 'bar';
    const body = document.createElement('div');
    body.className = 'body';
    body.setAttribute('aria-live', 'polite');
    card.append(bar, body);

    const render = () => {
      for (const [name, button] of tabs) button.setAttribute('aria-pressed', String(name === action));
      const answer = answers.get(action);
      const isWaiting = answer?.status === 'loading' && !answer.text;
      body.classList.toggle('wait', isWaiting);
      if (answer?.status === 'error') {
        const retry = document.createElement('button');
        retry.type = 'button';
        retry.className = 'retry';
        retry.textContent = t('重试', 'Try again');
        retry.addEventListener('click', () => run(action, true));
        const message = document.createElement('div');
        message.textContent = answer.error || t('没有得到回答', 'No answer came back');
        body.replaceChildren(message, retry);
        return;
      }
      body.textContent = isWaiting
        ? action === 'explain'
          ? t('正在解释', 'Explaining')
          : t('正在翻译', 'Translating')
        : // Some models use bold and headings even when asked not to
          (answer?.text ?? '').replace(/\*\*|^#{1,6} /gm, '').trim();
    };

    const run = (next: SelectionAction, isRetry = false) => {
      if (next !== action) {
        try {
          void chrome.storage.local.set({ [SELECTION_ACTION_KEY]: next }).catch(() => {});
        } catch {
          // The extension was updated while the card was open
        }
      }
      action = next;
      const known = answers.get(next);
      if (known && !isRetry && known.status !== 'error') {
        render();
        return;
      }
      const answer: Answer = { text: '', status: 'loading' };
      answers.set(next, answer);
      const fail = (message: string) => {
        if (answer.status !== 'loading') return;
        answer.status = 'error';
        answer.error = message;
        if (action === next) render();
      };
      const lost = t('扩展刚更新过，请刷新网页后再试', 'Cirrel was just updated. Reload this page and try again');
      try {
        const current = chrome.runtime.connect({ name: SELECTION_PORT });
        ports.add(current);
        current.onMessage.addListener((message: SelectionPortMessage) => {
          if (message.type === 'text') {
            answer.text += message.delta;
            if (action === next) render();
          } else if (message.type === 'done') {
            if (answer.text.trim()) answer.status = 'done';
            else fail(t('模型没有返回内容', 'The model returned nothing'));
            if (action === next) render();
          } else if (message.type === 'error') {
            fail(message.message);
          }
          if (message.type === 'done' || message.type === 'error') {
            ports.delete(current);
            current.disconnect();
          }
        });
        current.onDisconnect.addListener(() => {
          ports.delete(current);
          fail(isOrphaned() ? lost : t('连接中断了', 'The connection was lost'));
        });
        const request: SelectionRequest = { action: next, text, title: document.title, ...nearby };
        current.postMessage(request);
      } catch {
        fail(lost);
      }
      render();
    };

    const ports = new Set<chrome.runtime.Port>();
    const tabs = new Map<SelectionAction, HTMLButtonElement>();
    for (const [name, label] of [
      ['explain', t('解释', 'Explain')],
      ['translate', t('翻译', 'Translate')],
    ] as const) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      button.addEventListener('click', () => run(name));
      tabs.set(name, button);
      bar.appendChild(button);
    }
    const space = document.createElement('span');
    space.className = 'space';
    bar.appendChild(space);
    if (text.length >= MIN_SUMMARY_CHARS) {
      const summarize = document.createElement('button');
      summarize.type = 'button';
      summarize.className = 'ask';
      summarize.textContent = t('总结', 'Summarize');
      summarize.title = t('在侧边栏里总结选中的部分', 'Summarize the selection in the side panel');
      summarize.addEventListener('click', (e) => {
        if (e.isTrusted) sendToPanel({ type: 'ZEPHYR_SUMMARIZE_PART' });
      });
      bar.appendChild(summarize);
    }
    const ask = document.createElement('button');
    ask.type = 'button';
    ask.className = 'ask';
    ask.append(t('追问', 'Ask more'), icon(ARROW_PATHS));
    ask.addEventListener('click', (e) => {
      if (e.isTrusted) sendToPanel({ type: 'ZEPHYR_ASK_SELECTION', text });
    });
    bar.appendChild(ask);

    const below = window.innerHeight - spot.lineBottom - GAP * 2;
    const above = spot.lineTop - GAP * 2;
    const isAbove = below < 260 && above > below;
    if (isAbove) card.style.bottom = `${window.innerHeight - spot.lineTop + GAP}px`;
    else card.style.top = `${Math.max(GAP, Math.min(spot.lineBottom + GAP, window.innerHeight - 160))}px`;
    card.style.maxHeight = `${Math.max(150, Math.min(380, isAbove ? above : below))}px`;
    card.style.left = `${Math.max(GAP, Math.min(spot.x - 40, document.documentElement.clientWidth - CARD_WIDTH - GAP))}px`;

    mount(prefs, card);
    stopCurrent = () => {
      for (const open of ports) open.disconnect();
      ports.clear();
    };
    run(action);
  };

  const showDot = (text: string, range: Range, spot: Spot, prefs: PagePrefs) => {
    close();
    // Too long to explain or translate, so the button summarizes right away and says so
    const isLong = text.length > MAX_SELECTION_CHARS;
    const count = text.length.toLocaleString();
    const dot = document.createElement('button');
    dot.type = 'button';
    dot.className = isLong ? 'dot wide' : 'dot';
    const label = isLong
      ? prefs.isZh
        ? `总结选中的 ${count} 字`
        : `Summarize ${count} selected characters`
      : prefs.isZh
        ? '解释、翻译、总结或追问'
        : 'Explain, translate, summarize or ask';
    dot.title = label;
    dot.setAttribute('aria-label', label);
    dot.appendChild(icon(FEATHER_STROKES));
    if (isLong) dot.append(label);
    const width = isLong ? WIDE_DOT_WIDTH : DOT_SIZE;
    dot.style.left = `${Math.max(GAP, Math.min(spot.x + 4, document.documentElement.clientWidth - width - GAP))}px`;
    dot.style.top = `${Math.max(GAP, Math.min(spot.lineBottom + 4, window.innerHeight - (isLong ? 32 : DOT_SIZE) - GAP))}px`;
    // Keeps the text selected
    dot.addEventListener('mousedown', (e) => e.preventDefault());
    dot.addEventListener('click', (e) => {
      if (!e.isTrusted) return;
      if (isLong) sendToPanel({ type: 'ZEPHYR_SUMMARIZE_PART' });
      else openCard(text, range, spot, prefs);
    });
    mount(prefs, dot);

    const onSelectionChange = () => {
      if (window.getSelection()?.isCollapsed) close();
    };
    window.addEventListener('scroll', close, { capture: true, passive: true });
    document.addEventListener('selectionchange', onSelectionChange);
    stopCurrent = () => {
      window.removeEventListener('scroll', close, { capture: true });
      document.removeEventListener('selectionchange', onSelectionChange);
    };
  };

  const checkSelection = async (x: number, y: number) => {
    const seq = ++checkSeq;
    if (isOrphaned()) return;
    const selected = readSelection();
    if (!selected && !isInPanel) return;
    const prefs = await readPrefs();
    if (seq !== checkSeq || (!prefs.enabled && !isInPanel)) return;
    const text = prefs.enabled ? (selected?.text ?? '') : '';
    if (selected && text) setPagePart({ range: selected.range.cloneRange(), text });
    // Answered by the side panel when it is open on this page
    const reply = (await chrome.runtime
      .sendMessage({
        type: 'ZEPHYR_SELECTION',
        text: text.slice(0, MAX_SELECTION_CHARS),
        chars: text.length,
      })
      .catch(() => undefined)) as { ok?: boolean } | undefined;
    isInPanel = Boolean(text && reply?.ok);
    if (seq !== checkSeq || isInPanel || !selected || !text) return;
    showDot(text, selected.range.cloneRange(), findSpot(selected.range, x, y), prefs);
  };

  const isOwnEvent = (e: Event) => host !== null && e.composedPath().includes(host);

  window.addEventListener(
    'mousedown',
    (e) => {
      if (!isOwnEvent(e)) close();
    },
    true,
  );
  window.addEventListener(
    'mouseup',
    (e) => {
      if (!e.isTrusted || e.button !== 0 || isOwnEvent(e)) return;
      window.clearTimeout(settleTimer);
      settleTimer = window.setTimeout(() => {
        checkSelection(e.clientX, e.clientY).catch(() => {});
      }, SETTLE_MS);
    },
    true,
  );
  window.addEventListener(
    'keydown',
    (e) => {
      if (!host || e.key !== 'Escape' || e.isComposing) return;
      e.stopPropagation();
      close();
    },
    true,
  );
}
