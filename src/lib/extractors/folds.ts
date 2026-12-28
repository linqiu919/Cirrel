const HEADING_SELECTOR = 'h1, h2, h3, h4, h5, h6';
/** Popups also open and close, but hold commands rather than text */
const POPUP_SELECTOR =
  '[role="menu"], [role="listbox"], [role="dialog"], [role="tooltip"], [role="tree"], [role="grid"]';
/** A list made of links is a submenu */
const MENU_LINK_RATIO = 0.6;

export function isVisibleElement(el: Element): boolean {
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

export const getSummary = (details: Element): Element | undefined =>
  Array.from(details.children).find((child) => child.tagName === 'SUMMARY');

const isUntilFound = (el: Element) => el.getAttribute('hidden') === 'until-found';

const textLength = (el: Element) => (el.textContent || '').replace(/\s+/g, '').length;

function isTextPanel(panel: Element, trigger: Element): boolean {
  if (panel.contains(trigger) || panel.matches(`${POPUP_SELECTOR}, nav, button, script, style, template`)) {
    return false;
  }
  if (panel.querySelector('h1, main, [role="menuitem"], [role="option"]')) return false;
  const total = textLength(panel);
  let linked = 0;
  for (const link of panel.querySelectorAll('a')) linked += textLength(link);
  return total > 0 && linked < total * MENU_LINK_RATIO;
}

function isPopupButton(trigger: Element): boolean {
  const popup = trigger.getAttribute('aria-haspopup');
  return Boolean(popup && popup !== 'false') || trigger.matches('input, select, summary, tr, [role="combobox"]');
}

/**
 * The section a button with `aria-expanded` opens; the element after it when the page does not name one.
 * Null when the button does not open a section; empty when the section has no text until it is opened.
 */
function findPanels(trigger: Element): Element[] | null {
  if (isPopupButton(trigger)) return null;
  const named = (trigger.getAttribute('aria-controls') || '')
    .split(/\s+/)
    .map((id) => (id ? trigger.ownerDocument.getElementById(id) : null))
    .filter((el): el is HTMLElement => el !== null);
  if (trigger.hasAttribute('aria-controls')) {
    const filled = named.filter((panel) => textLength(panel) > 0);
    const panels = filled.filter((panel) => isTextPanel(panel, trigger));
    return panels.length > 0 || filled.length === 0 ? panels : null;
  }

  const next = (trigger.closest(HEADING_SELECTOR) ?? trigger).nextElementSibling;
  if (!next || !isTextPanel(next, trigger)) return null;
  const isShown = isVisibleElement(next) && next.getBoundingClientRect().height > 0;
  return isShown === (trigger.getAttribute('aria-expanded') === 'true') ? [next] : null;
}

/**
 * Sections the reader can open and close: `<details>`, `hidden="until-found"` and buttons with
 * `aria-expanded`. Their text belongs to the page whether they are open or not.
 */
export class PageFolds {
  /** Each panel, and the hidden wrappers around it, with the button that opens it */
  private readonly triggers = new Map<Element, Element>();
  private readonly panels = new Set<Element>();
  private readonly buttons = new Set<Element>();
  private readonly closedFoldCache = new Map<Element, boolean>();

  constructor(root: ParentNode) {
    for (const trigger of root.querySelectorAll('[aria-expanded]')) {
      const panels = findPanels(trigger);
      if (!panels) continue;
      this.buttons.add(trigger);
      for (const panel of panels) {
        this.panels.add(panel);
        this.triggers.set(panel, trigger);
        let wrapper = panel.parentElement;
        while (wrapper && !wrapper.contains(trigger) && !isVisibleElement(wrapper)) {
          this.triggers.set(wrapper, trigger);
          wrapper = wrapper.parentElement;
        }
      }
    }
  }

  get isEmpty(): boolean {
    return this.buttons.size === 0;
  }

  isPanel(el: Element): boolean {
    return this.panels.has(el);
  }

  isTrigger(el: Element): boolean {
    return this.buttons.has(el);
  }

  hasTrigger(el: Element): boolean {
    if (this.isEmpty) return false;
    return Array.from(el.querySelectorAll('[aria-expanded]')).some((child) => this.buttons.has(child));
  }

  /** Visible, or hidden only because the section around it is closed */
  isReadable(el: Element): boolean {
    return isVisibleElement(el) || this.isInClosedFold(el);
  }

  /** `aria-hidden` on a closed panel only says that it is closed */
  isAriaHidden(el: Element): boolean {
    let hidden = el.closest('[aria-hidden="true"]');
    while (hidden && this.triggers.has(hidden)) {
      hidden = hidden.parentElement?.closest('[aria-hidden="true"]') ?? null;
    }
    return hidden !== null;
  }

  /** Open every closed section around `target`. True when the page needs a moment to show it. */
  reveal(target: Element): boolean {
    const path: Element[] = [];
    for (let el: Element | null = target; el; el = el.parentElement) path.unshift(el);
    const clicked = new Set<Element>();
    for (const el of path) {
      const trigger = this.triggers.get(el);
      if (trigger?.getAttribute('aria-expanded') === 'false' && !clicked.has(trigger)) {
        const href = trigger.getAttribute('href');
        if (href && !href.startsWith('#')) continue;
        clicked.add(trigger);
        (trigger as HTMLElement).click();
      } else if (el.tagName === 'DETAILS') {
        if (el === target || !getSummary(el)?.contains(target)) (el as HTMLDetailsElement).open = true;
      } else if (isUntilFound(el)) {
        el.dispatchEvent(new Event('beforematch', { bubbles: true }));
        el.removeAttribute('hidden');
      }
    }
    return clicked.size > 0;
  }

  private isInClosedFold(el: Element): boolean {
    const known = this.closedFoldCache.get(el);
    if (known !== undefined) return known;
    const parent = el.parentElement;
    let result = false;
    if (parent) {
      const isFold =
        this.triggers.has(el) ||
        isUntilFound(el) ||
        (parent.tagName === 'DETAILS' && !(parent as HTMLDetailsElement).open && el.tagName !== 'SUMMARY');
      if (isFold) {
        result = !isVisibleElement(el) && this.isReadable(parent);
      } else if (!(el as HTMLElement).hidden && window.getComputedStyle(el).display !== 'none') {
        result = this.isInClosedFold(parent);
      }
    }
    this.closedFoldCache.set(el, result);
    return result;
  }
}
