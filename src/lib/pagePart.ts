/** The part of the page to summarize: the last selection, or the block the user clicked */
export interface PagePart {
  range: Range;
  /** Its text as shown on the page */
  text: string;
}

let current: PagePart | null = null;

export function setPagePart(part: PagePart) {
  current = part;
}

/** Null when the page has replaced the part since */
export function getPagePart(): PagePart | null {
  return current?.range.startContainer.isConnected && !current.range.collapsed ? current : null;
}
