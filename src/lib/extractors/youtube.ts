import type { PageContext, VideoSubtitleSource } from '../../types';
import {
  buildDescriptionFallback,
  decodeHtmlEntities,
  formatTimestamp,
  groupSubtitleCuesToParagraphs,
  type SubtitleCue,
} from './common';

export interface YouTubeCaptionTrack {
  baseUrl?: string;
  languageCode?: string;
  kind?: string; // 'asr' for auto-generated captions
  name?: {
    simpleText?: string;
    runs?: Array<{ text?: string }>;
  };
}

export interface YouTubeMainWorldSnapshot {
  videoId?: string;
  title?: string;
  author?: string;
  durationSec?: number;
  description?: string;
  apiKey?: string;
  /** Caption tracks fetched same-origin via non-WEB InnerTube (IOS/ANDROID) inside the YouTube tab */
  innertubeCaptionTracks?: YouTubeCaptionTrack[];
  /** Caption tracks read from the WEB playerResponse (often PoToken-gated; used as fallback) */
  captionTracks?: YouTubeCaptionTrack[];
  /** Storyboard spec string from playerStoryboardSpecRenderer.spec for keyframe preview slicing */
  storyboardSpec?: string;
  /** Direct MP4 stream URL from streamingData (when available without cipher) for offscreen HD frames */
  hdStreamUrl?: string;
  domTranscriptCues?: SubtitleCue[];
}

export function parseYouTubeVideoId(rawUrl: string): string | null {
  try {
    const u = new URL(rawUrl);
    const host = u.hostname.replace(/^www\./i, '').toLowerCase();

    if (host === 'youtu.be') {
      const id = u.pathname.split('/').filter(Boolean)[0];
      return id && /^[0-9A-Za-z_-]{11}$/.test(id) ? id : null;
    }

    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com') {
      if (u.pathname === '/watch') {
        const v = u.searchParams.get('v');
        return v && /^[0-9A-Za-z_-]{11}$/.test(v) ? v : null;
      }
      const pathMatch = u.pathname.match(/^\/(shorts|live|embed)\/([0-9A-Za-z_-]{11})/);
      if (pathMatch) return pathMatch[2];
    }

    return null;
  } catch {
    return null;
  }
}

function getTrackLabel(track: YouTubeCaptionTrack): string {
  if (track.name?.simpleText) return track.name.simpleText;
  if (Array.isArray(track.name?.runs)) {
    return track.name.runs
      .map((r) => r.text || '')
      .join('')
      .trim();
  }
  return track.languageCode || '';
}

function isAutoTrack(track: YouTubeCaptionTrack): boolean {
  return track.kind === 'asr';
}

function rankYouTubeTrack(track: YouTubeCaptionTrack, preferredLang?: string): number {
  const code = (track.languageCode || '').toLowerCase();
  const auto = isAutoTrack(track);
  const pref = (preferredLang || '').toLowerCase();

  // Prefer manual captions over ASR, and match user's preferred language first
  if (pref) {
    const prefPrefix = pref.split('-')[0];
    if ((code === pref || code.startsWith(prefPrefix)) && !auto) return 0;
    if ((code === pref || code.startsWith(prefPrefix)) && auto) return 1;
  }

  const isZh = code.startsWith('zh');
  const isEn = code.startsWith('en');

  if (!auto && isZh) return 2;
  if (!auto && isEn) return 3;
  if (!auto) return 4;
  if (isZh) return 5;
  if (isEn) return 6;
  return 7;
}

function isPoTokenGatedUrl(rawUrl?: string): boolean {
  if (!rawUrl) return false;
  return /[?&]exp=xp[ev](?:&|$)/i.test(rawUrl);
}

function rankYouTubeTracks(
  tracks: YouTubeCaptionTrack[],
  preferredLang?: string,
): YouTubeCaptionTrack[] {
  const usable = tracks.filter((t) => Boolean(t?.baseUrl && t.baseUrl.trim()));
  if (usable.length === 0) return [];
  usable.sort((a, b) => {
    // Prefer non-PoToken-gated tracks first, then language & manual-over-ASR ranking
    const poDiff = Number(isPoTokenGatedUrl(a.baseUrl)) - Number(isPoTokenGatedUrl(b.baseUrl));
    if (poDiff !== 0) return poDiff;
    return rankYouTubeTrack(a, preferredLang) - rankYouTubeTrack(b, preferredLang);
  });
  return usable;
}

async function fetchBestTracksCues(
  tracks: YouTubeCaptionTrack[],
  preferredLang: string | undefined,
  includeCredentials: boolean,
  deadline: number,
): Promise<{ cues: SubtitleCue[]; track: YouTubeCaptionTrack | null }> {
  const ranked = rankYouTubeTracks(tracks, preferredLang);
  const maxAttempts = Math.min(ranked.length, 3);
  for (let i = 0; i < maxAttempts; i++) {
    const track = ranked[i];
    if (!track?.baseUrl) continue;
    if (Date.now() >= deadline) break;
    const cues = await fetchTrackCues(track.baseUrl, includeCredentials, deadline);
    if (cues.length > 0) {
      return { cues, track };
    }
  }
  return { cues: [], track: null };
}

/**
 * Parse YouTube caption payloads in either JSON3 (`fmt=json3`) or XML (`srv1`/`srv3`).
 * Runs safely in MV3 Service Worker without DOMParser.
 */
function parseYouTubeCaptionPayload(raw: string): SubtitleCue[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];

  // 1. JSON3 format
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as {
        events?: Array<{
          tStartMs?: number;
          dDurationMs?: number;
          segs?: Array<{ utf8?: string }>;
        }>;
      };
      const events = Array.isArray(parsed?.events) ? parsed.events : [];
      const cues: SubtitleCue[] = [];
      for (const ev of events) {
        if (!Array.isArray(ev?.segs) || typeof ev?.tStartMs !== 'number') continue;
        const text = ev.segs
          .map((s) => (typeof s?.utf8 === 'string' ? s.utf8 : ''))
          .join('')
          .replace(/\r?\n/g, ' ')
          .trim();
        if (!text) continue;
        const start = ev.tStartMs / 1000;
        const end = start + Math.max(0.5, (ev.dDurationMs ?? 2000) / 1000);
        cues.push({ start, end, text });
      }
      return cues;
    } catch {
      return [];
    }
  }

  // 2. XML srv3 (<p t="12340" d="3200">...) or srv1 (<text start="12.34" dur="3.2">...)
  const cues: SubtitleCue[] = [];

  if (trimmed.includes('<p ')) {
    const pRegex = /<p\b([^>]*)>([\s\S]*?)<\/p>/gi;
    let m: RegExpExecArray | null;
    while ((m = pRegex.exec(trimmed)) !== null) {
      const attrs = m[1];
      const inner = m[2].replace(/<[^>]+>/g, '');
      const tMatch = attrs.match(/\bt="(\d+(?:\.\d+)?)"/);
      if (!tMatch) continue;
      const dMatch = attrs.match(/\bd="(\d+(?:\.\d+)?)"/);
      const start = Number(tMatch[1]) / 1000;
      const dur = dMatch ? Number(dMatch[1]) / 1000 : 2;
      const text = decodeHtmlEntities(inner).replace(/\s+/g, ' ').trim();
      if (text) cues.push({ start, end: start + Math.max(0.5, dur), text });
    }
    if (cues.length > 0) return cues;
  }

  const textRegex = /<text\b([^>]*)>([\s\S]*?)<\/text>/gi;
  let m: RegExpExecArray | null;
  while ((m = textRegex.exec(trimmed)) !== null) {
    const attrs = m[1];
    const inner = m[2].replace(/<[^>]+>/g, '');
    const startMatch = attrs.match(/\bstart="(\d+(?:\.\d+)?)"/);
    if (!startMatch) continue;
    const durMatch = attrs.match(/\bdur="(\d+(?:\.\d+)?)"/);
    const start = Number(startMatch[1]);
    const dur = durMatch ? Number(durMatch[1]) : 2;
    const text = decodeHtmlEntities(inner).replace(/\s+/g, ' ').trim();
    if (text) cues.push({ start, end: start + Math.max(0.5, dur), text });
  }

  return cues;
}

/** Total wall-clock budget for one YouTube extraction across all channels. */
const EXTRACTION_BUDGET_MS = 25000;

/**
 * Fetch and read the body as text under one timeout (the body read is covered too, so a stalled
 * response can't hang extraction), capped by the overall extraction deadline.
 */
async function fetchTextWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  deadline: number,
): Promise<{ ok: boolean; text: string } | null> {
  const remaining = Math.min(timeoutMs, deadline - Date.now());
  if (remaining <= 0) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), remaining);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    if (!res.ok) return { ok: false, text: '' };
    return { ok: true, text: await res.text() };
  } finally {
    clearTimeout(timer);
  }
}

/** Only send YouTube cookies to YouTube's own caption endpoint (snapshot URLs come from a page-controlled world). */
function isTrustedTimedTextUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    return (
      u.protocol === 'https:' &&
      (u.hostname === 'www.youtube.com' || u.hostname === 'm.youtube.com' || u.hostname === 'youtube.com') &&
      u.pathname.startsWith('/api/timedtext')
    );
  } catch {
    return false;
  }
}

async function fetchTrackCues(
  baseUrl: string,
  includeCredentials: boolean,
  deadline: number,
): Promise<SubtitleCue[]> {
  if (includeCredentials && !isTrustedTimedTextUrl(baseUrl)) return [];
  const candidates: string[] = [];
  try {
    const u = new URL(baseUrl);
    u.searchParams.set('fmt', 'json3');
    candidates.push(u.toString());
  } catch {
    // ignore
  }
  candidates.push(baseUrl);

  for (const targetUrl of candidates) {
    try {
      const res = await fetchTextWithTimeout(
        targetUrl,
        { credentials: includeCredentials ? 'include' : 'omit' },
        8000,
        deadline,
      );
      if (!res) break; // extraction budget exhausted
      if (!res.ok) continue;
      const raw = res.text;
      if (!raw.trim()) continue;
      const cues = parseYouTubeCaptionPayload(raw);
      if (cues.length > 0) return cues;
    } catch {
      // try next format
    }
  }
  return [];
}

interface InnerTubePlayerResponse {
  videoDetails?: {
    videoId?: string;
    title?: string;
    author?: string;
    lengthSeconds?: string;
    shortDescription?: string;
  };
  captions?: {
    playerCaptionsTracklistRenderer?: {
      captionTracks?: YouTubeCaptionTrack[];
    };
  };
  storyboards?: {
    playerStoryboardSpecRenderer?: {
      spec?: string;
    };
  };
  streamingData?: {
    formats?: Array<{ url?: string; mimeType?: string; width?: number; height?: number }>;
    adaptiveFormats?: Array<{ url?: string; mimeType?: string; width?: number; height?: number }>;
  };
}

interface InnerTubeClientSpec {
  clientName: string;
  clientVersion: string;
  extra?: Record<string, unknown>;
}

const INNERTUBE_CLIENTS: InnerTubeClientSpec[] = [
  {
    clientName: 'IOS',
    clientVersion: '20.10.4',
    extra: { deviceModel: 'iPhone16,2', osName: 'iOS', osVersion: '18.3.0' },
  },
  {
    clientName: 'ANDROID',
    clientVersion: '20.10.38',
    extra: { androidSdkVersion: 35, osName: 'Android', osVersion: '15' },
  },
];

async function fetchInnerTubePlayer(
  videoId: string,
  client: InnerTubeClientSpec,
  deadline: number,
): Promise<InnerTubePlayerResponse | null> {
  // Never pass the WEB INNERTUBE_API_KEY to IOS/ANDROID clients — it triggers LOGIN_REQUIRED
  const endpoint = 'https://www.youtube.com/youtubei/v1/player?prettyPrint=false';

  try {
    const res = await fetchTextWithTimeout(
      endpoint,
      {
        method: 'POST',
        credentials: 'omit',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          videoId,
          context: {
            client: {
              clientName: client.clientName,
              clientVersion: client.clientVersion,
              hl: 'en',
              gl: 'US',
              ...client.extra,
            },
          },
        }),
      },
      8000,
      deadline,
    );
    if (!res?.ok) return null;
    const json = JSON.parse(res.text) as InnerTubePlayerResponse;
    if (json?.videoDetails?.videoId && json.videoDetails.videoId !== videoId) {
      return null;
    }
    return json;
  } catch {
    return null;
  }
}

/**
 * Extract YouTube video metadata and transcript.
 * Designed to run in the Extension Background Service Worker (bypassing CORS & CSP)
 * with optional MAIN-world snapshot data collected from the active YouTube tab.
 */
export async function extractYouTubeVideo(opts: {
  url: string;
  videoId: string;
  maxChars: number;
  tabTitle?: string;
  preferredLang?: string;
  snapshot?: YouTubeMainWorldSnapshot | null;
}): Promise<Omit<PageContext, 'tabId' | 'favIconUrl'>> {
  const { url, videoId, maxChars, tabTitle, preferredLang, snapshot } = opts;

  let title =
    snapshot?.title ||
    (tabTitle ? tabTitle.replace(/\s*-\s*YouTube$/i, '').trim() : '') ||
    'YouTube Video';
  let author = snapshot?.author;
  let durationSec = snapshot?.durationSec;
  let description = snapshot?.description;
  let storyboardSpec = snapshot?.storyboardSpec;
  let hdStreamUrl = snapshot?.hdStreamUrl;

  const mergeDetails = (details?: InnerTubePlayerResponse['videoDetails']) => {
    if (!details) return;
    if (details.title && (!title || title === 'YouTube Video')) title = details.title;
    if (details.author && !author) author = details.author;
    if (details.lengthSeconds && !durationSec) {
      const parsed = Number(details.lengthSeconds);
      if (Number.isFinite(parsed) && parsed > 0) durationSec = parsed;
    }
    if (details.shortDescription && (!description || details.shortDescription.length > description.length)) {
      description = details.shortDescription;
    }
  };

  const deadline = Date.now() + EXTRACTION_BUDGET_MS;
  let cues: SubtitleCue[] = [];
  let chosenTrack: YouTubeCaptionTrack | null = null;
  let sawAnyTrack = false;

  // Channel 1: Same-origin InnerTube tracks (IOS -> ANDROID) collected inside the YouTube tab
  // Avoids Chrome attaching `Origin: chrome-extension://...` (which triggers HTTP 403 on YouTube)
  if (Array.isArray(snapshot?.innertubeCaptionTracks) && snapshot.innertubeCaptionTracks.length > 0) {
    sawAnyTrack = true;
    const picked = await fetchBestTracksCues(snapshot.innertubeCaptionTracks, preferredLang, false, deadline);
    if (picked.cues.length > 0) {
      cues = picked.cues;
      chosenTrack = picked.track;
    }
  }

  // Channel 3: WEB captionTracks from MAIN-world playerResponse snapshot (works when PoToken is absent or cookie-authenticated)
  if (cues.length === 0 && Array.isArray(snapshot?.captionTracks) && snapshot.captionTracks.length > 0) {
    sawAnyTrack = true;
    const picked = await fetchBestTracksCues(snapshot.captionTracks, preferredLang, true, deadline);
    if (picked.cues.length > 0) {
      cues = picked.cues;
      chosenTrack = picked.track;
    }
  }

  // Channel 4: Already-rendered transcript panel cues in DOM (if the user opened YouTube's transcript panel)
  if (cues.length === 0 && Array.isArray(snapshot?.domTranscriptCues) && snapshot.domTranscriptCues.length > 0) {
    cues = snapshot.domTranscriptCues;
  }

  // Channel 2 (last resort): Background InnerTube (IOS -> ANDROID, keyless & cookie-less).
  // Usually 403s from the extension origin, so it only runs with whatever budget is left.
  if (cues.length === 0) {
    for (const client of INNERTUBE_CLIENTS) {
      if (Date.now() >= deadline) break;
      const playerRes = await fetchInnerTubePlayer(videoId, client, deadline);
      if (!playerRes) continue;
      mergeDetails(playerRes.videoDetails);
      if (!storyboardSpec && playerRes.storyboards?.playerStoryboardSpecRenderer?.spec) {
        storyboardSpec = playerRes.storyboards.playerStoryboardSpecRenderer.spec;
      }
      const tracks = playerRes.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
      if (tracks.length > 0) {
        sawAnyTrack = true;
        const picked = await fetchBestTracksCues(tracks, preferredLang, false, deadline);
        if (picked.cues.length > 0) {
          cues = picked.cues;
          chosenTrack = picked.track;
          break;
        }
      }
    }
  }

  if (cues.length > 0) {
    const grouped = groupSubtitleCuesToParagraphs(cues, maxChars);
    const subtitleSource: VideoSubtitleSource = chosenTrack
      ? isAutoTrack(chosenTrack)
        ? 'auto'
        : 'manual'
      : 'auto';
    return {
      url,
      title,
      siteName: 'YouTube',
      byline: author,
      excerpt: description?.slice(0, 240) || undefined,
      content: grouped.content,
      paragraphs: grouped.paragraphs,
      charCount: grouped.content.length,
      truncated: grouped.truncated,
      extractedAt: Date.now(),
      contentType: 'video',
      video: {
        platform: 'youtube',
        videoId,
        storyboardSpec,
        hdStreamUrl,
        author,
        durationSec,
        subtitleSource,
        subtitleLang: chosenTrack ? getTrackLabel(chosenTrack) : undefined,
      },
    };
  }

  // Fallback: video metadata + description
  const extraLines: string[] = [];
  if (author) extraLines.push(`Channel: ${author}`);
  if (durationSec) extraLines.push(`Duration: ${formatTimestamp(durationSec)}`);
  const descFallback = buildDescriptionFallback(description, extraLines, maxChars);

  return {
    url,
    title,
    siteName: 'YouTube',
    byline: author,
    excerpt: description?.slice(0, 240) || undefined,
    content: descFallback.content,
    paragraphs: descFallback.paragraphs,
    charCount: descFallback.content.length,
    truncated: descFallback.truncated,
    extractedAt: Date.now(),
    contentType: 'video',
    video: {
      platform: 'youtube',
      videoId,
      storyboardSpec,
      hdStreamUrl,
      author,
      durationSec,
      subtitleSource: descFallback.paragraphs.length > 0 ? 'description' : 'none',
      issue: sawAnyTrack ? 'fetch_failed' : 'no_subtitles',
    },
  };
}
