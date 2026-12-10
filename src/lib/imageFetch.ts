import type { LLMImageAttachment, PageImage } from '../types';

const MAX_EDGE_PX = 1280;
const JPEG_QUALITY = 0.78;
const MAX_RAW_BYTES = 15 * 1024 * 1024;
const MAX_ENCODED_BYTES = 1200 * 1024; // ~1.2 MB per image after compression
const MAX_CONCURRENCY = 2; // Cap simultaneous bitmap decodes to prevent MV3 SW OOM

const ALLOWED_MIME: Record<string, LLMImageAttachment['mimeType']> = {
  'image/jpeg': 'image/jpeg',
  'image/jpg': 'image/jpeg',
  'image/png': 'image/png',
  'image/webp': 'image/webp',
  'image/gif': 'image/gif',
};

const LOCAL_SUFFIXES = ['.localhost', '.local', '.internal', '.lan', '.home', '.home.arpa', '.corp', '.intranet', '.localdomain'];
// Public wildcard-DNS services that resolve arbitrary embedded IPs (e.g. 192.168.1.1.nip.io)
const WILDCARD_DNS_SUFFIXES = ['.nip.io', '.sslip.io', '.xip.io', '.localtest.me', '.lvh.me'];

function isPrivateIPv4(host: string): boolean {
  const parts = host.split('.');
  if (parts.length !== 4 || !parts.every((p) => /^\d{1,3}$/.test(p))) return false;
  const [a, b] = parts.map(Number);
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true; // link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking
  if (a >= 224) return true; // multicast / reserved / broadcast
  return false;
}

/** Convert the trailing 32 bits of an IPv6 literal (hex `c0a8:101` or dotted `192.168.1.1`) into dotted IPv4. */
function embeddedIPv4(v6Tail: string): string | null {
  if (/^\d+\.\d+\.\d+\.\d+$/.test(v6Tail)) return v6Tail;
  const m = v6Tail.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i);
  if (!m) return null;
  const hi = parseInt(m[1], 16);
  const lo = parseInt(m[2], 16);
  return `${hi >> 8}.${hi & 0xff}.${lo >> 8}.${lo & 0xff}`;
}

/**
 * Best-effort SSRF guard on the URL host (the WHATWG parser has already canonicalized it, e.g.
 * `[::ffff:192.168.1.1]` → `[::ffff:c0a8:101]`, `0x7f.1` → `127.0.0.1`). DNS names that resolve to
 * private IPs cannot be detected here (no DNS API in extensions); obvious local suffixes are blocked.
 */
function isPrivateOrLocalHostname(rawHost: string): boolean {
  const host = rawHost.trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!host) return true;
  if (host === 'localhost') return true;
  if (LOCAL_SUFFIXES.some((s) => host.endsWith(s))) return true;
  if (WILDCARD_DNS_SUFFIXES.some((s) => host.endsWith(s))) return true;

  if (host.includes(':')) {
    if (host === '::' || host === '::1') return true;
    if (/^(fc|fd)/.test(host)) return true; // unique-local fc00::/7
    if (/^fe[89ab]/.test(host)) return true; // link-local fe80::/10
    if (/^ff/.test(host)) return true; // multicast
    // IPv4-mapped (::ffff:a.b.c.d / ::ffff:hhhh:hhhh), IPv4-compatible (::hhhh:hhhh) and NAT64 (64:ff9b::)
    const mapped = host.match(/^(?:::ffff:|::|64:ff9b::)(.+)$/);
    if (mapped) {
      const v4 = embeddedIPv4(mapped[1]);
      return v4 ? isPrivateIPv4(v4) : true;
    }
    return false;
  }

  if (isPrivateIPv4(host)) return true;
  // Single-label intranet names (http://nas/, http://router/)
  if (!host.includes('.')) return true;
  return false;
}

async function readResponseWithByteLimit(
  res: Response,
  maxBytes: number,
  contentType: string,
): Promise<Blob | null> {
  const lenHeader = res.headers.get('content-length');
  if (lenHeader) {
    const declared = Number(lenHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      return null;
    }
  }
  if (!res.body) {
    const blob = await res.blob();
    return blob.size > 0 && blob.size <= maxBytes ? blob : null;
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let total = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(new Uint8Array(value));
    }
  } finally {
    reader.releaseLock();
  }
  if (total === 0) return null;
  return new Blob(chunks, { type: contentType });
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

async function compressBlobToJpeg(blob: Blob): Promise<{
  mimeType: LLMImageAttachment['mimeType'];
  buffer: ArrayBuffer;
} | null> {
  try {
    if (typeof createImageBitmap !== 'function' || typeof OffscreenCanvas === 'undefined') {
      return null;
    }
    const bitmap = await createImageBitmap(blob);
    try {
      const { width, height } = bitmap;
      if (width < 40 || height < 40) return null;

      const scale = Math.min(1, MAX_EDGE_PX / Math.max(width, height));
      const targetW = Math.max(1, Math.round(width * scale));
      const targetH = Math.max(1, Math.round(height * scale));

      const canvas = new OffscreenCanvas(targetW, targetH);
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;

      // Fill white background so transparent PNGs stay readable in JPEG
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, targetW, targetH);
      ctx.drawImage(bitmap, 0, 0, targetW, targetH);

      const outBlob = await canvas.convertToBlob({
        type: 'image/jpeg',
        quality: JPEG_QUALITY,
      });
      if (outBlob.size > MAX_ENCODED_BYTES) {
        const smallerBlob = await canvas.convertToBlob({
          type: 'image/jpeg',
          quality: 0.62,
        });
        return {
          mimeType: 'image/jpeg',
          buffer: await smallerBlob.arrayBuffer(),
        };
      }
      return {
        mimeType: 'image/jpeg',
        buffer: await outBlob.arrayBuffer(),
      };
    } finally {
      bitmap.close();
    }
  } catch {
    return null;
  }
}

async function fetchSingleImage(
  img: PageImage,
  pageOrigin?: string,
): Promise<LLMImageAttachment | null> {
  // Handle inline data: URLs directly
  if (img.url.startsWith('data:image/')) {
    const match = img.url.match(/^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i);
    if (!match) return null;
    const mime = ALLOWED_MIME[match[1].toLowerCase()];
    if (!mime) return null;
    if (match[2].length * 0.75 > MAX_ENCODED_BYTES) return null;
    return { mimeType: mime, base64: match[2], alt: img.alt };
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(img.url);
  } catch {
    return null;
  }
  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    return null;
  }
  // Block SSRF to loopback, private LAN, and cloud metadata endpoints
  if (isPrivateOrLocalHostname(parsedUrl.hostname)) {
    return null;
  }

  // Only include browser cookies when fetching same-origin assets of the page being read
  const isSameOrigin = Boolean(pageOrigin && parsedUrl.origin === pageOrigin);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(parsedUrl.toString(), {
      credentials: isSameOrigin ? 'include' : 'omit',
      signal: controller.signal,
    });
    if (!res.ok) return null;

    // Re-check final redirected URL against private-network SSRF guard
    if (res.url) {
      try {
        const finalUrl = new URL(res.url);
        if (isPrivateOrLocalHostname(finalUrl.hostname)) return null;
      } catch {
        return null;
      }
    }

    const headerMime = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (headerMime && !headerMime.startsWith('image/')) return null;
    if (headerMime === 'image/svg+xml') return null;

    const blob = await readResponseWithByteLimit(res, MAX_RAW_BYTES, headerMime);
    if (!blob || blob.size === 0 || blob.size > MAX_RAW_BYTES) return null;

    const rawMime = (blob.type || headerMime).split(';')[0].trim().toLowerCase();
    if (rawMime && !rawMime.startsWith('image/')) return null;
    if (rawMime === 'image/svg+xml') return null;

    const compressed = await compressBlobToJpeg(blob);
    if (compressed && compressed.buffer.byteLength <= MAX_ENCODED_BYTES) {
      return {
        mimeType: compressed.mimeType,
        base64: arrayBufferToBase64(compressed.buffer),
        alt: img.alt,
      };
    }

    // Fallback: pass original supported format if already small enough
    const allowed = ALLOWED_MIME[rawMime];
    if (allowed && blob.size <= MAX_ENCODED_BYTES) {
      const buf = await blob.arrayBuffer();
      return {
        mimeType: allowed,
        base64: arrayBufferToBase64(buf),
        alt: img.alt,
      };
    }

    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fetch and compress up to `maxCount` page images with bounded concurrency for multimodal LLM requests.
 */
export async function preparePageImageAttachments(
  images: PageImage[],
  maxCount = 6,
  pageOrigin?: string,
): Promise<LLMImageAttachment[]> {
  if (!Array.isArray(images) || images.length === 0) return [];
  const selected = images.slice(0, Math.min(8, Math.max(1, maxCount)));
  const results: Array<LLMImageAttachment | null> = new Array(selected.length).fill(null);
  let cursor = 0;

  const worker = async () => {
    while (cursor < selected.length) {
      const idx = cursor++;
      results[idx] = await fetchSingleImage(selected[idx], pageOrigin);
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(MAX_CONCURRENCY, selected.length) }, () => worker()),
  );
  return results.filter((item): item is LLMImageAttachment => Boolean(item)).slice(0, maxCount);
}
