import type { VideoFrameCaptureResult, VideoMeta } from '../types';

const ALLOWED_STORYBOARD_HOSTS = [
  '.hdslb.com',
  '.bilibili.com',
  '.ytimg.com',
  '.ggpht.com',
];

const SHEET_CACHE_MAX = 12;
const MAX_SHEET_BYTES = 8 * 1024 * 1024; // 8 MB safety ceiling per sprite sheet
const BILI_META_TTL_MS = 15 * 60 * 1000;
const FETCH_TIMEOUT_MS = 8000;
const SHEET_TIMEOUT_MS = 20_000; // Sheets can be several MB

interface BilibiliVideoshotData {
  imgXLen: number;
  imgYLen: number;
  imgXSize: number;
  imgYSize: number;
  images: string[];
  index: number[];
  fetchedAt: number;
}

interface YouTubeStoryboardLevel {
  levelIdx: number;
  width: number;
  height: number;
  count: number;
  cols: number;
  rows: number;
  intervalMs: number;
  name: string;
  sigh: string;
}

const biliMetaCache = new Map<string, BilibiliVideoshotData>();
const inflightBiliMeta = new Map<string, Promise<BilibiliVideoshotData | null>>();
const sheetBlobCache = new Map<string, Blob>();
const inflightSheetBlob = new Map<string, Promise<Blob | null>>();

function isAllowedStoryboardUrl(rawUrl: string): URL | null {
  try {
    const normalized = rawUrl.startsWith('//')
      ? `https:${rawUrl}`
      : rawUrl.replace(/^http:\/\//i, 'https://');
    const u = new URL(normalized);
    if (u.protocol !== 'https:') return null;
    const host = u.hostname.toLowerCase();
    const allowed = ALLOWED_STORYBOARD_HOSTS.some(
      (suffix) => host === suffix.slice(1) || host.endsWith(suffix),
    );
    return allowed ? u : null;
  } catch {
    return null;
  }
}

/** The timeout also covers reading the body, which can stall after the headers have arrived */
function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = FETCH_TIMEOUT_MS,
): Promise<Response> {
  return fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
}

function getCachedSheetBlob(url: string): Blob | undefined {
  const hit = sheetBlobCache.get(url);
  if (!hit) return undefined;
  sheetBlobCache.delete(url);
  sheetBlobCache.set(url, hit);
  return hit;
}

function setCachedSheetBlob(url: string, blob: Blob): void {
  if (sheetBlobCache.has(url)) sheetBlobCache.delete(url);
  sheetBlobCache.set(url, blob);
  while (sheetBlobCache.size > SHEET_CACHE_MAX) {
    const oldest = sheetBlobCache.keys().next().value;
    if (oldest === undefined) break;
    sheetBlobCache.delete(oldest);
  }
}

async function fetchStoryboardSheetBlob(rawUrl: string): Promise<Blob | null> {
  const safeUrl = isAllowedStoryboardUrl(rawUrl);
  if (!safeUrl) return null;
  const href = safeUrl.toString();

  const cached = getCachedSheetBlob(href);
  if (cached) return cached;

  const inflight = inflightSheetBlob.get(href);
  if (inflight) return inflight;

  const task = (async (): Promise<Blob | null> => {
    try {
      const res = await fetchWithTimeout(href, { credentials: 'omit' }, SHEET_TIMEOUT_MS);
      if (!res.ok) return null;
      const contentLen = Number(res.headers.get('content-length') || 0);
      if (Number.isFinite(contentLen) && contentLen > MAX_SHEET_BYTES) return null;
      const blob = await res.blob();
      if (!blob || blob.size === 0 || blob.size > MAX_SHEET_BYTES) return null;
      setCachedSheetBlob(href, blob);
      return blob;
    } catch {
      return null;
    } finally {
      inflightSheetBlob.delete(href);
    }
  })();

  inflightSheetBlob.set(href, task);
  return task;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

async function cropTileFromSheet(
  blob: Blob,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
): Promise<{ dataUrl: string; width: number; height: number } | null> {
  if (typeof createImageBitmap !== 'function' || typeof OffscreenCanvas === 'undefined') {
    return null;
  }
  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(blob);
    if (
      sw <= 0 ||
      sh <= 0 ||
      sx < 0 ||
      sy < 0 ||
      sx + sw > bitmap.width ||
      sy + sh > bitmap.height
    ) {
      return null;
    }

    const canvas = new OffscreenCanvas(sw, sh);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, sw, sh);

    const outBlob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.86 });
    const base64 = arrayBufferToBase64(await outBlob.arrayBuffer());
    return {
      dataUrl: `data:image/jpeg;base64,${base64}`,
      width: sw,
      height: sh,
    };
  } catch {
    return null;
  } finally {
    bitmap?.close();
  }
}

function pickPreferredSeconds(targetSec: number, durationSec?: number): number {
  const safe = Math.max(0, Number.isFinite(targetSec) ? targetSec : 0);
  // Nudge slightly forward (+1.5s) so caption-start moments avoid blank transition frames
  if (durationSec && durationSec > 4) {
    return Math.min(durationSec - 1, safe + 1.5);
  }
  return safe;
}

/** Binary search for the nearest timestamp index in a sorted non-decreasing index array. */
function findNearestTimestampIndex(sorted: number[], limit: number, target: number): number {
  if (limit <= 1) return 0;
  let lo = 0;
  let hi = limit - 1;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (sorted[mid] < target) lo = mid + 1;
    else hi = mid;
  }
  if (lo > 0 && Math.abs(sorted[lo - 1] - target) <= Math.abs(sorted[lo] - target)) {
    return lo - 1;
  }
  return lo;
}

async function getBilibiliVideoshotData(video: VideoMeta): Promise<BilibiliVideoshotData | null> {
  const cacheKey = `${video.videoId}:${video.cid ?? ''}`;
  const cached = biliMetaCache.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAt < BILI_META_TTL_MS) {
    return cached;
  }

  const inflight = inflightBiliMeta.get(cacheKey);
  if (inflight) return inflight;

  const task = (async (): Promise<BilibiliVideoshotData | null> => {
    const params = new URLSearchParams({ index: '1' });
    if (/^BV/i.test(video.videoId)) {
      params.set('bvid', video.videoId);
    } else {
      const aidMatch = video.videoId.match(/^av(\d+)$/i);
      if (!aidMatch) return null;
      params.set('aid', aidMatch[1]);
    }
    if (video.cid && video.cid > 0) {
      params.set('cid', String(video.cid));
    }

    try {
      const res = await fetchWithTimeout(
        `https://api.bilibili.com/x/player/videoshot?${params.toString()}`,
        { credentials: 'omit' },
      );
      if (!res.ok) return null;
      const json = (await res.json()) as {
        code?: number;
        data?: {
          img_x_len?: number;
          img_y_len?: number;
          img_x_size?: number;
          img_y_size?: number;
          image?: string[];
          index?: number[];
        };
      };
      const d = json?.data;
      if (json?.code !== 0 || !d || !Array.isArray(d.image) || d.image.length === 0) {
        return null;
      }

      const parsed: BilibiliVideoshotData = {
        imgXLen: Math.max(1, Number(d.img_x_len) || 10),
        imgYLen: Math.max(1, Number(d.img_y_len) || 10),
        imgXSize: Math.max(40, Number(d.img_x_size) || 160),
        imgYSize: Math.max(24, Number(d.img_y_size) || 90),
        images: d.image.filter((u): u is string => typeof u === 'string' && u.trim().length > 0),
        index: Array.isArray(d.index)
          ? d.index.filter((n): n is number => typeof n === 'number' && Number.isFinite(n))
          : [],
        fetchedAt: Date.now(),
      };
      if (parsed.images.length === 0) return null;

      if (biliMetaCache.size > 20) {
        const oldest = biliMetaCache.keys().next().value;
        if (oldest !== undefined) biliMetaCache.delete(oldest);
      }
      biliMetaCache.set(cacheKey, parsed);
      return parsed;
    } catch {
      return null;
    } finally {
      inflightBiliMeta.delete(cacheKey);
    }
  })();

  inflightBiliMeta.set(cacheKey, task);
  return task;
}

async function captureBilibiliStoryboardFrame(
  video: VideoMeta,
  targetSec: number,
): Promise<VideoFrameCaptureResult> {
  const data = await getBilibiliVideoshotData(video);
  if (!data) return { ok: false };

  const perSheet = data.imgXLen * data.imgYLen;
  const maxSlots = data.images.length * perSheet;
  const preferredSec = pickPreferredSeconds(targetSec, video.durationSec);

  let frameIdx = 0;
  let actualTimeSec = targetSec;

  if (data.index.length > 0) {
    const usableCount = Math.min(data.index.length, maxSlots);
    const bestIdx = findNearestTimestampIndex(data.index, usableCount, preferredSec);
    frameIdx = bestIdx;
    actualTimeSec = data.index[bestIdx];
  } else if (video.durationSec && video.durationSec > 0) {
    const ratio = Math.min(1, Math.max(0, preferredSec / video.durationSec));
    frameIdx = Math.min(maxSlots - 1, Math.max(0, Math.round(ratio * (maxSlots - 1))));
    actualTimeSec = preferredSec;
  }

  const sheetIdx = Math.floor(frameIdx / perSheet);
  const sheetUrl = data.images[sheetIdx];
  if (!sheetUrl) return { ok: false };

  const blob = await fetchStoryboardSheetBlob(sheetUrl);
  if (!blob) return { ok: false };

  const inSheet = frameIdx % perSheet;
  const row = Math.floor(inSheet / data.imgXLen);
  const col = inSheet % data.imgXLen;

  const cropped = await cropTileFromSheet(
    blob,
    col * data.imgXSize,
    row * data.imgYSize,
    data.imgXSize,
    data.imgYSize,
  );
  if (!cropped) return { ok: false };

  return {
    ok: true,
    dataUrl: cropped.dataUrl,
    width: cropped.width,
    height: cropped.height,
    quality: 'storyboard',
    actualTimeSec,
  };
}

function parseYouTubeStoryboardSpec(spec: string): {
  baseTemplate: string;
  levels: YouTubeStoryboardLevel[];
} | null {
  const parts = spec.split('|');
  if (parts.length < 2) return null;
  const baseTemplate = parts[0].trim();
  if (!baseTemplate) return null;

  const levels: YouTubeStoryboardLevel[] = [];
  for (let i = 1; i < parts.length; i++) {
    const segs = parts[i].split('#');
    if (segs.length < 8) continue;
    const width = Number(segs[0]);
    const height = Number(segs[1]);
    const count = Number(segs[2]);
    const cols = Number(segs[3]);
    const rows = Number(segs[4]);
    const intervalMs = Number(segs[5]);
    const name = segs[6];
    const sigh = segs[7];
    if (
      !Number.isFinite(width) ||
      !Number.isFinite(height) ||
      !Number.isFinite(count) ||
      !Number.isFinite(cols) ||
      !Number.isFinite(rows) ||
      width < 40 ||
      height < 24 ||
      count <= 0 ||
      cols <= 0 ||
      rows <= 0 ||
      !sigh
    ) {
      continue;
    }
    levels.push({
      levelIdx: i - 1,
      width,
      height,
      count,
      cols,
      rows,
      intervalMs: Number.isFinite(intervalMs) && intervalMs > 0 ? intervalMs : 0,
      name: name || 'M$M',
      sigh,
    });
  }

  return levels.length > 0 ? { baseTemplate, levels } : null;
}

function buildYouTubeSheetUrl(
  baseTemplate: string,
  level: YouTubeStoryboardLevel,
  sheetIdx: number,
): string | null {
  const sheetName = level.name.includes('$M')
    ? level.name.replace(/\$M/g, String(sheetIdx))
    : `M${sheetIdx}`;
  const raw = baseTemplate
    .replace(/\$L/g, String(level.levelIdx))
    .replace(/\$N/g, sheetName);

  const safeUrl = isAllowedStoryboardUrl(raw);
  if (!safeUrl) return null;
  safeUrl.searchParams.set('sigh', level.sigh);
  return safeUrl.toString();
}

async function captureYouTubeStoryboardFrame(
  video: VideoMeta,
  targetSec: number,
): Promise<VideoFrameCaptureResult> {
  if (!video.storyboardSpec) return { ok: false };
  const parsed = parseYouTubeStoryboardSpec(video.storyboardSpec);
  if (!parsed) return { ok: false };

  const preferredSec = pickPreferredSeconds(targetSec, video.durationSec);
  // Try highest-resolution storyboard level first (e.g. L3 320x180 -> L2 160x90 -> L1)
  const orderedLevels = [...parsed.levels].sort((a, b) => b.width * b.height - a.width * a.height);

  for (const level of orderedLevels) {
    const intervalSec =
      level.intervalMs > 0
        ? level.intervalMs / 1000
        : video.durationSec && video.durationSec > 0
          ? video.durationSec / Math.max(1, level.count)
          : 0;
    if (intervalSec <= 0) continue;

    const frameIdx = Math.min(
      level.count - 1,
      Math.max(0, Math.round(preferredSec / intervalSec)),
    );
    const perSheet = level.cols * level.rows;
    const sheetIdx = Math.floor(frameIdx / perSheet);
    const inSheet = frameIdx % perSheet;
    const row = Math.floor(inSheet / level.cols);
    const col = inSheet % level.cols;

    const sheetUrl = buildYouTubeSheetUrl(parsed.baseTemplate, level, sheetIdx);
    if (!sheetUrl) continue;

    const blob = await fetchStoryboardSheetBlob(sheetUrl);
    if (!blob) continue;

    const cropped = await cropTileFromSheet(
      blob,
      col * level.width,
      row * level.height,
      level.width,
      level.height,
    );
    if (!cropped) continue;

    return {
      ok: true,
      dataUrl: cropped.dataUrl,
      width: cropped.width,
      height: cropped.height,
      quality: 'storyboard',
      actualTimeSec: Math.round(frameIdx * intervalSec),
    };
  }

  return { ok: false };
}

/**
 * Capture a preview frame for a Bilibili or YouTube video at `seconds` using the platform's
 * native storyboard/videoshot sprite sheet without touching the active `<video>` player.
 */
export async function captureVideoStoryboardFrame(
  video: VideoMeta | undefined,
  seconds: number,
): Promise<VideoFrameCaptureResult> {
  if (!video || !Number.isFinite(seconds) || seconds < 0) {
    return { ok: false };
  }
  if (video.platform === 'bilibili') {
    return captureBilibiliStoryboardFrame(video, seconds);
  }
  if (video.platform === 'youtube') {
    return captureYouTubeStoryboardFrame(video, seconds);
  }
  return { ok: false };
}
