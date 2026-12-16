import type { PageParagraph } from '../types';
import { formatTimestamp, parseTimestampToSeconds } from './extractors/common';

export interface VideoFrameMarker {
  /** Target video time in seconds */
  seconds: number;
  /** Canonical display timestamp, e.g. "04:12" or "1:04:12" */
  timestamp: string;
  /** Short visual caption describing what appears at this moment */
  caption: string;
}

export type MarkdownFramePart =
  | { kind: 'markdown'; content: string }
  | { kind: 'frame'; frame: VideoFrameMarker };

// Match [[frame:mm:ss]] or [[frame:mm:ss|caption]] (kept for backward compatibility with existing sessions/custom prompts)
const FRAME_MARKER_RE =
  /\[\[frame\s*[:：]\s*(\d{1,2}[:：]\d{2}(?:[:：]\d{2})?)(?:\s*[|｜]\s*([^\]]*?))?\s*\]\]/gi;

// Match an incomplete trailing [[frame:... tag while streaming so raw markup never flashes
const TRAILING_PARTIAL_FRAME_RE = /\[\[(?:f(?:r(?:a(?:m(?:e(?:\s*[:：][^\]]*)?)?)?)?)?)?$/i;

// Split out fenced code blocks so [[frame:...]] or list items inside code blocks are never parsed
const FENCED_CODE_RE = /(^|\n)(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:\n\2[ \t]*(?=\n|$)|$)/g;

const OVERVIEW_HEADING_RE = /^#{1,6}\s*(概述|总览|导语|核心结论|值得注意|overview|tl;?dr|worth noting)/i;
const VISUAL_HINT_RE =
  /(界面|页面|架构|流程|图表|数据|对比|演示|实操|步骤|代码|效果|场景|画面|位置|配置|操作|展示|路线|地图|视角|关键|击杀|决赛|开局|转折|demo|ui|screen|chart|diagram|architecture|compare|step|setup|workflow|scene)/i;

function normalizeTimestampToken(raw: string): number | null {
  const ascii = raw.replace(/：/g, ':').trim();
  return parseTimestampToSeconds(ascii);
}

function splitNonCodeText(text: string, isStreaming: boolean, isLastChunk: boolean): MarkdownFramePart[] {
  let source = text;
  if (isStreaming && isLastChunk) {
    source = source.replace(TRAILING_PARTIAL_FRAME_RE, '');
  }

  const parts: MarkdownFramePart[] = [];
  FRAME_MARKER_RE.lastIndex = 0;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = FRAME_MARKER_RE.exec(source)) !== null) {
    const start = match.index;
    const end = start + match[0].length;
    const seconds = normalizeTimestampToken(match[1]);

    if (seconds === null) continue;

    if (start > lastIndex) {
      const before = source.slice(lastIndex, start);
      if (before.trim()) {
        parts.push({ kind: 'markdown', content: before });
      }
    }

    const caption = (match[2] || '').replace(/\s+/g, ' ').trim();
    parts.push({
      kind: 'frame',
      frame: {
        seconds,
        timestamp: formatTimestamp(seconds),
        caption,
      },
    });
    lastIndex = end;
  }

  if (lastIndex < source.length) {
    const tail = source.slice(lastIndex);
    if (tail.trim()) {
      parts.push({ kind: 'markdown', content: tail });
    }
  }

  return parts;
}

/** Extract all timestamp anchors (from inline `[mm:ss]` / `(mm:ss)` and `[n]` citations) on a line. */
function extractLineTimestamps(
  line: string,
  paragraphMap?: Map<number, PageParagraph>,
): number[] {
  const times: number[] = [];
  const tsRe = /[\[(（](\d{1,2}:\d{2}(?::\d{2})?)[\])）]/g;
  let m: RegExpExecArray | null;
  while ((m = tsRe.exec(line)) !== null) {
    const sec = parseTimestampToSeconds(m[1]);
    if (sec !== null) times.push(sec);
  }
  if (paragraphMap && paragraphMap.size > 0) {
    const citeRe = /\[(\d{1,3})\]/g;
    while ((m = citeRe.exec(line)) !== null) {
      const p = paragraphMap.get(Number(m[1]));
      if (p && typeof p.startTime === 'number') {
        times.push(p.startTime);
      }
    }
  }
  return times;
}

function extractLineCaption(line: string): string {
  // Prefer bold lead phrase like "- **核心架构**：..."
  const boldMatch = line.match(/\*\*([^*\n]{2,36})\*\*/);
  if (boldMatch?.[1]) {
    const cleaned = boldMatch[1]
      .replace(/\[\d{1,3}\]/g, '')
      .replace(/[\[(（]\d{1,2}:\d{2}(?::\d{2})?[\])）]/g, '')
      .replace(/[：:]+$/, '')
      .trim();
    if (cleaned) return cleaned;
  }
  const stripped = line
    .replace(/^\s*(?:[-*+]|\d+\.)\s+/, '')
    .replace(/\[\d{1,3}\]/g, '')
    .replace(/[\[(（]\d{1,2}:\d{2}(?::\d{2})?[\])）]/g, '')
    .replace(/[`*_~#]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (stripped.length <= 28) return stripped;
  return `${stripped.slice(0, 27)}…`;
}

function getLineIndent(line: string): number {
  const m = line.match(/^(\s*)/);
  return m ? m[1].length : 0;
}

/**
 * If a chosen bullet line has nested sub-items underneath it, advance the insertion line
 * past its immediate sub-items so we never split a parent bullet away from its children.
 */
function findInsertionLineAfterSubItems(lines: string[], lineIdx: number): number {
  const baseLine = lines[lineIdx];
  if (!/^\s*(?:[-*+]|\d+\.)\s+/.test(baseLine)) return lineIdx;
  const baseIndent = getLineIndent(baseLine);
  let target = lineIdx;
  for (let j = lineIdx + 1; j < lines.length; j++) {
    const next = lines[j];
    const trimmed = next.trim();
    if (!trimmed) break;
    if (/^#{1,6}\s|^(`{3,}|~{3,})/.test(trimmed)) break;
    if (getLineIndent(next) > baseIndent) {
      target = j;
    } else {
      break;
    }
  }
  return target;
}

function isMarkdownTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|') || !trimmed.includes('-')) return false;
  const cells = trimmed
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());
  return cells.length >= 2 && cells.every((c) => /^:?-{2,}:?$/.test(c));
}

/**
 * Mark lines belonging to Markdown GFM tables so keyframe cards are never inserted mid-table
 * (splitting a table would orphan the lower rows without a header/separator).
 */
function buildTableLineMask(lines: string[]): boolean[] {
  const mask = new Array<boolean>(lines.length).fill(false);
  let inCodeFence = false;
  let i = 0;

  while (i < lines.length) {
    const trimmed = lines[i].trim();
    if (/^(`{3,}|~{3,})/.test(trimmed)) {
      inCodeFence = !inCodeFence;
      i++;
      continue;
    }
    if (inCodeFence) {
      i++;
      continue;
    }
    if (trimmed.includes('|') && i + 1 < lines.length && isMarkdownTableSeparator(lines[i + 1])) {
      mask[i] = true;
      mask[i + 1] = true;
      i += 2;
      while (i < lines.length) {
        const row = lines[i].trim();
        if (!row || !row.includes('|') || /^#{1,6}\s|^(`{3,}|~{3,})/.test(row)) break;
        mask[i] = true;
        i++;
      }
      continue;
    }
    if (/^\|.+\|$/.test(trimmed)) {
      mask[i] = true;
    }
    i++;
  }

  return mask;
}

/**
 * Automatically pick 2-4 well-spaced key points from finished video summary Markdown using the
 * model's own `[n]` / `[mm:ss]` citations — zero extra LLM prompt/output latency, and every frame
 * is guaranteed to sit right underneath its matching bullet/point.
 */
function injectAutoFramesIntoMarkdown(
  md: string,
  paragraphMap?: Map<number, PageParagraph>,
  durationSec?: number,
): MarkdownFramePart[] {
  const lines = md.split('\n');
  const tableMask = buildTableLineMask(lines);
  interface Candidate {
    lineIdx: number;
    seconds: number;
    caption: string;
    score: number;
  }

  const candidates: Candidate[] = [];
  let inCodeFence = false;
  let inOverviewSection = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (/^(`{3,}|~{3,})/.test(trimmed)) {
      inCodeFence = !inCodeFence;
      continue;
    }
    if (inCodeFence || tableMask[i] || !trimmed) continue;

    if (/^#{1,6}\s/.test(trimmed)) {
      inOverviewSection = OVERVIEW_HEADING_RE.test(trimmed);
      continue;
    }

    // Keep the top Overview paragraph clean; place frames under key points / body sections
    if (inOverviewSection) continue;

    const times = extractLineTimestamps(trimmed, paragraphMap);
    if (times.length === 0) continue;

    const isListItem = /^\s*(?:[-*+]|\d+\.)\s+/.test(line);
    const seconds = times[0];
    let score = isListItem ? 10 : 5;
    if (VISUAL_HINT_RE.test(trimmed)) score += 4;
    if (/\*\*[^*\n]+\*\*/.test(trimmed)) score += 2;
    if (durationSec && durationSec > 30) {
      if (seconds >= 8 && seconds <= durationSec - 8) score += 2;
    }
    // Slight preference for chronological coverage
    candidates.push({
      lineIdx: i,
      seconds,
      caption: extractLineCaption(trimmed),
      score,
    });
  }

  if (candidates.length === 0) {
    return [{ kind: 'markdown', content: md }];
  }

  // Avoid cluttering short 1-sentence follow-up Q&A replies with auto-injected cards
  if (md.trim().length < 180 && candidates.length < 2) {
    return [{ kind: 'markdown', content: md }];
  }

  const maxFrames =
    durationSec && durationSec < 180 ? 2 : durationSec && durationSec < 600 ? 3 : 4;
  const minGapSec =
    durationSec && durationSec > 0
      ? Math.max(20, Math.min(90, Math.round(durationSec * 0.14)))
      : 25;

  // Greedy selection by score while enforcing minimum time separation between chosen frames
  const byScore = [...candidates].sort((a, b) => b.score - a.score || a.lineIdx - b.lineIdx);
  const picked: Candidate[] = [];
  for (const cand of byScore) {
    if (picked.length >= maxFrames) break;
    const tooClose = picked.some((p) => Math.abs(p.seconds - cand.seconds) < minGapSec);
    if (tooClose) continue;
    picked.push(cand);
  }

  // If duration was short and strict gap left only 1 frame while multiple points exist, relax gap once
  if (picked.length < 2 && candidates.length >= 2) {
    for (const cand of byScore) {
      if (picked.length >= Math.min(2, maxFrames)) break;
      if (picked.some((p) => p.lineIdx === cand.lineIdx)) continue;
      if (picked.some((p) => Math.abs(p.seconds - cand.seconds) < 8)) continue;
      picked.push(cand);
    }
  }

  if (picked.length === 0) {
    return [{ kind: 'markdown', content: md }];
  }

  const frameByLine = new Map<number, VideoFrameMarker>();
  for (const p of picked) {
    const insertLine = findInsertionLineAfterSubItems(lines, p.lineIdx);
    if (!frameByLine.has(insertLine)) {
      frameByLine.set(insertLine, {
        seconds: p.seconds,
        timestamp: formatTimestamp(p.seconds),
        caption: p.caption,
      });
    }
  }

  const parts: MarkdownFramePart[] = [];
  let buffer: string[] = [];

  const flush = () => {
    const joined = buffer.join('\n');
    if (joined.trim()) {
      parts.push({ kind: 'markdown', content: joined });
    }
    buffer = [];
  };

  for (let i = 0; i < lines.length; i++) {
    buffer.push(lines[i]);
    const frame = frameByLine.get(i);
    if (frame) {
      flush();
      parts.push({ kind: 'frame', frame });
    }
  }
  flush();

  return parts;
}

/**
 * If an explicit-marker message dumped 2+ frames consecutively at the end of a Markdown block,
 * relocate each frame right below the line whose citation/timestamp best matches it.
 */
function relocateTrailingClusteredFrames(
  parts: MarkdownFramePart[],
  paragraphMap?: Map<number, PageParagraph>,
): MarkdownFramePart[] {
  if (parts.length < 3) return parts;

  let tailFrameStart = parts.length;
  while (tailFrameStart > 0 && parts[tailFrameStart - 1].kind === 'frame') {
    tailFrameStart--;
  }
  const trailingCount = parts.length - tailFrameStart;
  if (trailingCount < 2 || tailFrameStart === 0) return parts;

  const anchorIdx = tailFrameStart - 1;
  const anchorPart = parts[anchorIdx];
  if (anchorPart.kind !== 'markdown') return parts;

  const lines = anchorPart.content.split('\n');
  const tableMask = buildTableLineMask(lines);
  const lineAnchors: Array<{ lineIdx: number; times: number[] }> = [];
  let inCodeFence = false;
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (/^(`{3,}|~{3,})/.test(trimmed)) {
      inCodeFence = !inCodeFence;
      continue;
    }
    if (inCodeFence || tableMask[i] || !trimmed || /^#{1,6}\s/.test(trimmed)) continue;
    const times = extractLineTimestamps(trimmed, paragraphMap);
    if (times.length > 0) {
      lineAnchors.push({ lineIdx: i, times });
    }
  }

  if (lineAnchors.length < 2) return parts;

  const trailingFrames = parts
    .slice(tailFrameStart)
    .filter((p): p is { kind: 'frame'; frame: VideoFrameMarker } => p.kind === 'frame')
    .map((p) => p.frame);

  const insertedAfterLine = new Map<number, VideoFrameMarker[]>();
  const usedLines = new Set<number>();
  const unmatched: VideoFrameMarker[] = [];

  for (const frame of trailingFrames) {
    let bestLine = -1;
    let bestDiff = Infinity;
    for (const candidate of lineAnchors) {
      if (usedLines.has(candidate.lineIdx)) continue;
      for (const t of candidate.times) {
        const diff = Math.abs(t - frame.seconds);
        if (diff < bestDiff) {
          bestDiff = diff;
          bestLine = candidate.lineIdx;
        }
      }
    }
    if (bestLine >= 0 && bestDiff <= 90) {
      usedLines.add(bestLine);
      const list = insertedAfterLine.get(bestLine) || [];
      list.push(frame);
      insertedAfterLine.set(bestLine, list);
    } else {
      unmatched.push(frame);
    }
  }

  if (insertedAfterLine.size === 0) return parts;

  const rebuilt: MarkdownFramePart[] = [...parts.slice(0, anchorIdx)];
  let mdBuffer: string[] = [];

  const flushMd = () => {
    const joined = mdBuffer.join('\n');
    if (joined.trim()) {
      rebuilt.push({ kind: 'markdown', content: joined });
    }
    mdBuffer = [];
  };

  for (let i = 0; i < lines.length; i++) {
    mdBuffer.push(lines[i]);
    const framesHere = insertedAfterLine.get(i);
    if (framesHere && framesHere.length > 0) {
      flushMd();
      for (const f of framesHere) {
        rebuilt.push({ kind: 'frame', frame: f });
      }
    }
  }
  flushMd();

  for (const f of unmatched) {
    rebuilt.push({ kind: 'frame', frame: f });
  }

  return rebuilt;
}

/**
 * Produce alternating Markdown text and video keyframe cards.
 * - While streaming: returns clean Markdown ONLY (never spawns frame capture or video decoding
 *   during token streaming so LLM output stays at 100% full speed).
 * - After streaming finishes: either parses explicit `[[frame:...]]` markers (relocating any
 *   tail-clustered ones) OR automatically interleaves 2-4 frames under matching cited key points.
 */
export function buildVideoMarkdownParts(
  md: string,
  opts: {
    isStreaming: boolean;
    autoKeyframes: boolean;
    paragraphMap?: Map<number, PageParagraph>;
    durationSec?: number;
  },
): MarkdownFramePart[] {
  if (!md) return [];

  // Never mount video frame capture during active token streaming
  if (opts.isStreaming) {
    const cleaned = md.includes('[[')
      ? md.replace(FRAME_MARKER_RE, '').replace(TRAILING_PARTIAL_FRAME_RE, '')
      : md;
    return cleaned ? [{ kind: 'markdown', content: cleaned }] : [];
  }

  // Path 1: Explicit [[frame:...]] markers present (custom prompt or cached session)
  if (md.includes('[[')) {
    const merged: MarkdownFramePart[] = [];
    const pushPart = (part: MarkdownFramePart) => {
      if (part.kind === 'markdown') {
        const prev = merged[merged.length - 1];
        if (prev && prev.kind === 'markdown') {
          prev.content += part.content;
          return;
        }
      }
      merged.push(part);
    };

    FENCED_CODE_RE.lastIndex = 0;
    let cursor = 0;
    let codeMatch: RegExpExecArray | null;

    while ((codeMatch = FENCED_CODE_RE.exec(md)) !== null) {
      const codeStart = codeMatch.index;
      const codeEnd = codeStart + codeMatch[0].length;
      if (codeStart > cursor) {
        for (const p of splitNonCodeText(md.slice(cursor, codeStart), false, false)) {
          pushPart(p);
        }
      }
      pushPart({ kind: 'markdown', content: md.slice(codeStart, codeEnd) });
      cursor = codeEnd;
    }

    if (cursor < md.length) {
      for (const p of splitNonCodeText(md.slice(cursor), false, true)) {
        pushPart(p);
      }
    }

    if (merged.some((p) => p.kind === 'frame')) {
      return relocateTrailingClusteredFrames(merged, opts.paragraphMap);
    }
  }

  // Path 2: Automatic post-stream keyframe placement under cited points (zero LLM overhead)
  if (opts.autoKeyframes) {
    return injectAutoFramesIntoMarkdown(md, opts.paragraphMap, opts.durationSec);
  }

  return [{ kind: 'markdown', content: md }];
}

export function hasVideoFrameMarkers(text: string): boolean {
  if (!text || !text.includes('[[')) return false;
  FRAME_MARKER_RE.lastIndex = 0;
  return FRAME_MARKER_RE.test(text);
}

/**
 * Convert [[frame:mm:ss|caption]] tags into clean readable Markdown for copying or plain-text view.
 */
export function stripVideoFramesToMarkdown(text: string): string {
  if (!text || !text.includes('[[')) return text;

  const replaceNonCode = (chunk: string) =>
    chunk.replace(FRAME_MARKER_RE, (_full, rawTs: string, rawCaption?: string) => {
      const sec = normalizeTimestampToken(rawTs);
      if (sec === null) return '';
      const ts = formatTimestamp(sec);
      const caption = (rawCaption || '').replace(/\s+/g, ' ').trim();
      return caption ? `\n> [${ts}] ${caption}\n` : `[${ts}]`;
    });

  FENCED_CODE_RE.lastIndex = 0;
  let cursor = 0;
  let out = '';
  let codeMatch: RegExpExecArray | null;
  while ((codeMatch = FENCED_CODE_RE.exec(text)) !== null) {
    const codeStart = codeMatch.index;
    const codeEnd = codeStart + codeMatch[0].length;
    if (codeStart > cursor) {
      out += replaceNonCode(text.slice(cursor, codeStart));
    }
    out += text.slice(codeStart, codeEnd);
    cursor = codeEnd;
  }
  if (cursor < text.length) {
    out += replaceNonCode(text.slice(cursor));
  }
  return out.replace(/\n{3,}/g, '\n\n').trim();
}
