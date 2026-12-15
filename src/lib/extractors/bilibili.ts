import type { PageContext, VideoSubtitleSource } from '../../types';
import {
  buildDescriptionFallback,
  formatTimestamp,
  groupSubtitleCuesToParagraphs,
  type SubtitleCue,
} from './common';

export interface BilibiliVideoRef {
  bvid?: string;
  aid?: number;
  page: number;
}

const MIXIN_KEY_ENC_TAB = [
  46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35, 27, 43, 5, 49,
  33, 9, 42, 19, 29, 28, 14, 39, 12, 38, 41, 13, 37, 48, 7, 16, 24, 55, 40,
  61, 26, 17, 0, 1, 60, 51, 30, 4, 22, 25, 54, 21, 56, 59, 6, 63, 57, 62, 11,
  36, 20, 34, 44, 52,
];

interface CachedWbiKeys {
  mixinKey: string;
  isLogin: boolean;
  fetchedAt: number;
}

let cachedWbi: CachedWbiKeys | null = null;

async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = 8000,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Pure TypeScript UTF-8 MD5 for Bilibili WBI signing (zero runtime dependencies).
 */
function md5(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const len = bytes.length;
  const numWords = (((len + 8) >>> 6) + 1) * 16;
  const words = new Uint32Array(numWords);

  for (let i = 0; i < len; i++) {
    words[i >>> 2] |= bytes[i] << ((i % 4) * 8);
  }
  words[len >>> 2] |= 0x80 << ((len % 4) * 8);
  words[numWords - 2] = (len << 3) >>> 0;
  words[numWords - 1] = len >>> 29;

  const rotl = (v: number, s: number) => (v << s) | (v >>> (32 - s));
  const add = (x: number, y: number) => (x + y) >>> 0;

  const ff = (a: number, b: number, c: number, d: number, x: number, s: number, t: number) =>
    add(rotl(add(add(a, (b & c) | (~b & d)), add(x, t)), s), b);
  const gg = (a: number, b: number, c: number, d: number, x: number, s: number, t: number) =>
    add(rotl(add(add(a, (b & d) | (c & ~d)), add(x, t)), s), b);
  const hh = (a: number, b: number, c: number, d: number, x: number, s: number, t: number) =>
    add(rotl(add(add(a, b ^ c ^ d), add(x, t)), s), b);
  const ii = (a: number, b: number, c: number, d: number, x: number, s: number, t: number) =>
    add(rotl(add(add(a, c ^ (b | ~d)), add(x, t)), s), b);

  let a = 0x67452301;
  let b = 0xefcdab89;
  let c = 0x98badcfe;
  let d = 0x10325476;

  for (let k = 0; k < numWords; k += 16) {
    const aa = a;
    const bb = b;
    const cc = c;
    const dd = d;

    a = ff(a, b, c, d, words[k], 7, 0xd76aa478);
    d = ff(d, a, b, c, words[k + 1], 12, 0xe8c7b756);
    c = ff(c, d, a, b, words[k + 2], 17, 0x242070db);
    b = ff(b, c, d, a, words[k + 3], 22, 0xc1bdceee);
    a = ff(a, b, c, d, words[k + 4], 7, 0xf57c0faf);
    d = ff(d, a, b, c, words[k + 5], 12, 0x4787c62a);
    c = ff(c, d, a, b, words[k + 6], 17, 0xa8304613);
    b = ff(b, c, d, a, words[k + 7], 22, 0xfd469501);
    a = ff(a, b, c, d, words[k + 8], 7, 0x698098d8);
    d = ff(d, a, b, c, words[k + 9], 12, 0x8b44f7af);
    c = ff(c, d, a, b, words[k + 10], 17, 0xffff5bb1);
    b = ff(b, c, d, a, words[k + 11], 22, 0x895cd7be);
    a = ff(a, b, c, d, words[k + 12], 7, 0x6b901122);
    d = ff(d, a, b, c, words[k + 13], 12, 0xfd987193);
    c = ff(c, d, a, b, words[k + 14], 17, 0xa679438e);
    b = ff(b, c, d, a, words[k + 15], 22, 0x49b40821);

    a = gg(a, b, c, d, words[k + 1], 5, 0xf61e2562);
    d = gg(d, a, b, c, words[k + 6], 9, 0xc040b340);
    c = gg(c, d, a, b, words[k + 11], 14, 0x265e5a51);
    b = gg(b, c, d, a, words[k], 20, 0xe9b6c7aa);
    a = gg(a, b, c, d, words[k + 5], 5, 0xd62f105d);
    d = gg(d, a, b, c, words[k + 10], 9, 0x02441453);
    c = gg(c, d, a, b, words[k + 15], 14, 0xd8a1e681);
    b = gg(b, c, d, a, words[k + 4], 20, 0xe7d3fbc8);
    a = gg(a, b, c, d, words[k + 9], 5, 0x21e1cde6);
    d = gg(d, a, b, c, words[k + 14], 9, 0xc33707d6);
    c = gg(c, d, a, b, words[k + 3], 14, 0xf4d50d87);
    b = gg(b, c, d, a, words[k + 8], 20, 0x455a14ed);
    a = gg(a, b, c, d, words[k + 13], 5, 0xa9e3e905);
    d = gg(d, a, b, c, words[k + 2], 9, 0xfcefa3f8);
    c = gg(c, d, a, b, words[k + 7], 14, 0x676f02d9);
    b = gg(b, c, d, a, words[k + 12], 20, 0x8d2a4c8a);

    a = hh(a, b, c, d, words[k + 5], 4, 0xfffa3942);
    d = hh(d, a, b, c, words[k + 8], 11, 0x8771f681);
    c = hh(c, d, a, b, words[k + 11], 16, 0x6d9d6122);
    b = hh(b, c, d, a, words[k + 14], 23, 0xfde5380c);
    a = hh(a, b, c, d, words[k + 1], 4, 0xa4beea44);
    d = hh(d, a, b, c, words[k + 4], 11, 0x4bdecfa9);
    c = hh(c, d, a, b, words[k + 7], 16, 0xf6bb4b60);
    b = hh(b, c, d, a, words[k + 10], 23, 0xbebfbc70);
    a = hh(a, b, c, d, words[k + 13], 4, 0x289b7ec6);
    d = hh(d, a, b, c, words[k], 11, 0xeaa127fa);
    c = hh(c, d, a, b, words[k + 3], 16, 0xd4ef3085);
    b = hh(b, c, d, a, words[k + 6], 23, 0x04881d05);
    a = hh(a, b, c, d, words[k + 9], 4, 0xd9d4d039);
    d = hh(d, a, b, c, words[k + 12], 11, 0xe6db99e5);
    c = hh(c, d, a, b, words[k + 15], 16, 0x1fa27cf8);
    b = hh(b, c, d, a, words[k + 2], 23, 0xc4ac5665);

    a = ii(a, b, c, d, words[k], 6, 0xf4292244);
    d = ii(d, a, b, c, words[k + 7], 10, 0x432aff97);
    c = ii(c, d, a, b, words[k + 14], 15, 0xab9423a7);
    b = ii(b, c, d, a, words[k + 5], 21, 0xfc93a039);
    a = ii(a, b, c, d, words[k + 12], 6, 0x655b59c3);
    d = ii(d, a, b, c, words[k + 3], 10, 0x8f0ccc92);
    c = ii(c, d, a, b, words[k + 10], 15, 0xffeff47d);
    b = ii(b, c, d, a, words[k + 1], 21, 0x85845dd1);
    a = ii(a, b, c, d, words[k + 8], 6, 0x6fa87e4f);
    d = ii(d, a, b, c, words[k + 15], 10, 0xfe2ce6e0);
    c = ii(c, d, a, b, words[k + 6], 15, 0xa3014314);
    b = ii(b, c, d, a, words[k + 13], 21, 0x4e0811a1);
    a = ii(a, b, c, d, words[k + 4], 6, 0xf7537e82);
    d = ii(d, a, b, c, words[k + 11], 10, 0xbd3af235);
    c = ii(c, d, a, b, words[k + 2], 15, 0x2ad7d2bb);
    b = ii(b, c, d, a, words[k + 9], 21, 0xeb86d391);

    a = add(a, aa);
    b = add(b, bb);
    c = add(c, cc);
    d = add(d, dd);
  }

  const toHex = (v: number) =>
    [0, 8, 16, 24].map((shift) => ((v >>> shift) & 0xff).toString(16).padStart(2, '0')).join('');
  return toHex(a) + toHex(b) + toHex(c) + toHex(d);
}

export function parseBilibiliUrl(rawUrl: string): BilibiliVideoRef | null {
  try {
    const u = new URL(rawUrl);
    if (!/(^|\.)bilibili\.com$/i.test(u.hostname)) return null;

    const pNum = Math.max(1, parseInt(u.searchParams.get('p') || '1', 10) || 1);

    const bvMatch = u.pathname.match(/\/video\/(BV[0-9A-Za-z]+)/i);
    if (bvMatch) {
      return { bvid: bvMatch[1], page: pNum };
    }

    const avMatch = u.pathname.match(/\/video\/av(\d+)/i);
    if (avMatch) {
      return { aid: Number(avMatch[1]), page: pNum };
    }

    // Watchlater / medialist URLs that pass bvid in query
    const queryBv = u.searchParams.get('bvid');
    if (queryBv && /^BV[0-9A-Za-z]+$/i.test(queryBv)) {
      return { bvid: queryBv, page: pNum };
    }

    return null;
  } catch {
    return null;
  }
}

async function getWbiKeys(forceRefresh = false): Promise<{ mixinKey: string; isLogin: boolean }> {
  const now = Date.now();
  // Use a short TTL when logged out so logging into Bilibili and retrying works immediately
  const ttlMs = cachedWbi?.isLogin ? 20 * 60 * 1000 : 30 * 1000;
  if (!forceRefresh && cachedWbi && now - cachedWbi.fetchedAt < ttlMs) {
    return { mixinKey: cachedWbi.mixinKey, isLogin: cachedWbi.isLogin };
  }

  const res = await fetchWithTimeout(
    'https://api.bilibili.com/x/web-interface/nav',
    { credentials: 'include' },
    8000,
  );
  if (!res.ok) {
    if (forceRefresh) cachedWbi = null;
    return { mixinKey: forceRefresh ? '' : cachedWbi?.mixinKey || '', isLogin: false };
  }
  const json = (await res.json()) as {
    data?: {
      isLogin?: boolean;
      wbi_img?: { img_url?: string; sub_url?: string };
    };
  };

  const imgUrl = json?.data?.wbi_img?.img_url || '';
  const subUrl = json?.data?.wbi_img?.sub_url || '';
  const imgKey = imgUrl.split('/').pop()?.split('.')[0] || '';
  const subKey = subUrl.split('/').pop()?.split('.')[0] || '';
  const raw = imgKey + subKey;
  const mixinKey = MIXIN_KEY_ENC_TAB.map((idx) => raw[idx] || '')
    .join('')
    .slice(0, 32);
  const isLogin = Boolean(json?.data?.isLogin);

  if (mixinKey.length === 32) {
    cachedWbi = { mixinKey, isLogin, fetchedAt: now };
  }
  return { mixinKey, isLogin };
}

function signWbiParams(
  params: Record<string, string | number>,
  mixinKey: string,
): string {
  const wts = Math.floor(Date.now() / 1000);
  const merged: Record<string, string> = {};
  for (const [k, v] of Object.entries({ ...params, wts })) {
    merged[k] = String(v).replace(/[!'()*]/g, '');
  }
  const sortedKeys = Object.keys(merged).sort();
  const query = sortedKeys
    .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(merged[k])}`)
    .join('&');
  const wRid = md5(query + mixinKey);
  return `${query}&w_rid=${wRid}`;
}

interface BiliSubtitleTrack {
  id?: number;
  id_str?: string;
  lan?: string;
  lan_doc?: string;
  subtitle_url?: string;
  ai_type?: number;
  ai_status?: number;
}

const TRUSTED_BILI_SUBTITLE_HOST_RE = /(^|\.)(hdslb\.com|bilibili\.com|biliapi\.net)$/i;

function normalizeBiliSubtitleUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed === '/') return null;
  const candidate = trimmed.startsWith('//')
    ? `https:${trimmed}`
    : trimmed.startsWith('http://')
      ? trimmed.replace(/^http:\/\//i, 'https://')
      : trimmed;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:') return null;
    if (!TRUSTED_BILI_SUBTITLE_HOST_RE.test(parsed.hostname)) return null;
    return parsed.href;
  } catch {
    return null;
  }
}

/**
 * Verify that a Bilibili subtitle track URL is valid and, when it embeds an AI subtitle
 * `<aid><cid><32-hex>` identifier in `/bfs/ai_subtitle/prod/`, strictly belongs to the
 * current video's `aid` + `cid` (fail-closed guard against cross-video subtitle poisoning).
 */
function isTrustedBiliSubtitleTrack(
  track: BiliSubtitleTrack | null | undefined,
  aid?: number,
  cid?: number,
): boolean {
  if (!track?.subtitle_url) return false;
  const normalized = normalizeBiliSubtitleUrl(track.subtitle_url);
  if (!normalized) return false;

  if (aid && cid) {
    try {
      const { pathname } = new URL(normalized);
      const aiMatch = pathname.match(/\/bfs\/ai_subtitle\/prod\/([0-9a-f]+)(?:\.[a-z0-9]+)?$/i);
      if (aiMatch) {
        const token = aiMatch[1];
        const expectedId = `${aid}${cid}`;
        // Avoid mistaking a bare 40-char SHA-1 hash for `<8-digit-id><32-hex>` when aid+cid isn't 8 digits
        if (token.length > 32 && !(token.length === 40 && expectedId.length !== 8)) {
          const idPrefix = token.slice(0, token.length - 32);
          if (/^\d{6,}$/.test(idPrefix) && idPrefix !== expectedId) {
            return false;
          }
        }
      }
    } catch {
      return false;
    }
  }

  return true;
}

function isAiTrack(track: BiliSubtitleTrack): boolean {
  const lan = (track.lan || '').toLowerCase();
  const doc = (track.lan_doc || '').toLowerCase();
  return lan.startsWith('ai-') || doc.includes('自动') || doc.includes('ai') || track.ai_type === 1;
}

function rankBiliTrack(track: BiliSubtitleTrack): number {
  const lan = (track.lan || '').toLowerCase();
  const ai = isAiTrack(track);
  const isZh = lan.includes('zh') || lan.includes('cn');
  const isEn = lan.includes('en');

  if (isZh && !ai) return 0;
  if (isZh && ai) return 1;
  if (isEn && !ai) return 2;
  if (isEn && ai) return 3;
  if (!ai) return 4;
  return 5;
}

function pickBestBiliTrack(tracks: BiliSubtitleTrack[]): BiliSubtitleTrack | null {
  const usable = tracks.filter((t) => Boolean(t?.subtitle_url && t.subtitle_url.trim()));
  if (usable.length === 0) return null;
  usable.sort((a, b) => {
    const rankDiff = rankBiliTrack(a) - rankBiliTrack(b);
    if (rankDiff !== 0) return rankDiff;
    const lanDiff = (a.lan || '').localeCompare(b.lan || '');
    if (lanDiff !== 0) return lanDiff;
    return String(a.id_str ?? a.id ?? '').localeCompare(String(b.id_str ?? b.id ?? ''));
  });
  return usable[0];
}

interface BiliViewData {
  bvid?: string;
  aid?: number;
  cid?: number;
  title?: string;
  desc?: string;
  duration?: number;
  owner?: { name?: string };
  pages?: Array<{
    page?: number;
    cid?: number;
    part?: string;
    duration?: number;
  }>;
  subtitle?: {
    list?: BiliSubtitleTrack[];
  };
}

interface BiliPlayerV2Response {
  code?: number;
  data?: {
    aid?: number;
    cid?: number;
    bvid?: string;
    need_login_subtitle?: boolean;
    subtitle?: { subtitles?: BiliSubtitleTrack[] };
  };
}

interface BiliSubtitleFetchOutcome {
  tracks: BiliSubtitleTrack[];
  failed: boolean;
  needLoginSubtitle?: boolean;
}

async function fetchBiliSubtitleTracks(
  aid: number,
  cid: number,
  bvid: string | undefined,
  mixinKey: string,
): Promise<BiliSubtitleFetchOutcome> {
  // Always use WBI-signed /x/player/wbi/v2 with strict identity + URL ownership validation.
  // Unsigned /x/player/v2 is intentionally NOT used as fallback because Bilibili's anti-scraping
  // downgrade may silently return HTTP 200 with subtitles from unrelated random videos.
  const requestSignedTracks = async (
    key: string,
  ): Promise<BiliSubtitleFetchOutcome & { shouldRetryWithFreshKey: boolean }> => {
    if (key.length !== 32) {
      return { tracks: [], failed: true, shouldRetryWithFreshKey: true };
    }
    const params: Record<string, string | number> = {
      aid,
      cid,
      isGaiaAvoided: 'false',
      web_location: 1315873,
    };
    if (bvid) {
      params.bvid = bvid;
    }
    const qs = signWbiParams(params, key);
    const res = await fetchWithTimeout(
      `https://api.bilibili.com/x/player/wbi/v2?${qs}`,
      { credentials: 'include' },
      8000,
    );
    if (res.status === 412) {
      return { tracks: [], failed: true, shouldRetryWithFreshKey: true };
    }
    if (!res.ok) {
      return { tracks: [], failed: true, shouldRetryWithFreshKey: false };
    }
    const json = (await res.json()) as BiliPlayerV2Response;
    if (json?.code === -352 || json?.code === -403 || json?.code === -400) {
      return { tracks: [], failed: true, shouldRetryWithFreshKey: true };
    }
    if (json?.code !== 0 || !json.data) {
      return { tracks: [], failed: true, shouldRetryWithFreshKey: false };
    }

    // Identity check: reject response if Bilibili returned metadata for another video/part
    const respAid = json.data.aid;
    const respCid = json.data.cid;
    const respBvid = json.data.bvid;
    if (
      (typeof respAid === 'number' && respAid !== aid) ||
      (typeof respCid === 'number' && respCid !== cid) ||
      (bvid && respBvid && respBvid.toLowerCase() !== bvid.toLowerCase())
    ) {
      return { tracks: [], failed: true, shouldRetryWithFreshKey: false };
    }

    const needLoginSubtitle =
      typeof json.data.need_login_subtitle === 'boolean'
        ? json.data.need_login_subtitle
        : undefined;
    const list = json.data.subtitle?.subtitles;
    if (!Array.isArray(list)) {
      return { tracks: [], failed: false, needLoginSubtitle, shouldRetryWithFreshKey: false };
    }
    const nonEmptyCount = list.filter((t) => Boolean(t?.subtitle_url && t.subtitle_url.trim())).length;
    const trusted = list.filter((t) => isTrustedBiliSubtitleTrack(t, aid, cid));
    // If Bilibili returned non-empty subtitle URLs but all failed ownership validation, surface fetch_failed
    const rejectedAll = nonEmptyCount > 0 && trusted.length === 0;
    return {
      tracks: trusted,
      failed: rejectedAll,
      needLoginSubtitle,
      shouldRetryWithFreshKey: false,
    };
  };

  try {
    const first = await requestSignedTracks(mixinKey);
    if (first.tracks.length > 0) {
      return { tracks: first.tracks, failed: false, needLoginSubtitle: first.needLoginSubtitle };
    }
    if (first.shouldRetryWithFreshKey) {
      const refreshed = await getWbiKeys(true);
      if (refreshed.mixinKey.length === 32 && refreshed.mixinKey !== mixinKey) {
        const second = await requestSignedTracks(refreshed.mixinKey);
        return {
          tracks: second.tracks,
          failed: second.failed,
          needLoginSubtitle: second.needLoginSubtitle,
        };
      }
    }
    return {
      tracks: first.tracks,
      failed: first.failed,
      needLoginSubtitle: first.needLoginSubtitle,
    };
  } catch {
    // Fail closed and let extractBilibiliVideo fall back to description metadata
    return { tracks: [], failed: true };
  }
}

async function fetchBiliSubtitleCues(subtitleUrl: string): Promise<SubtitleCue[]> {
  const normalized = normalizeBiliSubtitleUrl(subtitleUrl);
  if (!normalized) {
    throw new Error('Untrusted or invalid Bilibili subtitle URL');
  }

  const res = await fetchWithTimeout(normalized, {}, 8000);
  if (!res.ok) {
    throw new Error(`Subtitle HTTP ${res.status}`);
  }
  const text = await res.text();
  if (text.trimStart().startsWith('<')) {
    throw new Error('Unexpected HTML response from subtitle CDN');
  }
  const json = JSON.parse(text) as {
    body?: Array<{ from?: number; to?: number; content?: string }>;
  };
  const body = Array.isArray(json?.body) ? json.body : Array.isArray(json) ? json : [];

  return body
    .map((item) => ({
      start: Number(item?.from ?? 0),
      end: Number(item?.to ?? item?.from ?? 0),
      text: typeof item?.content === 'string' ? item.content : '',
    }))
    .filter((c) => c.text.trim().length > 0);
}

const BILI_PLAYURL_CACHE_MAX = 20;
const biliPlayUrlCache = new Map<string, { url: string; fetchedAt: number }>();
const inflightBiliPlayUrl = new Map<string, Promise<string | null>>();

function cacheBiliPlayUrl(key: string, url: string) {
  if (biliPlayUrlCache.has(key)) biliPlayUrlCache.delete(key);
  biliPlayUrlCache.set(key, { url, fetchedAt: Date.now() });
  while (biliPlayUrlCache.size > BILI_PLAYURL_CACHE_MAX) {
    const oldest = biliPlayUrlCache.keys().next().value;
    if (oldest === undefined) break;
    biliPlayUrlCache.delete(oldest);
  }
}

/**
 * Fetch a progressive MP4 stream URL (480P/720P/360P, fnval=1) from Bilibili in the same-origin
 * page context so an offscreen `<video>` can silently capture HD keyframes without disturbing the
 * user's main player.
 */
export async function fetchBilibiliMp4StreamUrl(
  videoId: string,
  cid?: number,
): Promise<string | null> {
  if (!cid || cid <= 0) return null;
  const cacheKey = `${videoId}:${cid}`;
  const cached = biliPlayUrlCache.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAt < 10 * 60 * 1000) {
    return cached.url;
  }
  const inflight = inflightBiliPlayUrl.get(cacheKey);
  if (inflight) return inflight;

  const task = (async (): Promise<string | null> => {
    const baseParams: Record<string, string | number> = {
      cid,
      qn: 64,
      fnval: 1,
      fnver: 0,
      fourk: 0,
      platform: 'html5',
      high_quality: 1,
    };
    if (/^BV/i.test(videoId)) {
      baseParams.bvid = videoId;
    } else {
      const m = videoId.match(/^av(\d+)$/i);
      if (!m) return null;
      baseParams.avid = Number(m[1]);
    }

    const extractUrl = (json: unknown): string | null => {
      const d = (json as { code?: number; data?: { durl?: Array<{ url?: string }> } })?.data;
      const raw = d?.durl?.[0]?.url;
      if (typeof raw !== 'string' || !raw.trim()) return null;
      return raw.replace(/^http:\/\//i, 'https://');
    };

    try {
      const wbi = await getWbiKeys();
      if (wbi.mixinKey.length === 32) {
        const qs = signWbiParams(baseParams, wbi.mixinKey);
        const res = await fetchWithTimeout(
          `https://api.bilibili.com/x/player/wbi/playurl?${qs}`,
          { credentials: 'include' },
          8000,
        );
        if (res.ok) {
          const url = extractUrl(await res.json());
          if (url) {
            cacheBiliPlayUrl(cacheKey, url);
            return url;
          }
        }
      }
    } catch {
      // Fall through to unsigned endpoint
    }

    try {
      const qs = new URLSearchParams();
      for (const [k, v] of Object.entries(baseParams)) {
        qs.set(k, String(v));
      }
      const res = await fetchWithTimeout(
        `https://api.bilibili.com/x/player/playurl?${qs.toString()}`,
        { credentials: 'include' },
        8000,
      );
      if (res.ok) {
        const url = extractUrl(await res.json());
        if (url) {
          cacheBiliPlayUrl(cacheKey, url);
          return url;
        }
      }
    } catch {
      // ignore
    }

    return null;
  })().finally(() => {
    inflightBiliPlayUrl.delete(cacheKey);
  });

  inflightBiliPlayUrl.set(cacheKey, task);
  return task;
}

/**
 * Extract Bilibili video metadata + subtitle transcript from the active Bilibili page context.
 */
export async function extractBilibiliVideo(
  url: string,
  maxChars: number,
  fallbackTitle?: string,
): Promise<Omit<PageContext, 'tabId' | 'favIconUrl'> | null> {
  const ref = parseBilibiliUrl(url);
  if (!ref) return null;

  const viewParam = ref.bvid
    ? `bvid=${encodeURIComponent(ref.bvid)}`
    : `aid=${ref.aid}`;

  let viewData: BiliViewData | undefined;
  let isLogin = false;
  let mixinKey = '';

  const [viewResult, navResult] = await Promise.allSettled([
    fetchWithTimeout(
      `https://api.bilibili.com/x/web-interface/view?${viewParam}`,
      { credentials: 'include' },
      8000,
    ).then(async (r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return (await r.json()) as { code?: number; data?: BiliViewData };
    }),
    getWbiKeys(),
  ]);

  if (viewResult.status === 'fulfilled' && viewResult.value?.code === 0 && viewResult.value.data) {
    viewData = viewResult.value.data;
  }
  if (navResult.status === 'fulfilled') {
    mixinKey = navResult.value.mixinKey;
    isLogin = navResult.value.isLogin;
  }

  const aid = viewData?.aid ?? ref.aid;
  const bvid = viewData?.bvid ?? ref.bvid;
  const pages = Array.isArray(viewData?.pages) ? viewData.pages : [];
  const activePart = pages.find((p) => p.page === ref.page) || pages[0];
  const cid = activePart?.cid ?? viewData?.cid;

  const baseTitle =
    viewData?.title ||
    (fallbackTitle ? fallbackTitle.replace(/_哔哩哔哩_bilibili$/i, '').trim() : '') ||
    bvid ||
    'Bilibili Video';

  const isMultiPart = pages.length > 1;
  const partLabel =
    isMultiPart && activePart
      ? `P${activePart.page ?? ref.page}${activePart.part ? ` · ${activePart.part}` : ''}`
      : undefined;
  const fullTitle = partLabel ? `${baseTitle} (${partLabel})` : baseTitle;
  const author = viewData?.owner?.name;
  const durationSec = activePart?.duration ?? viewData?.duration;

  let tracks: BiliSubtitleTrack[] = [];
  let trackLookupFailed = false;
  let needLoginSubtitle: boolean | undefined;
  if (aid && cid) {
    const outcome = await fetchBiliSubtitleTracks(aid, cid, bvid, mixinKey);
    tracks = outcome.tracks;
    trackLookupFailed = outcome.failed;
    needLoginSubtitle = outcome.needLoginSubtitle;
  }
  if (tracks.length === 0 && Array.isArray(viewData?.subtitle?.list)) {
    tracks = viewData.subtitle.list.filter((t) => isTrustedBiliSubtitleTrack(t, aid, cid));
  }

  const chosen = pickBestBiliTrack(tracks);
  let subtitleFetchFailed = trackLookupFailed;
  if (chosen?.subtitle_url) {
    try {
      const cues = await fetchBiliSubtitleCues(chosen.subtitle_url);
      if (cues.length > 0) {
        const grouped = groupSubtitleCuesToParagraphs(cues, maxChars);
        const subtitleSource: VideoSubtitleSource = isAiTrack(chosen) ? 'ai' : 'manual';
        return {
          url,
          title: fullTitle,
          siteName: 'Bilibili',
          byline: author,
          excerpt: viewData?.desc?.slice(0, 240) || undefined,
          content: grouped.content,
          paragraphs: grouped.paragraphs,
          charCount: grouped.content.length,
          truncated: grouped.truncated,
          extractedAt: Date.now(),
          contentType: 'video',
          video: {
            platform: 'bilibili',
            videoId: bvid || `av${aid ?? ''}`,
            cid: cid && cid > 0 ? cid : undefined,
            author,
            durationSec,
            partLabel,
            subtitleSource,
            subtitleLang: chosen.lan_doc || chosen.lan || undefined,
          },
        };
      }
      subtitleFetchFailed = true;
    } catch {
      subtitleFetchFailed = true;
      // Fall through to description fallback below
    }
  }

  // Fallback: no usable subtitle cues available
  const extraLines: string[] = [];
  if (author) extraLines.push(`UP 主：${author}`);
  if (durationSec) extraLines.push(`视频时长：${formatTimestamp(durationSec)}`);
  if (isMultiPart && pages.length > 0) {
    const partNames = pages
      .slice(0, 20)
      .map((p) => `P${p.page}: ${p.part || ''}`)
      .join(' / ');
    extraLines.push(`分P目录：${partNames}`);
  }

  const descFallback = buildDescriptionFallback(viewData?.desc, extraLines, maxChars);
  const issue =
    needLoginSubtitle === true
      ? 'login_required'
      : subtitleFetchFailed
        ? 'fetch_failed'
        : needLoginSubtitle === false
          ? 'no_subtitles'
          : !isLogin
            ? 'login_required'
            : 'no_subtitles';

  return {
    url,
    title: fullTitle,
    siteName: 'Bilibili',
    byline: author,
    excerpt: viewData?.desc?.slice(0, 240) || undefined,
    content: descFallback.content,
    paragraphs: descFallback.paragraphs,
    charCount: descFallback.content.length,
    truncated: descFallback.truncated,
    extractedAt: Date.now(),
    contentType: 'video',
    video: {
      platform: 'bilibili',
      videoId: bvid || `av${aid ?? ''}`,
      cid: cid && cid > 0 ? cid : undefined,
      author,
      durationSec,
      partLabel,
      subtitleSource: descFallback.paragraphs.length > 0 ? 'description' : 'none',
      issue,
    },
  };
}
