/**
 * Minimal remark plugin that fixes CommonMark's CJK punctuation flanking limitation:
 * e.g. `一次**“清人机 + 找最后一名真人”的收尾拉力赛**：` fails standard CommonMark strong
 * parsing because `**` sits between a CJK word char and a Unicode punctuation char.
 *
 * Operates on mdast parent containers after remark-parse, naturally skipping `code` and
 * `inlineCode` nodes while preserving inline formatting and citation badges inside `strong`.
 */

interface MdastNode {
  type: string;
  value?: string;
  children?: MdastNode[];
}

const SKIP_NODE_TYPES = new Set([
  'code',
  'inlineCode',
  'html',
  'strong',
  'definition',
  'linkReference',
]);
const INLINE_DISALLOWED_IN_CROSS_BOLD = new Set(['break', 'html', 'code', 'paragraph', 'heading']);

/**
 * Find the next exact `**` delimiter (not part of `***` or longer star runs) starting at `from`.
 */
function findExactDoubleStar(text: string, from: number): number {
  let idx = text.indexOf('**', from);
  while (idx !== -1) {
    const prevIsStar = idx > 0 && text.charCodeAt(idx - 1) === 42;
    const nextIsStar = idx + 2 < text.length && text.charCodeAt(idx + 2) === 42;
    if (!prevIsStar && !nextIsStar) {
      return idx;
    }
    // Skip past the entire star run
    let runEnd = idx + 2;
    while (runEnd < text.length && text.charCodeAt(runEnd) === 42) runEnd++;
    idx = text.indexOf('**', runEnd);
  }
  return -1;
}

function splitTextNodeByBold(value: string): MdastNode[] | null {
  if (!value.includes('**')) return null;

  const out: MdastNode[] = [];
  let cursor = 0;
  let searchFrom = 0;

  while (searchFrom < value.length) {
    const open = findExactDoubleStar(value, searchFrom);
    if (open === -1) break;

    // Opening `**` must not be followed by whitespace or newline (avoids matching `2 ** 3`)
    const afterOpenChar = value[open + 2];
    if (!afterOpenChar || /\s/.test(afterOpenChar)) {
      searchFrom = open + 2;
      continue;
    }

    // Find closing `**` on the same line that is not preceded by whitespace
    const lineEnd = value.indexOf('\n', open + 2);
    const limit = lineEnd === -1 ? value.length : lineEnd;
    let closeSearch = open + 2;
    let close = -1;
    while (closeSearch < limit) {
      const cand = findExactDoubleStar(value, closeSearch);
      if (cand === -1 || cand >= limit) break;
      const beforeCloseChar = value[cand - 1];
      if (cand > open + 2 && beforeCloseChar && !/\s/.test(beforeCloseChar)) {
        close = cand;
        break;
      }
      closeSearch = cand + 2;
    }

    if (close === -1) {
      searchFrom = open + 2;
      continue;
    }

    if (open > cursor) {
      out.push({ type: 'text', value: value.slice(cursor, open) });
    }
    out.push({
      type: 'strong',
      children: [{ type: 'text', value: value.slice(open + 2, close) }],
    });
    cursor = close + 2;
    searchFrom = cursor;
  }

  if (out.length === 0) return null;
  if (cursor < value.length) {
    out.push({ type: 'text', value: value.slice(cursor) });
  }
  return out;
}

/**
 * Stitch bold delimiters split across sibling inline nodes (e.g. `**“文字”[link](url)**`
 * where opening `**` and closing `**` land in different `text` siblings).
 * Iterative to stay O(n) without deep recursion, and guards against whitespace/newlines.
 */
function stitchCrossNodeBold(children: MdastNode[]): MdastNode[] {
  const queue = children.slice();
  const result: MdastNode[] = [];
  let i = 0;

  while (i < queue.length) {
    const node = queue[i];
    if (node.type !== 'text' || typeof node.value !== 'string' || !node.value.includes('**')) {
      result.push(node);
      i++;
      continue;
    }

    const openPos = findExactDoubleStar(node.value, 0);
    if (openPos === -1) {
      result.push(node);
      i++;
      continue;
    }

    const afterOpen = node.value.slice(openPos + 2);
    // Reject `** ` (space after opener) or newline before closing sibling
    if ((afterOpen.length > 0 && /^\s/.test(afterOpen)) || afterOpen.includes('\n')) {
      result.push(node);
      i++;
      continue;
    }

    let closeNodeIdx = -1;
    let closePos = -1;
    for (let j = i + 1; j < queue.length; j++) {
      const sib = queue[j];
      if (INLINE_DISALLOWED_IN_CROSS_BOLD.has(sib.type)) break;
      if (sib.type === 'text' && typeof sib.value === 'string') {
        const nlPos = sib.value.indexOf('\n');
        const pos = findExactDoubleStar(sib.value, 0);
        if (pos !== -1 && (nlPos === -1 || pos < nlPos)) {
          const beforeClose = sib.value.slice(0, pos);
          // Reject ` **` (space directly before closer) unless closer follows an inline element
          if (beforeClose.length === 0 || !/\s$/.test(beforeClose)) {
            closeNodeIdx = j;
            closePos = pos;
            break;
          }
        }
        if (nlPos !== -1) break;
      }
    }

    if (closeNodeIdx === -1) {
      result.push(node);
      i++;
      continue;
    }

    const beforeOpen = node.value.slice(0, openPos);
    const closeText = queue[closeNodeIdx].value || '';
    const beforeClose = closeText.slice(0, closePos);
    const afterClose = closeText.slice(closePos + 2);

    if (beforeOpen) {
      result.push({ type: 'text', value: beforeOpen });
    }

    const strongChildren: MdastNode[] = [];
    if (afterOpen) strongChildren.push({ type: 'text', value: afterOpen });
    for (let k = i + 1; k < closeNodeIdx; k++) {
      strongChildren.push(queue[k]);
    }
    if (beforeClose) strongChildren.push({ type: 'text', value: beforeClose });

    if (strongChildren.length > 0) {
      result.push({ type: 'strong', children: strongChildren });
    }

    if (afterClose) {
      // Mutate current close slot to process remaining text iteratively
      queue[closeNodeIdx] = { type: 'text', value: afterClose };
      i = closeNodeIdx;
    } else {
      i = closeNodeIdx + 1;
    }
  }

  return result;
}

function walk(node: MdastNode): void {
  if (!node || SKIP_NODE_TYPES.has(node.type) || !Array.isArray(node.children)) return;

  // Step 1: Resolve intra-node **...** pairs inside each text child
  const expanded: MdastNode[] = [];
  for (const child of node.children) {
    if (child.type === 'text' && typeof child.value === 'string') {
      const parts = splitTextNodeByBold(child.value);
      if (parts) {
        expanded.push(...parts);
        continue;
      }
    }
    expanded.push(child);
  }

  // Step 2: Resolve cross-node **...** pairs split around inline elements
  node.children = stitchCrossNodeBold(expanded);

  // Step 3: Recurse into child containers
  for (const child of node.children) {
    walk(child);
  }
}

export function remarkCjkEmphasis() {
  return (tree: MdastNode) => {
    walk(tree);
  };
}
