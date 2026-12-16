/**
 * CJK Markdown compatibility helpers + remark plugin:
 * 1. `preprocessMarkdownForCjk` fixes four CommonMark/GFM pitfalls before parsing (while skipping
 *    fenced code blocks, inline code spans, Markdown link destinations, and angle-bracket links):
 *    - Prevents GFM autolink literals from swallowing trailing CJK punctuation or text after a TLD
 *      (e.g. `https://example.com，继续` -> link stops before `，`).
 *    - Escapes intraword single `*` between ASCII alphanumerics so `1920*1080` or `2*3 + 4*5` are
 *      not misparsed as `<em>`.
 *    - Inserts a temporary Unicode whitespace sentinel (`\u205F`) at CJK/symbol punctuation
 *      boundaries around `***`, `**`, `*`, and `~~` so CommonMark flanking rules pair them cleanly
 *      without failing or inverting across multiple adjacent phrases (e.g. `**“A”**、**“B”**`).
 * 2. `remarkCjkEmphasis` strips the sentinel from all parsed mdast text nodes (leaving zero
 *    invisible characters in rendered DOM) and keeps the mdast bold fallback for the rare case
 *    where raw input already contained `\u205F`.
 */

const CJK_SENTINEL = '\u205f';

const CJK_CHAR = '[\u3400-\u9fff\uf900-\ufaff\u3040-\u30ff\uac00-\ud7af]';
const CJK_OPEN_PUNCT = '[“‘（【《「『〈〔]';
const CJK_CLOSE_PUNCT = '[”’）】》」』〉〕。！？]';
const CJK_URL_STOP_PUNCT = '[，。！？；：、（）【】《》「」『』“”‘’〈〉〔〕—…·｜￥]';
const ASCII_OPEN_PUNCT = '[($\\[#@"+-]';
const ASCII_CLOSE_PUNCT = '[)\\]%+#!?"]';

const RE_AUTOLINK_CJK_PUNCT = new RegExp(
  `((?:https?:\\/\\/|www\\.)[^\\s<>"'\`]+?)(?=${CJK_URL_STOP_PUNCT})`,
  'g',
);
const RE_AUTOLINK_TLD_CJK = new RegExp(
  `((?:https?:\\/\\/|www\\.)[A-Za-z0-9.-]+\\.(?:com|cn|net|org|io|ai|dev|app|gov|edu|me|co|tv|cc|gg|xyz|top|vip|site|info|uk|jp|de|fr|kr|hk|tw))(?=${CJK_CHAR})`,
  'gi',
);
const RE_INTRAWORD_ASTERISK =
  /(https?:\/\/[^\s]+|www\.[^\s]+)|(?<![\\*])(?<=[0-9A-Za-z])\*(?=[0-9A-Za-z])(?!\*)/g;
const RE_URL_OR_NON_URL = /(https?:\/\/[^\s]+|www\.[^\s]+)|((?:(?!https?:\/\/|www\.)[^\s])+)/g;

const RE_CJK_OPEN = new RegExp(`(?<!\\\\)(?<=[^\\s*~])(\\*{1,3}|~~)(?=${CJK_OPEN_PUNCT})`, 'g');
const RE_CJK_CLOSE = new RegExp(`(?<=${CJK_CLOSE_PUNCT})(\\*{1,3}|~~)(?=[^\\s*~])`, 'g');
const RE_ASCII_OPEN_BY_CJK = new RegExp(
  `(?<!\\\\)(?<=${CJK_CHAR})(\\*{2,3}|~~)(?=${ASCII_OPEN_PUNCT})`,
  'g',
);
const RE_ASCII_CLOSE_BY_CJK = new RegExp(
  `(?<=${ASCII_CLOSE_PUNCT})(\\*{2,3}|~~)(?=${CJK_CHAR})`,
  'g',
);

// Preserve fenced code blocks, inline code spans, Markdown link/image destinations `](...)`, and `<https://...>`
const PRESERVE_TOKEN_RE =
  /(^|\n)([ \t]*)(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:\n[ \t]*\3[ \t]*(?=\n|$)|$)|(`+)(?:[^\n`]|(?<!`)\n(?!`))*?\4|\]\((?:[^()\n]|\([^()\n]*\))*\)|<https?:\/\/[^>\s]+>/g;

function transformPlainChunk(text: string, allowSentinel: boolean): string {
  let s = text;

  if (allowSentinel) {
    // 1. Stop GFM bare autolinks before CJK punctuation or CJK text right after bare TLD
    s = s.replace(RE_AUTOLINK_CJK_PUNCT, `$1${CJK_SENTINEL}`);
    s = s.replace(RE_AUTOLINK_TLD_CJK, `$1${CJK_SENTINEL}`);
  }

  // 2. Escape intraword single `*` between ASCII alphanumerics (e.g. `1920*1080`, `2*3 + 4*5`)
  s = s.replace(RE_INTRAWORD_ASTERISK, (full, url: string | undefined) => (url ? full : '\\*'));

  if (allowSentinel) {
    // 3. Disambiguate CJK/symbol-adjacent emphasis & strikethrough delimiters without touching URLs
    s = s.replace(RE_URL_OR_NON_URL, (full, url: string | undefined) => {
      if (url) return full;
      return full
        .replace(RE_CJK_OPEN, `${CJK_SENTINEL}$1`)
        .replace(RE_CJK_CLOSE, `$1${CJK_SENTINEL}`)
        .replace(RE_ASCII_OPEN_BY_CJK, `${CJK_SENTINEL}$1`)
        .replace(RE_ASCII_CLOSE_BY_CJK, `$1${CJK_SENTINEL}`);
    });
  }

  return s;
}

/**
 * Preprocess Markdown text before handing it to `react-markdown`.
 * Safe during streaming (handles unclosed trailing code fences) and leaves code/URLs untouched.
 */
export function preprocessMarkdownForCjk(md: string): string {
  if (!md) return md;
  const allowSentinel = !md.includes(CJK_SENTINEL);

  PRESERVE_TOKEN_RE.lastIndex = 0;
  let out = '';
  let last = 0;
  let match: RegExpExecArray | null;

  while ((match = PRESERVE_TOKEN_RE.exec(md)) !== null) {
    if (match.index > last) {
      out += transformPlainChunk(md.slice(last, match.index), allowSentinel);
    }
    out += match[0];
    last = match.index + match[0].length;
  }

  if (last < md.length) {
    out += transformPlainChunk(md.slice(last), allowSentinel);
  }

  return out;
}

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

function stripSentinel(node: MdastNode): void {
  if (!node || node.type === 'code' || node.type === 'inlineCode') return;
  if (node.type === 'text' && typeof node.value === 'string' && node.value.includes(CJK_SENTINEL)) {
    node.value = node.value.replaceAll(CJK_SENTINEL, '');
  }
  if (Array.isArray(node.children)) {
    for (const child of node.children) {
      stripSentinel(child);
    }
  }
}

export function remarkCjkEmphasis() {
  return (tree: MdastNode) => {
    stripSentinel(tree);
    walk(tree);
  };
}
