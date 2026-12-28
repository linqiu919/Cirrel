import { getSummary, type PageFolds } from './folds';

/** Blocks read one by one. Each block leaves out the text of the blocks nested in it. */
export const BLOCK_SELECTOR =
  'h1, h2, h3, h4, h5, h6, p, li, blockquote, pre, tr, dt, dd, figcaption, summary, details';

const BLOCK_TAGS = new Set(BLOCK_SELECTOR.toUpperCase().split(', '));
const SOURCE_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE']);
const BREAK_TAGS = new Set([...BLOCK_TAGS, 'BR', 'DIV', 'SECTION', 'UL', 'OL', 'DL', 'TABLE', 'HR']);

/** A row longer than this that holds paragraphs is page layout, not data */
const MAX_DATA_ROW_CHARS = 1200;
/** Below this length a block may be a button, tag or menu item */
const SHORT_BLOCK_CHARS = 18;
/** Titles are short by nature */
const TITLE_TAG = /^(H\d|SUMMARY|PRE|TR)$/;

function collectText(
  node: Node,
  out: string[],
  lineBreak: string,
  isSkipped?: (el: Element) => boolean,
) {
  for (const child of node.childNodes) {
    if (child.nodeType === Node.TEXT_NODE) {
      out.push((child as Text).data);
      continue;
    }
    if (child.nodeType !== Node.ELEMENT_NODE) continue;
    const el = child as Element;
    const tag = el.tagName.toUpperCase();
    if (SOURCE_TAGS.has(tag)) continue;
    if (isSkipped?.(el)) {
      out.push(lineBreak);
      continue;
    }
    if (tag === 'TD' || tag === 'TH') {
      if (el.previousElementSibling) out.push(' | ');
      collectText(el, out, lineBreak, isSkipped);
      continue;
    }
    const breaks = BREAK_TAGS.has(tag);
    if (breaks) out.push(lineBreak);
    collectText(el, out, lineBreak, isSkipped);
    if (breaks && tag !== 'BR') out.push(lineBreak);
  }
}

const normalize = (text: string) => text.replace(/\s+/g, ' ').trim();

/** All text of an element, without embedded source code */
export function readText(el: Element, isSkipped?: (child: Element) => boolean): string {
  const out: string[] = [];
  collectText(el, out, ' ', isSkipped);
  return normalize(out.join(''));
}

/** Keeps the line structure; only trims trailing spaces and long blank runs */
function readCode(el: Element): string {
  const out: string[] = [];
  collectText(el, out, '\n');
  return out
    .join('')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.trimEnd())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function isDataRow(row: Element): boolean {
  if (row.querySelector('table')) return false;
  if (!row.querySelector(BLOCK_SELECTOR)) return true;
  return row.children.length > 1 && (row.textContent || '').length <= MAX_DATA_ROW_CHARS;
}

/** Buttons, tags and menu entries are short and consist of links or controls */
function isControlText(el: Element, text: string, isNested?: (control: Element) => boolean): boolean {
  if (el.closest('button, [role="button"], [role="tab"], [role="menuitem"]')) return true;
  let controlChars = 0;
  for (const control of el.querySelectorAll('a, button, [role="button"], select')) {
    if (isNested?.(control)) continue;
    controlChars += normalize(control.textContent || '').length;
  }
  return controlChars >= text.length * 0.6;
}

/** A button that opens a section, unless it is part of another block such as a heading */
const isFoldTitle = (el: Element, folds?: PageFolds) =>
  Boolean(folds?.isTrigger(el)) && !el.parentElement?.closest(BLOCK_SELECTOR);

/** The blocks of `root` in reading order: a `<details>` comes after its own title */
export function listBlocks(root: ParentNode, folds?: PageFolds): Element[] {
  const blocks: Element[] = [];
  const opened: Element[] = [];
  const flush = (next?: Element) => {
    while (opened.length > 0) {
      const details = opened[opened.length - 1];
      if (next && getSummary(details)?.contains(next)) return;
      blocks.push(details);
      opened.pop();
    }
  };
  for (const el of root.querySelectorAll(folds && !folds.isEmpty ? '*' : BLOCK_SELECTOR)) {
    if (!el.matches(BLOCK_SELECTOR) && !folds?.isPanel(el) && !isFoldTitle(el, folds)) continue;
    flush(el);
    (el.tagName === 'DETAILS' ? opened : blocks).push(el);
  }
  flush();
  return blocks;
}

/** What the model is told about a block: titles of sections stand out, their loose text is plain */
export function getBlockTag(el: Element, folds?: PageFolds): string {
  if (isFoldTitle(el, folds)) return 'summary';
  if (el.tagName === 'DETAILS' || !BLOCK_TAGS.has(el.tagName)) return 'div';
  return el.tagName.toLowerCase();
}

/** Returns a function that gives the text a block of `root` contributes; empty when it has none of its own. */
export function createBlockReader(root: Element, folds?: PageFolds): (el: Element) => string {
  const dataRows = new Map<Element, boolean>();
  const readsWholeRow = (row: Element) => {
    let known = dataRows.get(row);
    if (known === undefined) {
      known = isDataRow(row);
      dataRows.set(row, known);
    }
    return known;
  };

  const isOwnBlock = (el: Element) =>
    el.matches(BLOCK_SELECTOR) || Boolean(folds?.isPanel(el)) || isFoldTitle(el, folds);

  return (el) => {
    let outer = el.parentElement?.closest('pre, tr');
    while (outer && outer !== root && root.contains(outer)) {
      if (outer.tagName === 'PRE' || readsWholeRow(outer)) return '';
      outer = outer.parentElement?.closest('pre, tr');
    }
    if (el.tagName === 'TR' && el.querySelector('table')) return '';
    // The button of a popup menu
    if (el.matches('summary[aria-haspopup]:not([aria-haspopup="false"])')) return '';

    let text: string;
    if (el.tagName === 'PRE') {
      text = readCode(el);
    } else if (el.tagName === 'TR' && readsWholeRow(el)) {
      text = readText(el);
    } else {
      text = readText(el, isOwnBlock);
    }
    if (text.length < 2 || !/[\p{L}\p{N}]/u.test(text)) return '';
    if (el.tagName === 'DETAILS' || folds?.isPanel(el)) {
      // Next to the paragraphs of a section there may be nothing but a "copy" button
      const isNested = (control: Element) => {
        for (let up: Element | null = control; up && up !== el; up = up.parentElement) {
          if (isOwnBlock(up)) return true;
        }
        return false;
      };
      return isControlText(el, text, isNested) ? '' : text;
    }
    if (
      text.length < SHORT_BLOCK_CHARS &&
      !TITLE_TAG.test(el.tagName) &&
      !folds?.isTrigger(el) &&
      !folds?.hasTrigger(el)
    ) {
      // A bare number in running text is a counter; in a definition list it is the value
      const isCounter = !/\p{L}/u.test(text) && !/^D[DT]$/.test(el.tagName);
      return isCounter || isControlText(el, text) ? '' : text;
    }
    return text;
  };
}

/** Paragraphs are joined with a blank line */
const costOf = (item: { text: string }) => item.text.length + 2;

/**
 * Fit items into `maxChars` keeping ~70% of the budget for the head and the rest for the tail,
 * so an article's conclusion survives truncation. Returns kept items with their original positions.
 */
export function pickHeadAndTail<T extends { text: string }>(
  items: T[],
  maxChars: number,
): { kept: Array<{ item: T; pos: number }>; truncated: boolean; chars: number } {
  const total = items.reduce((acc, it) => acc + costOf(it), 0);
  if (total <= maxChars) {
    return { kept: items.map((item, pos) => ({ item, pos })), truncated: false, chars: total };
  }
  const headBudget = Math.floor(maxChars * 0.7);
  let chars = 0;
  let headEnd = 0;
  // Always keep the opening paragraph if it fits at all; never trade the intro for the tail
  while (
    headEnd < items.length &&
    chars + costOf(items[headEnd]) <= (headEnd === 0 ? maxChars : headBudget)
  ) {
    chars += costOf(items[headEnd]);
    headEnd++;
  }
  const kept: Array<{ item: T; pos: number }> = [];
  for (let i = 0; i < headEnd; i++) kept.push({ item: items[i], pos: i });
  if (headEnd === 0) {
    const text = items[0].text.slice(0, headBudget);
    kept.push({ item: { ...items[0], text }, pos: 0 });
    chars = text.length;
    headEnd = 1;
  }
  let tailStart = items.length;
  while (tailStart - 1 >= headEnd && chars + costOf(items[tailStart - 1]) <= maxChars) {
    tailStart--;
    chars += costOf(items[tailStart]);
  }
  for (let i = tailStart; i < items.length; i++) kept.push({ item: items[i], pos: i });
  return { kept, truncated: true, chars };
}
