import type {
  ChatMessage,
  PageContext,
  TelegraphNode,
  TelegraphNodeElement,
  TelegraphPublishRequest,
  TelegraphPublishResult,
  WebSearchSource,
} from '../types';
import {
  CIRREL_GITHUB_URL,
  getStorePromoTarget,
} from './browserEnv';
import { parseTimestampToSeconds } from './extractors/common';
import { hasIntelligentUIBlocks, parseMessageSegments, segmentsToCleanMarkdown } from './iui';
import { rt } from './locale';
import { extractFollowUps } from './prompts';
import { splitQuote } from './quote';
import { hasVideoFrameMarkers, stripVideoFramesToMarkdown } from './videoKeyframes';
import { extractDomain, mergeWebSources, sanitizeHttpUrl } from './webSearchRouting';

const TELEGRAPH_API_BASE = 'https://api.telegra.ph';
const TELEGRAPH_TIMEOUT_MS = 18_000;
/** Official Telegraph content limit is 64 KB (UTF-8 JSON bytes); leave headroom for truncation note. */
const TELEGRAPH_MAX_CONTENT_BYTES = 60_000;

export { CIRREL_GITHUB_URL };

const utf8Encoder = new TextEncoder();

function measureUtf8Bytes(str: string): number {
  return utf8Encoder.encode(str).length;
}

/**
 * Build a compact ASCII slug for video summaries (Bilibili BV/av ID or YouTube `yt-<id>`)
 * so Telegra.ph generates a clean short URL instead of a long percent-encoded CJK path.
 */
export function buildTelegraphSlugTitle(page: PageContext | null): string | undefined {
  if (!page || page.contentType !== 'video' || !page.video?.videoId) return undefined;
  const rawId = page.video.videoId.trim().replace(/[^A-Za-z0-9_-]+/g, '');
  if (!rawId) return undefined;

  if (page.video.platform === 'bilibili') {
    const partMatch = page.video.partLabel?.match(/^P(\d+)\b/i);
    const partSuffix = partMatch && Number(partMatch[1]) > 1 ? `-P${partMatch[1]}` : '';
    return `${rawId}${partSuffix}`;
  }
  if (page.video.platform === 'youtube') {
    return `yt-${rawId}`;
  }
  return undefined;
}

/**
 * Build a direct jump URL pointing to a specific timestamp (in seconds) of the current video.
 * Supports YouTube (watch / youtu.be / shorts) and Bilibili (preserving multi-part `p` param).
 */
export function buildVideoTimestampUrl(page: PageContext | null, seconds: number): string | null {
  if (!page || page.contentType !== 'video' || !page.video) return null;
  const sec = Math.max(0, Math.floor(seconds));
  const safeBase = sanitizeHttpUrl(page.url);

  if (page.video.platform === 'youtube') {
    if (page.video.videoId) {
      return `https://www.youtube.com/watch?v=${encodeURIComponent(page.video.videoId)}&t=${sec}s`;
    }
    if (!safeBase) return null;
    try {
      const u = new URL(safeBase);
      u.searchParams.delete('time_continue');
      u.searchParams.set('t', `${sec}s`);
      u.hash = '';
      return u.toString();
    } catch {
      return null;
    }
  }

  if (page.video.platform === 'bilibili') {
    if (safeBase) {
      try {
        const u = new URL(safeBase);
        const part = u.searchParams.get('p');
        const clean = new URL(`${u.origin}${u.pathname}`);
        if (part && /^\d+$/.test(part)) clean.searchParams.set('p', part);
        clean.searchParams.set('t', String(sec));
        return clean.toString();
      } catch {
        // fallback below
      }
    }
    if (page.video.videoId) {
      return `https://www.bilibili.com/video/${encodeURIComponent(page.video.videoId)}?t=${sec}`;
    }
  }

  return null;
}

/** Normalize raw assistant message markdown: flatten Intelligent UI cards, strip frame/followup markers. */
function normalizeAssistantMarkdown(raw: string): string {
  const { cleanText } = extractFollowUps(raw);
  let md = cleanText;
  const segments = parseMessageSegments(md);
  if (hasIntelligentUIBlocks(segments)) {
    md = segmentsToCleanMarkdown(segments);
  }
  if (hasVideoFrameMarkers(md)) {
    md = stripVideoFramesToMarkdown(md);
  }
  return md.trim();
}

/** Remove standalone numeric paragraph citations like [1], [2, 3], [1][2] that only work inside the extension. */
function stripNumericCitations(text: string): string {
  // Never strip markdown link labels `[1](url)` or video timestamps `[02:15]`
  return text
    .replace(/(?<!\\)\[(\d+(?:\s*[,，、-]\s*\d+)*)\](?!\()/g, '')
    .replace(/[ \t]{2,}/g, ' ');
}

interface InlineConvertContext {
  pageContext: PageContext | null;
  isVideo: boolean;
  insideLink?: boolean;
}

/**
 * Parse inline Markdown (code, links, bold, italic, strikethrough, video timestamps)
 * into Telegraph inline Node[].
 */
function parseInlineMarkdown(text: string, ctx: InlineConvertContext): TelegraphNode[] {
  const nodes: TelegraphNode[] = [];
  let buf = '';

  const flushBuf = () => {
    if (!buf) return;
    const cleaned = stripNumericCitations(buf);
    if (cleaned) nodes.push(cleaned);
    buf = '';
  };

  let i = 0;
  const len = text.length;

  while (i < len) {
    // 1. Inline code: `...` (preserve brackets like arr[0] untouched)
    if (text[i] === '`') {
      const end = text.indexOf('`', i + 1);
      if (end > i + 1) {
        flushBuf();
        nodes.push({ tag: 'code', children: [text.slice(i + 1, end)] });
        i = end + 1;
        continue;
      }
    }

    // 2. Markdown link: [label](url) (also handle ![alt](url) -> link fallback; never nest <a> inside <a>)
    if (!ctx.insideLink && (text[i] === '[' || (text[i] === '!' && text[i + 1] === '['))) {
      const isImg = text[i] === '!';
      const bracketStart = isImg ? i + 1 : i;
      const bracketEnd = text.indexOf(']', bracketStart + 1);
      if (bracketEnd !== -1 && text[bracketEnd + 1] === '(') {
        let depth = 1;
        let p = bracketEnd + 2;
        while (p < len && depth > 0) {
          if (text[p] === '(') depth++;
          else if (text[p] === ')') depth--;
          p++;
        }
        if (depth === 0) {
          const labelRaw = text.slice(bracketStart + 1, bracketEnd);
          const urlRaw = text.slice(bracketEnd + 2, p - 1).trim();
          const safeUrl = sanitizeHttpUrl(urlRaw);
          if (safeUrl) {
            flushBuf();
            const labelNodes = parseInlineMarkdown(labelRaw || extractDomain(safeUrl), {
              ...ctx,
              insideLink: true,
            });
            nodes.push({
              tag: 'a',
              attrs: { href: safeUrl },
              children: labelNodes.length > 0 ? labelNodes : [extractDomain(safeUrl)],
            });
            i = p;
            continue;
          }
        }
      }

      // 3. Video timestamp bracket: [02:15] or [1:02:15] -> clickable jump link
      if (!isImg && ctx.isVideo && bracketEnd > bracketStart + 1 && bracketEnd - bracketStart <= 12) {
        const inside = text.slice(bracketStart + 1, bracketEnd).trim();
        if (/^\d{1,2}:\d{2}(?::\d{2})?$/.test(inside)) {
          const sec = parseTimestampToSeconds(inside);
          if (sec !== null) {
            const href = buildVideoTimestampUrl(ctx.pageContext, sec);
            if (href) {
              flushBuf();
              nodes.push({
                tag: 'a',
                attrs: { href },
                children: [`▶ ${inside}`],
              });
              i = bracketEnd + 1;
              continue;
            }
          }
        }
      }
    }

    // 3b. Video timestamp in parentheses: (02:15) or （02:15） -> clickable jump link
    if (!ctx.insideLink && ctx.isVideo && (text[i] === '(' || text[i] === '（')) {
      const closeChar = text[i] === '(' ? ')' : '）';
      const closeIdx = text.indexOf(closeChar, i + 1);
      if (closeIdx > i + 1 && closeIdx - i <= 12) {
        const inside = text.slice(i + 1, closeIdx).trim();
        if (/^\d{1,2}:\d{2}(?::\d{2})?$/.test(inside)) {
          const sec = parseTimestampToSeconds(inside);
          if (sec !== null) {
            const href = buildVideoTimestampUrl(ctx.pageContext, sec);
            if (href) {
              flushBuf();
              nodes.push({
                tag: 'a',
                attrs: { href },
                children: [`▶ ${inside}`],
              });
              i = closeIdx + 1;
              continue;
            }
          }
        }
      }
    }

    // 4a. Bold + Italic: ***...***
    if (text[i] === '*' && text[i + 1] === '*' && text[i + 2] === '*' && text[i + 3] !== '*') {
      let searchFrom = i + 3;
      let end = -1;
      while (searchFrom < len) {
        const cand = text.indexOf('***', searchFrom);
        if (cand === -1) break;
        if (text[cand - 1] !== '*' && text[cand + 3] !== '*') {
          end = cand;
          break;
        }
        searchFrom = cand + 3;
      }
      if (end > i + 3) {
        const inner = text.slice(i + 3, end);
        if (!inner.includes('\n') && inner.length > 0 && !/^\s|\s$/.test(inner)) {
          flushBuf();
          nodes.push({
            tag: 'strong',
            children: [{ tag: 'em', children: parseInlineMarkdown(inner, ctx) }],
          });
          i = end + 3;
          continue;
        }
      }
    }

    // 4b. Bold: **...** (handles CJK punctuation adjacency cleanly while avoiding `2 ** 3`)
    if (text[i] === '*' && text[i + 1] === '*' && text[i + 2] !== '*') {
      let searchFrom = i + 2;
      let end = -1;
      while (searchFrom < len) {
        const cand = text.indexOf('**', searchFrom);
        if (cand === -1) break;
        if (text[cand - 1] !== '*' && text[cand + 2] !== '*') {
          end = cand;
          break;
        }
        searchFrom = cand + 2;
      }
      if (end > i + 2) {
        const inner = text.slice(i + 2, end);
        if (!inner.includes('\n') && inner.length > 0 && !/^\s|\s$/.test(inner)) {
          flushBuf();
          nodes.push({ tag: 'strong', children: parseInlineMarkdown(inner, ctx) });
          i = end + 2;
          continue;
        }
      }
    }

    // 5. Strikethrough: ~~...~~
    if (text[i] === '~' && text[i + 1] === '~') {
      const end = text.indexOf('~~', i + 2);
      if (end > i + 2) {
        const inner = text.slice(i + 2, end);
        if (!inner.includes('\n') && inner.trim().length > 0) {
          flushBuf();
          nodes.push({ tag: 's', children: parseInlineMarkdown(inner, ctx) });
          i = end + 2;
          continue;
        }
      }
    }

    // 6. Italic: *...* (skip intraword ASCII multiplication like `1920*1080` or `2*3 + 4*5`)
    if (text[i] === '*' && text[i + 1] !== '*' && text[i + 1] !== ' ' && text[i + 1] !== '\n') {
      const isIntrawordOpen =
        i > 0 && /[0-9A-Za-z]/.test(text[i - 1]) && i + 1 < len && /[0-9A-Za-z]/.test(text[i + 1]);
      if (!isIntrawordOpen) {
        let searchFrom = i + 1;
        let end = -1;
        while (searchFrom < len) {
          const cand = text.indexOf('*', searchFrom);
          if (cand === -1) break;
          // Skip `**` runs and intraword `*` between ASCII alphanumerics
          if (text[cand + 1] === '*') {
            let runEnd = cand + 2;
            while (runEnd < len && text[runEnd] === '*') runEnd++;
            searchFrom = runEnd;
            continue;
          }
          const isIntrawordClose =
            /[0-9A-Za-z]/.test(text[cand - 1] ?? '') && /[0-9A-Za-z]/.test(text[cand + 1] ?? '');
          if (isIntrawordClose) {
            searchFrom = cand + 1;
            continue;
          }
          if (cand > i + 1 && text[cand - 1] !== ' ' && text[cand - 1] !== '\n') {
            end = cand;
            break;
          }
          searchFrom = cand + 1;
        }
        if (end > i + 1) {
          const inner = text.slice(i + 1, end);
          if (!inner.includes('\n') && inner.trim().length > 0) {
            flushBuf();
            nodes.push({ tag: 'em', children: parseInlineMarkdown(inner, ctx) });
            i = end + 1;
            continue;
          }
        }
      }
    }

    buf += text[i];
    i++;
  }

  flushBuf();
  return nodes;
}

function isTableSeparatorLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|') || !trimmed.includes('-')) return false;
  const cells = trimmed
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());
  return cells.length >= 2 && cells.every((c) => /^:?-{2,}:?$/.test(c));
}

function splitTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());
}

/**
 * Convert a Markdown document into Telegraph API Node[] (only using Telegraph's allowed tag set).
 */
export function markdownToTelegraphNodes(
  markdown: string,
  pageContext: PageContext | null,
): TelegraphNode[] {
  const ctx: InlineConvertContext = {
    pageContext,
    isVideo: Boolean(pageContext?.contentType === 'video' && pageContext.video),
  };

  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const nodes: TelegraphNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Fenced code block
    if (/^```/.test(trimmed)) {
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !/^```\s*$/.test(lines[i].trim())) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++; // skip closing fence
      nodes.push({
        tag: 'pre',
        children: [{ tag: 'code', children: [codeLines.join('\n')] }],
      });
      continue;
    }

    // Horizontal rule
    if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      nodes.push({ tag: 'hr' });
      i++;
      continue;
    }

    // Heading (# .. ###### -> h3 / h4)
    const headingMatch = /^(#{1,6})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const tag = level <= 3 ? 'h3' : 'h4';
      const children = parseInlineMarkdown(headingMatch[2].replace(/\s+#+\s*$/, '').trim(), ctx);
      if (children.length > 0) {
        nodes.push({ tag, children });
      }
      i++;
      continue;
    }

    // Blockquote
    if (/^>\s?/.test(trimmed)) {
      const quoteLines: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i].trim())) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      const children: TelegraphNode[] = [];
      quoteLines.forEach((ql, idx) => {
        if (idx > 0) children.push({ tag: 'br' });
        children.push(...parseInlineMarkdown(ql, ctx));
      });
      if (children.length > 0) {
        nodes.push({ tag: 'blockquote', children });
      }
      continue;
    }

    // Markdown table -> Telegraph doesn't support <table>, convert to crisp bulleted rows
    if (
      trimmed.includes('|') &&
      i + 1 < lines.length &&
      isTableSeparatorLine(lines[i + 1])
    ) {
      const headers = splitTableRow(line);
      i += 2;
      const items: TelegraphNodeElement[] = [];
      while (i < lines.length && lines[i].trim().includes('|') && !/^\s*$/.test(lines[i])) {
        const cells = splitTableRow(lines[i]);
        const rowChildren: TelegraphNode[] = [];
        cells.forEach((cell, cIdx) => {
          const val = cell.trim();
          if (!val) return;
          if (rowChildren.length > 0) rowChildren.push(' · ');
          const header = headers[cIdx]?.trim();
          if (header) {
            rowChildren.push({ tag: 'strong', children: [`${header}：`] });
          }
          rowChildren.push(...parseInlineMarkdown(val, ctx));
        });
        if (rowChildren.length > 0) {
          items.push({ tag: 'li', children: rowChildren });
        }
        i++;
      }
      if (items.length > 0) {
        nodes.push({ tag: 'ul', children: items });
      }
      continue;
    }

    // Unordered list
    if (/^[-*+]\s+/.test(trimmed)) {
      const items: TelegraphNodeElement[] = [];
      while (i < lines.length) {
        const cur = lines[i];
        const curTrim = cur.trim();
        if (!curTrim) break;
        const m = /^(\s*)[-*+]\s+(.+)$/.exec(cur);
        if (!m) break;
        const indent = m[1].length;
        const itemChildren = parseInlineMarkdown(m[2].trim(), ctx);
        if (indent >= 2 && items.length > 0) {
          // Sub-bullet attached cleanly under previous list item
          const prev = items[items.length - 1];
          prev.children = [
            ...(prev.children || []),
            { tag: 'br' },
            '◦ ',
            ...itemChildren,
          ];
        } else {
          items.push({ tag: 'li', children: itemChildren });
        }
        i++;
      }
      if (items.length > 0) {
        nodes.push({ tag: 'ul', children: items });
      }
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: TelegraphNodeElement[] = [];
      while (i < lines.length) {
        const cur = lines[i];
        const curTrim = cur.trim();
        if (!curTrim) break;
        const m = /^\s*\d+\.\s+(.+)$/.exec(cur);
        if (!m) break;
        items.push({ tag: 'li', children: parseInlineMarkdown(m[1].trim(), ctx) });
        i++;
      }
      if (items.length > 0) {
        nodes.push({ tag: 'ol', children: items });
      }
      continue;
    }

    // Regular paragraph (merge consecutive plain lines)
    const paraLines: string[] = [trimmed];
    i++;
    while (i < lines.length) {
      const nextTrim = lines[i].trim();
      if (
        !nextTrim ||
        /^```/.test(nextTrim) ||
        /^(?:-{3,}|\*{3,}|_{3,})$/.test(nextTrim) ||
        /^#{1,6}\s+/.test(nextTrim) ||
        /^>\s?/.test(nextTrim) ||
        /^[-*+]\s+/.test(nextTrim) ||
        /^\d+\.\s+/.test(nextTrim) ||
        (nextTrim.includes('|') && i + 1 < lines.length && isTableSeparatorLine(lines[i + 1]))
      ) {
        break;
      }
      paraLines.push(nextTrim);
      i++;
    }
    const paraChildren = parseInlineMarkdown(paraLines.join(' '), ctx);
    if (paraChildren.length > 0) {
      nodes.push({ tag: 'p', children: paraChildren });
    }
  }

  return nodes;
}

function buildSourceHeaderNode(pageContext: PageContext | null, isZh: boolean): TelegraphNode | null {
  if (!pageContext || pageContext.restricted) return null;
  const safeUrl = sanitizeHttpUrl(pageContext.url);
  if (!safeUrl) return null;

  const title = (pageContext.title || '').trim() || extractDomain(safeUrl);
  const children: TelegraphNode[] = [
    isZh ? '原文来源：' : 'Source: ',
    { tag: 'a', attrs: { href: safeUrl }, children: [title] },
  ];
  if (pageContext.contentType === 'video' && pageContext.video?.author) {
    children.push(` · ${pageContext.video.author}`);
  }
  return { tag: 'aside', children };
}

function buildWebSourcesNodes(sources: WebSearchSource[], isZh: boolean): TelegraphNode[] {
  if (sources.length === 0) return [];
  const items: TelegraphNodeElement[] = [];
  for (const src of sources) {
    const safeUrl = sanitizeHttpUrl(src.url);
    if (!safeUrl) continue;
    const label = (src.title || '').trim() || extractDomain(safeUrl);
    const meta = src.siteName && src.siteName !== label ? ` (${src.siteName})` : '';
    items.push({
      tag: 'li',
      children: [
        { tag: 'a', attrs: { href: safeUrl }, children: [label] },
        ...(meta ? [meta] : []),
      ],
    });
  }
  if (items.length === 0) return [];
  return [
    { tag: 'hr' },
    { tag: 'h4', children: [isZh ? '联网参考来源' : 'Web References'] },
    { tag: 'ul', children: items },
  ];
}

function buildCirrelPromoFooterNodes(isZh: boolean): TelegraphNode[] {
  const promo = getStorePromoTarget(isZh);
  const storeSegment: TelegraphNode[] =
    promo.secondaryLabel && promo.secondaryUrl
      ? [
          { tag: 'a', attrs: { href: promo.secondaryUrl }, children: [promo.secondaryLabel] },
          ' · ',
        ]
      : [];
  return [
    { tag: 'hr' },
    {
      tag: 'aside',
      children: isZh
        ? [
            '✦ 由 ',
            { tag: 'a', attrs: { href: promo.primaryUrl }, children: ['Cirrel（轻萃）'] },
            ' AI 网页总结助手生成 · ',
            ...storeSegment,
            { tag: 'a', attrs: { href: CIRREL_GITHUB_URL }, children: ['GitHub'] },
          ]
        : [
            '✦ Summarized with ',
            { tag: 'a', attrs: { href: promo.primaryUrl }, children: ['Cirrel'] },
            ' AI Reading Companion · ',
            ...storeSegment,
            { tag: 'a', attrs: { href: CIRREL_GITHUB_URL }, children: ['GitHub'] },
          ],
    },
  ];
}

function enforceTelegraphSizeLimit(
  bodyNodes: TelegraphNode[],
  footerNodes: TelegraphNode[],
  isZh: boolean,
): TelegraphNode[] {
  const combined = [...bodyNodes, ...footerNodes];
  if (measureUtf8Bytes(JSON.stringify(combined)) <= TELEGRAPH_MAX_CONTENT_BYTES) {
    return combined;
  }

  const noteNode: TelegraphNodeElement = {
    tag: 'aside',
    children: [
      isZh
        ? '（内容超出 Telegra.ph 单页 64 KB 上限，后续部分已自动截断）'
        : '(Truncated automatically to fit the 64 KB Telegra.ph page limit)',
    ],
  };

  const kept: TelegraphNode[] = [];
  for (const node of bodyNodes) {
    kept.push(node);
    if (
      measureUtf8Bytes(JSON.stringify([...kept, noteNode, ...footerNodes])) >
      TELEGRAPH_MAX_CONTENT_BYTES
    ) {
      kept.pop();
      break;
    }
  }
  if (kept.length === 0) {
    kept.push({
      tag: 'p',
      children: [isZh ? '内容过长，请分段发布。' : 'Content exceeded Telegra.ph size limit.'],
    });
  }
  kept.push(noteNode, ...footerNodes);
  return kept;
}

export function buildTelegraphNodesForMessage(opts: {
  message: ChatMessage;
  pageContext: PageContext | null;
  isZh: boolean;
}): TelegraphNode[] {
  const { message, pageContext, isZh } = opts;
  const nodes: TelegraphNode[] = [];

  const header = buildSourceHeaderNode(pageContext, isZh);
  if (header) nodes.push(header);

  const md = normalizeAssistantMarkdown(message.content);
  if (md) {
    nodes.push(...markdownToTelegraphNodes(md, pageContext));
  }

  if (message.webSources && message.webSources.length > 0) {
    nodes.push(...buildWebSourcesNodes(message.webSources, isZh));
  }

  return enforceTelegraphSizeLimit(nodes, buildCirrelPromoFooterNodes(isZh), isZh);
}

export function buildTelegraphNodesForConversation(opts: {
  messages: ChatMessage[];
  pageContext: PageContext | null;
  isZh: boolean;
}): TelegraphNode[] {
  const { messages, pageContext, isZh } = opts;
  const nodes: TelegraphNode[] = [];

  const header = buildSourceHeaderNode(pageContext, isZh);
  if (header) nodes.push(header);

  let allWebSources: WebSearchSource[] = [];
  let renderedBlocks = 0;

  for (const msg of messages) {
    if (msg.role === 'user') {
      if (msg.hidden) {
        // Skip the initial hidden prompt trigger, but preserve subsequent template switches as section dividers
        if (renderedBlocks > 0 && msg.displayPromptName) {
          nodes.push({ tag: 'hr' });
          nodes.push({ tag: 'h3', children: [msg.displayPromptName] });
        }
        continue;
      }
      const q = msg.content.trim();
      if (!q) continue;
      if (renderedBlocks > 0) nodes.push({ tag: 'hr' });
      const { quote, question } = splitQuote(q);
      const label = msg.displayPromptName || (quote ? `“${quote}” ${question}` : q);
      nodes.push({
        tag: 'blockquote',
        children: [{ tag: 'strong', children: [isZh ? '追问：' : 'Q: '] }, label],
      });
      renderedBlocks++;
      continue;
    }

    if (msg.status === 'streaming' || msg.status === 'error') continue;
    const md = normalizeAssistantMarkdown(msg.content);
    if (!md) continue;
    nodes.push(...markdownToTelegraphNodes(md, pageContext));
    renderedBlocks++;

    if (msg.webSources && msg.webSources.length > 0) {
      allWebSources = mergeWebSources(allWebSources, msg.webSources);
    }
  }

  if (allWebSources.length > 0) {
    nodes.push(...buildWebSourcesNodes(allWebSources, isZh));
  }

  return enforceTelegraphSizeLimit(nodes, buildCirrelPromoFooterNodes(isZh), isZh);
}

async function callTelegraphApi<T>(
  method: string,
  body: Record<string, unknown>,
  signal: AbortSignal,
): Promise<{ ok: true; result: T } | { ok: false; error: string }> {
  const res = await fetch(`${TELEGRAPH_API_BASE}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });

  if (!res.ok) {
    return { ok: false, error: `HTTP ${res.status}` };
  }

  const json = (await res.json()) as { ok?: boolean; result?: T; error?: string };
  if (!json?.ok || !json.result) {
    return { ok: false, error: json?.error || 'UNKNOWN_ERROR' };
  }
  return { ok: true, result: json.result };
}

function mapTelegraphError(code: string): string {
  const floodMatch = /^FLOOD_WAIT_(\d+)$/i.exec(code);
  if (floodMatch) {
    const secs = floodMatch[1];
    return rt(
      `发布过于频繁，请 ${secs} 秒后再试`,
      `Rate limited by Telegra.ph. Please wait ${secs}s and retry.`,
    );
  }
  switch (code) {
    case 'CONTENT_TOO_BIG':
      return rt(
        '内容超出 Telegra.ph 单页 64 KB 上限',
        'Content exceeds the 64 KB Telegra.ph page limit',
      );
    case 'ACCESS_TOKEN_INVALID':
      return rt(
        'Telegra.ph Access Token 无效，请在「设置 → 功能」检查或清空后自动生成',
        'Invalid Telegra.ph access token. Check or clear it in Settings → Features.',
      );
    case 'AUTHOR_URL_INVALID':
      return rt(
        '作者主页链接格式无效（需以 http:// 或 https:// 开头）',
        'Invalid author URL (must start with http:// or https://)',
      );
    case 'TITLE_REQUIRED':
      return rt('请填写文章标题', 'Article title is required');
    default:
      return code;
  }
}

/**
 * Publish (or update via `editPath`) a Telegraph page.
 * Automatically creates an anonymous account token when `accessToken` is omitted.
 */
export async function publishToTelegraph(
  req: TelegraphPublishRequest,
): Promise<TelegraphPublishResult> {
  const title = req.title.trim().slice(0, 256);
  if (!title) {
    return { ok: false, message: rt('请填写文章标题', 'Please enter a page title') };
  }
  if (!Array.isArray(req.content) || req.content.length === 0) {
    return { ok: false, message: rt('没有可发布的正文内容', 'No content to publish') };
  }

  const authorName = (req.authorName || '').trim().slice(0, 128);
  const safeAuthorUrl = req.authorUrl?.trim() ? sanitizeHttpUrl(req.authorUrl) : null;
  if (req.authorUrl?.trim() && !safeAuthorUrl) {
    return {
      ok: false,
      message: rt(
        '作者主页链接格式无效（需以 http:// 或 https:// 开头）',
        'Invalid author URL (must start with http:// or https://)',
      ),
    };
  }
  // When using the default Cirrel signature without a custom profile URL, link the byline to Cirrel's store/home page
  const defaultStoreBylineUrl =
    !safeAuthorUrl && authorName.toLowerCase() === 'cirrel'
      ? getStorePromoTarget(false).primaryUrl
      : '';
  const authorUrl = (safeAuthorUrl || defaultStoreBylineUrl).slice(0, 512);

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TELEGRAPH_TIMEOUT_MS);

  try {
    let token = (req.accessToken || '').trim();
    let createdAccessToken: string | undefined;

    if (!token) {
      const acc = await callTelegraphApi<{ access_token?: string }>(
        'createAccount',
        {
          short_name: 'Cirrel',
          ...(authorName ? { author_name: authorName } : {}),
          ...(authorUrl ? { author_url: authorUrl } : {}),
        },
        ctrl.signal,
      );
      if (!acc.ok || !acc.result.access_token) {
        return {
          ok: false,
          message: mapTelegraphError(acc.ok ? 'ACCOUNT_CREATE_FAILED' : acc.error),
        };
      }
      token = acc.result.access_token;
      createdAccessToken = token;
    }

    const pagePayload: Record<string, unknown> = {
      access_token: token,
      title,
      content: req.content,
      return_content: false,
      ...(authorName ? { author_name: authorName } : {}),
      ...(authorUrl ? { author_url: authorUrl } : {}),
    };

    const editPath = req.editPath?.trim().replace(/^\/+/, '');
    if (editPath && !createdAccessToken) {
      const edited = await callTelegraphApi<{ url?: string; path?: string }>(
        `editPage/${encodeURIComponent(editPath)}`,
        pagePayload,
        ctrl.signal,
      );
      if (edited.ok && edited.result.url && edited.result.path) {
        const safeUrl = sanitizeHttpUrl(edited.result.url);
        if (!safeUrl) {
          return { ok: false, message: rt('返回了无效的页面链接', 'Invalid page URL returned') };
        }
        return {
          ok: true,
          url: safeUrl,
          path: edited.result.path,
        };
      }
      // If token changed or page isn't owned by this token, fall through to createPage
      if (!edited.ok && edited.error !== 'PAGE_ACCESS_DENIED' && edited.error !== 'PAGE_NOT_FOUND') {
        return { ok: false, message: mapTelegraphError(edited.error) };
      }
    }

    const cleanSlug = (req.slugTitle || '')
      .trim()
      .replace(/[^A-Za-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 64);
    const shouldUseShortSlug = Boolean(cleanSlug && cleanSlug !== title);

    const created = await callTelegraphApi<{ url?: string; path?: string }>(
      'createPage',
      shouldUseShortSlug ? { ...pagePayload, title: cleanSlug } : pagePayload,
      ctrl.signal,
    );
    if (!created.ok || !created.result.url || !created.result.path) {
      return {
        ok: false,
        message: mapTelegraphError(created.ok ? 'CREATE_PAGE_FAILED' : created.error),
      };
    }

    let finalUrl = created.result.url;
    let finalPath = created.result.path;

    // Immediately restore the real display title while keeping the compact ASCII URL path.
    // Guarded with its own try/catch so a transient timeout never discards the already-created page or token.
    if (shouldUseShortSlug) {
      try {
        const restored = await callTelegraphApi<{ url?: string; path?: string }>(
          `editPage/${encodeURIComponent(finalPath)}`,
          pagePayload,
          ctrl.signal,
        );
        if (restored.ok && restored.result.url && restored.result.path) {
          finalUrl = restored.result.url;
          finalPath = restored.result.path;
        }
      } catch {
        // Keep the already-published short-slug page (which already carries the full summary content)
      }
    }

    const safeUrl = sanitizeHttpUrl(finalUrl);
    if (!safeUrl) {
      return { ok: false, message: rt('返回了无效的页面链接', 'Invalid page URL returned') };
    }

    return {
      ok: true,
      url: safeUrl,
      path: finalPath,
      ...(createdAccessToken ? { createdAccessToken } : {}),
    };
  } catch (err) {
    if (ctrl.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
      return {
        ok: false,
        message: rt(
          '连接 telegra.ph 超时（18s），请检查网络或代理设置',
          'Timed out connecting to telegra.ph (18s). Check your network or proxy.',
        ),
      };
    }
    return {
      ok: false,
      message: rt(
        '无法连接 telegra.ph，请检查网络或代理设置',
        'Could not reach telegra.ph. Check your network or proxy settings.',
      ),
    };
  } finally {
    clearTimeout(timer);
  }
}
