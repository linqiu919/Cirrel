import { setPagePart } from './pagePart';
import { pageThemeVars, readPrefs } from './selectionAsk';

const HOST_ID = 'zephyr-picker-host';
const HEADING_SELECTOR = 'h1, h2, h3, h4, h5, h6';
/** Titles and cells are picked together with what they belong to */
const INCOMPLETE_SELECTOR = `${HEADING_SELECTOR}, summary, dt, tr, td, th, thead, tbody, tfoot`;
const MIN_CHARS = 20;
/** Shorter blocks start with the block around them, unless that one is long */
const SMALL_CHARS = 40;
const SMALL_PARENT_CHARS = 1500;
const EDGE = 8;

const STYLE = `
  :host { all: initial; }
  .box {
    position: fixed; z-index: 2147483646; pointer-events: none; box-sizing: border-box;
    border: 2px solid var(--ac); border-radius: 8px;
  }
  .box::before { content: ""; position: absolute; inset: 0; background: var(--ac); opacity: 0.07; }
  .tip {
    position: fixed; z-index: 2147483647; pointer-events: none; max-width: calc(100vw - ${EDGE * 2}px); box-sizing: border-box;
    padding: 7px 12px; border-radius: 10px; background: var(--surface); color: var(--text); box-shadow: var(--shadow);
    font: 13px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang SC", "Microsoft YaHei", sans-serif;
  }
  [hidden] { display: none; }
  @media print { :host { display: none !important; } }
`;

interface Region {
  range: Range;
  chars: number;
  isListItem: boolean;
}

export type PickStep = 'larger' | 'smaller' | 'stop';

const countChars = (text: string | null) => (text || '').replace(/\s+/g, '').length;

/** The heading an element is, or the only thing it wraps */
function headingLevel(el: Element): number {
  const heading = el.matches(HEADING_SELECTOR) ? el : el.querySelector(HEADING_SELECTOR);
  if (!heading || countChars(heading.textContent) < countChars(el.textContent) * 0.7) return 0;
  return Number(heading.tagName[1]);
}

/** Sections `child` is in: from a heading before it to the next heading of the same level */
function findSections(child: Element): Range[] {
  const sections: Range[] = [];
  let level = 7;
  for (let start: Element | null = child; start && level > 1; start = start.previousElementSibling) {
    const found = headingLevel(start);
    if (found === 0 || found >= level) continue;
    level = found;
    let end = start;
    for (let next = start.nextElementSibling; next; next = next.nextElementSibling) {
      const nextLevel = headingLevel(next);
      if (nextLevel > 0 && nextLevel <= level) break;
      end = next;
    }
    const range = document.createRange();
    range.setStartBefore(start);
    range.setEndAfter(end);
    sections.push(range);
  }
  return sections;
}

/** What can be picked at an element, from the smallest block to the whole content */
function findRegions(target: Element): Region[] {
  const regions: Region[] = [];
  const title = target.closest(`${HEADING_SELECTOR}, summary`);
  // A title alone is not worth a summary
  let lastChars = title ? countChars(title.textContent) * 1.3 : 0;
  const add = (range: Range, chars: number, isListItem = false) => {
    if (chars < MIN_CHARS || chars < lastChars * 1.1) return;
    regions.push({ range, chars, isListItem });
    lastChars = chars;
  };
  for (
    let el: Element | null = target;
    el && el !== document.body && el !== document.documentElement;
    el = el.parentElement
  ) {
    if (!el.matches(INCOMPLETE_SELECTOR) && !window.getComputedStyle(el).display.startsWith('inline')) {
      const range = document.createRange();
      range.selectNode(el);
      add(range, countChars(el.textContent), el.matches('li, dd'));
    }
    for (const range of findSections(el)) add(range, countChars(range.toString()));
  }
  return regions;
}

function pickDefault(regions: Region[]): number {
  let index = Math.max(0, regions.findIndex((region) => !region.isListItem));
  const next = regions[index + 1];
  if (regions[index]?.chars < SMALL_CHARS && next && next.chars <= SMALL_PARENT_CHARS) index++;
  return index;
}

/** The text as displayed, without hidden parts */
function readShownText(range: Range): string {
  const parent = range.commonAncestorContainer;
  return Array.from(parent.childNodes)
    .slice(range.startOffset, range.endOffset)
    .map((node) => (node instanceof HTMLElement ? node.innerText : node.textContent || ''))
    .join('\n')
    .trim();
}

let active: ((step: PickStep) => void) | null = null;

export const isPicking = () => active !== null;

export function stepPicker(step: PickStep) {
  active?.(step);
}

/** Outline the block under the pointer until one is clicked. `onEnd` gets false when it was cancelled. */
export async function startPicker(onEnd: (picked: boolean) => void): Promise<void> {
  active?.('stop');
  const prefs = await readPrefs();
  if (active) return;
  const t = (zh: string, en: string) => (prefs.isZh ? zh : en);

  const host = document.createElement('div');
  host.id = HOST_ID;
  const shadow = host.attachShadow({ mode: 'closed' });
  const style = document.createElement('style');
  style.textContent = STYLE;
  const box = document.createElement('div');
  box.className = 'box';
  box.hidden = true;
  const tip = document.createElement('div');
  tip.className = 'tip';
  tip.setAttribute('role', 'status');
  for (const [name, value] of Object.entries(pageThemeVars(prefs))) {
    box.style.setProperty(name, value);
    tip.style.setProperty(name, value);
  }
  shadow.append(style, box, tip);
  (document.documentElement || document.body).appendChild(host);
  // A selection left on the page would be taken for the part to summarize
  window.getSelection()?.removeAllRanges();
  window.focus();

  let hovered: Element | null = null;
  let regions: Region[] = [];
  let index = 0;
  let pointer: { x: number; y: number } | null = null;
  let frame = 0;

  const draw = () => {
    const region = regions[index];
    const keys = t('↑↓ 调整范围，Esc 退出', '↑↓ to resize, Esc to cancel');
    box.hidden = !region;
    if (!region) {
      tip.textContent = `${t('移到要总结的地方，点一下', 'Point at a block and click to summarize it')} · ${keys}`;
      tip.style.top = `${EDGE * 2}px`;
      tip.style.left = `${Math.max(EDGE, (window.innerWidth - tip.offsetWidth) / 2)}px`;
      return;
    }
    const rect = region.range.getBoundingClientRect();
    const left = Math.max(2, rect.left - 6);
    const top = Math.max(2, rect.top - 6);
    const right = Math.min(document.documentElement.clientWidth - 2, rect.right + 6);
    const bottom = Math.min(window.innerHeight - 2, rect.bottom + 6);
    box.style.left = `${left}px`;
    box.style.top = `${top}px`;
    box.style.width = `${Math.max(0, right - left)}px`;
    box.style.height = `${Math.max(0, bottom - top)}px`;
    const count = region.chars.toLocaleString();
    tip.textContent = `${t(`点击总结这 ${count} 字`, `Click to summarize ${count} characters`)} · ${keys}`;
    const above = top - tip.offsetHeight - EDGE;
    const below = bottom + EDGE;
    tip.style.top = `${above >= EDGE ? above : below + tip.offsetHeight <= window.innerHeight ? below : top + EDGE}px`;
    tip.style.left = `${Math.max(EDGE, Math.min(left, window.innerWidth - tip.offsetWidth - EDGE))}px`;
  };

  const update = () => {
    frame = 0;
    const el = pointer && document.elementFromPoint(pointer.x, pointer.y);
    if (el && el !== hovered) {
      hovered = el;
      const current = regions[index];
      // A range the user has enlarged stays while the pointer is inside it
      const isKept = current && index !== pickDefault(regions) && current.range.intersectsNode(el) &&
        current.range.commonAncestorContainer !== el && current.range.commonAncestorContainer.contains(el);
      if (!isKept) {
        regions = findRegions(el);
        index = pickDefault(regions);
      }
    }
    draw();
  };
  const schedule = () => {
    if (!frame) frame = window.requestAnimationFrame(update);
  };

  const block = (e: Event) => {
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  const onMove = (e: MouseEvent) => {
    pointer = { x: e.clientX, y: e.clientY };
    schedule();
  };
  const onClick = (e: MouseEvent) => {
    block(e);
    if (!e.isTrusted || e.button !== 0) return;
    pointer = { x: e.clientX, y: e.clientY };
    update();
    const region = regions[index];
    if (!region) return;
    setPagePart({ range: region.range, text: readShownText(region.range) });
    finish(true);
  };
  const step = (kind: PickStep) => {
    if (kind === 'stop') {
      finish(false);
      return;
    }
    index = Math.max(0, Math.min(regions.length - 1, index + (kind === 'larger' ? 1 : -1)));
    draw();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const kind = ({ ArrowUp: 'larger', ArrowDown: 'smaller', Escape: 'stop' } as const)[e.key as 'Escape'];
    if (!kind || e.isComposing) return;
    block(e);
    step(kind);
  };
  const onHide = () => {
    if (document.visibilityState === 'hidden') finish(false);
  };

  const PRESS_EVENTS = ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'dblclick', 'auxclick'];
  const finish = (picked: boolean) => {
    if (active !== step) return;
    active = null;
    if (frame) window.cancelAnimationFrame(frame);
    host.remove();
    window.removeEventListener('mousemove', onMove, true);
    window.removeEventListener('scroll', schedule, true);
    window.removeEventListener('resize', schedule);
    window.removeEventListener('keydown', onKeyDown, true);
    window.removeEventListener('click', onClick, true);
    document.removeEventListener('visibilitychange', onHide);
    for (const type of PRESS_EVENTS) window.removeEventListener(type, block, true);
    onEnd(picked);
  };

  active = step;
  window.addEventListener('mousemove', onMove, true);
  window.addEventListener('scroll', schedule, { capture: true, passive: true });
  window.addEventListener('resize', schedule);
  window.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('click', onClick, true);
  document.addEventListener('visibilitychange', onHide);
  // The page must not open a link or start a drag while a block is being picked
  for (const type of PRESS_EVENTS) window.addEventListener(type, block, true);
  draw();
}
