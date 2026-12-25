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
const CJK_URL_STOP_PUNCT = '[，。！？；：、（）【】《》「」『』“”‘’〈〉〔〕—…·｜￥]';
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

const RE_LINE_OR_DELIMITER = /\n|\\.|(?:https?:\/\/|www\.)[^\s*]+|\*+|~{2,}/g;
const RE_CJK_CHAR = new RegExp(CJK_CHAR);
const RE_WIDE_PUNCT = /[^\x00-\x7f]/;
const RE_PUNCT = /[\p{P}\p{S}]/u;
const RE_ASCII_OPEN = /[($\[#@"+`-]/;
const RE_ASCII_CLOSE = /[)\]%+#!?"`]/;

const isWidePunct = (ch: string) => RE_WIDE_PUNCT.test(ch) && RE_PUNCT.test(ch);

// Preserve fenced code blocks, inline code spans, Markdown link/image destinations `](...)`, and `<https://...>`
const PRESERVE_TOKEN_RE =
  /(^|\n)([ \t]*)(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:\n[ \t]*\3[ \t]*(?=\n|$)|$)|(`+)(?:[^\n`]|(?<!`)\n(?!`))*?\4|\]\((?:[^()\n]|\([^()\n]*\))*\)|<https?:\/\/[^>\s]+>/g;

/**
 * CommonMark decides by the neighbouring characters whether `**` opens or closes, which fails next to
 * CJK punctuation. The order within the line tells which one it is, and the sentinel (a space for the
 * parser) goes on the outer side: `重点**（说明）` closes, `说**“你好”` opens.
 * `open` holds the delimiters of the current line that are not closed yet.
 */
function separateDelimiters(text: string, before: string, after: string, open: string[]): string {
  return text.replace(RE_LINE_OR_DELIMITER, (token, offset: number) => {
    if (token === '\n') {
      open.length = 0;
      return token;
    }
    if (!/^(?:\*{1,3}|~~)$/.test(token)) return token;

    const prev = text[offset - 1] ?? before;
    const next = text[offset + token.length] ?? after;
    const afterSpace = !prev || /\s/.test(prev);
    const beforeSpace = !next || /\s/.test(next);
    const isDouble = token.length > 1;

    let openIdx = open.lastIndexOf(token);
    // `***` can close or be closed by `**` and `*` one after the other
    if (openIdx < 0 && token[0] === '*') openIdx = token === '***' ? 0 : open.lastIndexOf('***');
    if (openIdx >= 0 && openIdx < open.length && !afterSpace) {
      const rest = open[openIdx].slice(token.length);
      open.length = openIdx;
      if (rest) open.push(rest);
      const needsSpace =
        !beforeSpace &&
        (isWidePunct(prev) || (isDouble && RE_ASCII_CLOSE.test(prev) && RE_CJK_CHAR.test(next)));
      return needsSpace ? token + CJK_SENTINEL : token;
    }
    if (beforeSpace) return token;
    open.push(token);
    const needsSpace =
      !afterSpace &&
      (isWidePunct(next) || (isDouble && RE_ASCII_OPEN.test(next) && RE_CJK_CHAR.test(prev)));
    return needsSpace ? CJK_SENTINEL + token : token;
  });
}

function transformPlainChunk(
  text: string,
  allowSentinel: boolean,
  before: string,
  after: string,
  open: string[],
): string {
  let s = text;

  if (allowSentinel) {
    // 1. Stop GFM bare autolinks before CJK punctuation or CJK text right after bare TLD
    s = s.replace(RE_AUTOLINK_CJK_PUNCT, `$1${CJK_SENTINEL}`);
    s = s.replace(RE_AUTOLINK_TLD_CJK, `$1${CJK_SENTINEL}`);
  }

  // 2. Escape intraword single `*` between ASCII alphanumerics (e.g. `1920*1080`, `2*3 + 4*5`)
  s = s.replace(RE_INTRAWORD_ASTERISK, (full, url: string | undefined) => (url ? full : '\\*'));

  // 3. Disambiguate emphasis & strikethrough delimiters next to CJK punctuation
  return allowSentinel ? separateDelimiters(s, before, after, open) : s;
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
  const open: string[] = [];
  const transform = (start: number, end: number) =>
    transformPlainChunk(md.slice(start, end), allowSentinel, md[start - 1] ?? '', md[end] ?? '', open);

  while ((match = PRESERVE_TOKEN_RE.exec(md)) !== null) {
    if (match.index > last) {
      out += transform(last, match.index);
    }
    out += match[0];
    if (match[0].includes('\n')) open.length = 0;
    last = match.index + match[0].length;
  }

  if (last < md.length) {
    out += transform(last, md.length);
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
