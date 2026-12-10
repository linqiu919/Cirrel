import type { PageParagraph } from '../../types';

export interface SubtitleCue {
  start: number;
  end: number;
  text: string;
}

export function formatTimestamp(seconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hrs > 0) {
    return `${hrs}:${pad(mins)}:${pad(secs)}`;
  }
  return `${pad(mins)}:${pad(secs)}`;
}

export function parseTimestampToSeconds(raw: string): number | null {
  const match = raw.trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (!match) return null;
  if (match[3] !== undefined) {
    const h = Number(match[1]);
    const m = Number(match[2]);
    const s = Number(match[3]);
    if (m >= 60 || s >= 60) return null;
    return h * 3600 + m * 60 + s;
  }
  const m = Number(match[1]);
  const s = Number(match[2]);
  if (s >= 60) return null;
  return m * 60 + s;
}

export function cleanSubtitleText(raw: string): string {
  return decodeHtmlEntities(raw)
    .replace(/\r?\n+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function safeFromCodePoint(code: number): string {
  if (!Number.isInteger(code) || code < 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) {
    return '';
  }
  return String.fromCodePoint(code);
}

export function decodeHtmlEntities(input: string): string {
  if (!input || !input.includes('&')) return input;
  return input
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => safeFromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => safeFromCodePoint(parseInt(dec, 10)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}

function smartJoinTexts(parts: string[]): string {
  let out = '';
  for (const part of parts) {
    const t = part.trim();
    if (!t) continue;
    if (!out) {
      out = t;
      continue;
    }
    const prevLast = out[out.length - 1];
    const nextFirst = t[0];
    const isPrevCjk = /[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af，。！？；：、]/.test(prevLast);
    const isNextCjk = /[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af，。！？；：、]/.test(nextFirst);
    if (isPrevCjk && isNextCjk) {
      // Separate unpunctuated CJK spoken lines subtly with a space or comma-free gap
      out += /[。！？，；：.!?,;:]$/.test(prevLast) ? t : ` ${t}`;
    } else {
      out += ` ${t}`;
    }
  }
  return out.trim();
}

/**
 * Group fine-grained subtitle cues into natural, timestamped paragraphs
 * that fit cleanly into Zephyr's citation & context pipeline.
 */
export function groupSubtitleCuesToParagraphs(
  rawCues: SubtitleCue[],
  maxChars: number,
): {
  paragraphs: PageParagraph[];
  content: string;
  truncated: boolean;
} {
  const cues = rawCues
    .map((c) => ({
      start: Math.max(0, Number(c.start) || 0),
      end: Math.max(Number(c.start) || 0, Number(c.end) || Number(c.start) || 0),
      text: cleanSubtitleText(c.text),
    }))
    .filter((c) => c.text.length > 0);

  if (cues.length === 0) {
    return { paragraphs: [], content: '', truncated: false };
  }

  const paragraphs: PageParagraph[] = [];
  let accChars = 0;
  let truncated = false;

  let bucketStart = cues[0].start;
  let bucketEnd = cues[0].end;
  let bucketTexts: string[] = [];
  let bucketLen = 0;

  const flushBucket = (): boolean => {
    if (bucketTexts.length === 0) return true;
    const text = smartJoinTexts(bucketTexts);
    bucketTexts = [];
    bucketLen = 0;
    if (!text) return true;

    if (accChars + text.length > maxChars) {
      truncated = true;
      return false;
    }

    paragraphs.push({
      index: paragraphs.length + 1,
      text,
      tag: 'cue',
      startTime: Math.floor(bucketStart),
      endTime: Math.ceil(bucketEnd),
    });
    accChars += text.length;
    return true;
  };

  for (let i = 0; i < cues.length; i++) {
    const cue = cues[i];
    const gap = bucketTexts.length > 0 ? cue.start - bucketEnd : 0;

    // Start a fresh paragraph on long silence gaps
    if (bucketTexts.length > 0 && gap > 3.5 && bucketLen >= 25) {
      if (!flushBucket()) break;
      bucketStart = cue.start;
    }

    if (bucketTexts.length === 0) {
      bucketStart = cue.start;
    }

    // Deduplicate consecutive identical spoken lines (common in auto-captions)
    if (bucketTexts[bucketTexts.length - 1] !== cue.text) {
      bucketTexts.push(cue.text);
      bucketLen += cue.text.length + 1;
    }
    bucketEnd = Math.max(bucketEnd, cue.end);

    const spanSec = bucketEnd - bucketStart;
    const endsSentence = /[。！？.!?]["”’')\]]?$/.test(cue.text);
    const shouldBreak =
      bucketLen >= 280 ||
      (spanSec >= 32 && bucketLen >= 90) ||
      (endsSentence && spanSec >= 18 && bucketLen >= 70);

    if (shouldBreak) {
      if (!flushBucket()) break;
    }
  }

  if (!truncated && bucketTexts.length > 0) {
    flushBucket();
  }

  const content = paragraphs
    .map((p) => `[${formatTimestamp(p.startTime ?? 0)}] ${p.text}`)
    .join('\n\n');

  return { paragraphs, content, truncated };
}

export function buildDescriptionFallback(
  description: string | undefined,
  extraLines: string[],
  maxChars: number,
): { paragraphs: PageParagraph[]; content: string; truncated: boolean } {
  const blocks: string[] = [];
  for (const line of extraLines) {
    const trimmed = line.trim();
    if (trimmed) blocks.push(trimmed);
  }
  if (description && description.trim()) {
    const descParts = description
      .split(/\n{2,}/)
      .map((s) => s.replace(/\s+/g, ' ').trim())
      .filter((s) => s.length >= 2);
    blocks.push(...descParts);
  }

  const paragraphs: PageParagraph[] = [];
  let acc = 0;
  let truncated = false;
  for (const text of blocks) {
    if (acc + text.length > maxChars) {
      const remaining = maxChars - acc;
      if (remaining > 40 || (paragraphs.length === 0 && remaining > 0)) {
        const sliced = text.slice(0, remaining).trimEnd();
        if (sliced) {
          paragraphs.push({
            index: paragraphs.length + 1,
            text: sliced,
            tag: 'p',
          });
          acc += sliced.length;
        }
      }
      truncated = true;
      break;
    }
    paragraphs.push({
      index: paragraphs.length + 1,
      text,
      tag: 'p',
    });
    acc += text.length;
  }

  return {
    paragraphs,
    content: paragraphs.map((p) => p.text).join('\n\n'),
    truncated,
  };
}
