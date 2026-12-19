import { useEffect, useState } from 'react';
import { supportsChromeFaviconEndpoint } from './browserEnv';

const FAVICON_CACHE_MAX = 64;
const FAVICON_MAX_BYTES = 64 * 1024;
const FAVICON_TIMEOUT_MS = 3000;

const ALLOWED_IMAGE_MIMES = new Set([
  'image/png',
  'image/ico',
  'image/x-icon',
  'image/vnd.microsoft.icon',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
  'image/svg+xml',
]);

// Frontend in-memory cache for Firefox data-URI favicons (never written to chrome.storage)
const clientFaviconCache = new Map<string, string>();
// Background in-memory cache for fetched favicons
const bgFaviconCache = new Map<string, string | null>();
const bgFaviconInflight = new Map<string, Promise<string | null>>();

function setLru<K, V>(map: Map<K, V>, key: K, val: V, max: number): void {
  if (map.has(key)) map.delete(key);
  map.set(key, val);
  while (map.size > max) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
}

function isPrivateOrLoopbackHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!h || h === 'localhost' || h.endsWith('.local') || h.endsWith('.localhost')) return true;
  if (h === '::1' || h === '0.0.0.0') return true;
  if (/^127\./.test(h)) return true;
  if (/^10\./.test(h)) return true;
  if (/^192\.168\./.test(h)) return true;
  if (/^169\.254\./.test(h)) return true;
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(h)) return true;
  if (/^fc|^fd|^fe80:/i.test(h)) return true;
  return false;
}

function bytesToBase64(bytes: Uint8Array): string {
  const CHUNK = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += CHUNK) {
    const slice = bytes.subarray(i, Math.min(i + CHUNK, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

/**
 * Background helper (used only on Firefox where `/_favicon/` is unavailable):
 * fetches a remote favicon over HTTPS/HTTP with strict SSRF/size/MIME limits
 * and returns a CSP-safe `data:` URL kept strictly in memory.
 */
export async function fetchFaviconAsDataUrl(rawUrl: string): Promise<string | null> {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  if (rawUrl.startsWith('data:image/')) {
    return rawUrl.length <= FAVICON_MAX_BYTES * 1.4 ? rawUrl : null;
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
  if (isPrivateOrLoopbackHost(parsed.hostname)) return null;

  const href = parsed.toString();
  if (bgFaviconCache.has(href)) {
    return bgFaviconCache.get(href) ?? null;
  }
  const existing = bgFaviconInflight.get(href);
  if (existing) return existing;

  const task = (async (): Promise<string | null> => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), FAVICON_TIMEOUT_MS);
    try {
      const res = await fetch(href, {
        credentials: 'omit',
        redirect: 'follow',
        signal: ctrl.signal,
      });
      if (!res.ok) {
        setLru(bgFaviconCache, href, null, FAVICON_CACHE_MAX);
        return null;
      }
      // Re-validate post-redirect final URL to block 302 redirects to loopback/private hosts
      if (res.url) {
        try {
          const finalUrl = new URL(res.url);
          if (
            (finalUrl.protocol !== 'https:' && finalUrl.protocol !== 'http:') ||
            isPrivateOrLoopbackHost(finalUrl.hostname)
          ) {
            setLru(bgFaviconCache, href, null, FAVICON_CACHE_MAX);
            return null;
          }
        } catch {
          setLru(bgFaviconCache, href, null, FAVICON_CACHE_MAX);
          return null;
        }
      }
      const contentType = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (!ALLOWED_IMAGE_MIMES.has(contentType)) {
        setLru(bgFaviconCache, href, null, FAVICON_CACHE_MAX);
        return null;
      }
      const clHeader = res.headers.get('content-length');
      if (clHeader && Number(clHeader) > FAVICON_MAX_BYTES) {
        setLru(bgFaviconCache, href, null, FAVICON_CACHE_MAX);
        return null;
      }
      const buf = await res.arrayBuffer();
      if (buf.byteLength === 0 || buf.byteLength > FAVICON_MAX_BYTES) {
        setLru(bgFaviconCache, href, null, FAVICON_CACHE_MAX);
        return null;
      }
      const dataUrl = `data:${contentType};base64,${bytesToBase64(new Uint8Array(buf))}`;
      setLru(bgFaviconCache, href, dataUrl, FAVICON_CACHE_MAX);
      return dataUrl;
    } catch {
      setLru(bgFaviconCache, href, null, FAVICON_CACHE_MAX);
      return null;
    } finally {
      clearTimeout(timer);
      bgFaviconInflight.delete(href);
    }
  })();

  bgFaviconInflight.set(href, task);
  return task;
}

/**
 * Synchronously resolve a CSP-safe favicon URL (`img-src 'self' data: blob:`).
 * - Chrome / Edge: returns same-origin `/_favicon/` URL (or inline `data:` URL).
 * - Firefox: returns inline `data:` URL or cached data URI; otherwise empty string so UI shows fallback icon.
 */
export function resolveStaticFaviconSrc(pageUrl: string, favIconUrl?: string): string {
  if (favIconUrl && favIconUrl.startsWith('data:image/')) return favIconUrl;
  if (supportsChromeFaviconEndpoint()) {
    if (!pageUrl) return '';
    return `${chrome.runtime.getURL('/_favicon/')}?pageUrl=${encodeURIComponent(pageUrl)}&size=32`;
  }
  if (favIconUrl && clientFaviconCache.has(favIconUrl)) {
    return clientFaviconCache.get(favIconUrl) || '';
  }
  return '';
}

/**
 * React hook for active page favicon display (`ContextCard`).
 * On Chrome/Edge, uses `/_favicon/` synchronously with zero background traffic.
 * On Firefox, transparently resolves remote `favIconUrl` via background into a CSP-safe `data:` URL.
 */
export function useResolvedFavicon(pageUrl?: string, favIconUrl?: string): string {
  const staticSrc = resolveStaticFaviconSrc(pageUrl || '', favIconUrl);
  const fetchKey = !staticSrc && !supportsChromeFaviconEndpoint() && favIconUrl ? favIconUrl : '';
  const [asyncResult, setAsyncResult] = useState<{ key: string; src: string }>({
    key: '',
    src: '',
  });

  useEffect(() => {
    if (!fetchKey || (!fetchKey.startsWith('https://') && !fetchKey.startsWith('http://'))) {
      return;
    }

    let cancelled = false;
    chrome.runtime
      .sendMessage({ type: 'ZEPHYR_FETCH_FAVICON', url: fetchKey })
      .then((res: { ok?: boolean; dataUrl?: string } | undefined) => {
        if (cancelled) return;
        if (res?.ok && typeof res.dataUrl === 'string' && res.dataUrl.startsWith('data:image/')) {
          setLru(clientFaviconCache, fetchKey, res.dataUrl, FAVICON_CACHE_MAX);
          setAsyncResult({ key: fetchKey, src: res.dataUrl });
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [fetchKey]);

  if (staticSrc) return staticSrc;
  return fetchKey && asyncResult.key === fetchKey ? asyncResult.src : '';
}
