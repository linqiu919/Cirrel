import type { LLMImageAttachment, PageImage } from '../types';

const MAX_EDGE_PX = 1280;
const JPEG_QUALITY = 0.78;
const MAX_RAW_BYTES = 15 * 1024 * 1024;
const MAX_ENCODED_BYTES = 1200 * 1024; // ~1.2 MB per image after compression

const ALLOWED_MIME: Record<string, LLMImageAttachment['mimeType']> = {
  'image/jpeg': 'image/jpeg',
  'image/jpg': 'image/jpeg',
  'image/png': 'image/png',
  'image/webp': 'image/webp',
  'image/gif': 'image/gif',
};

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

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(img.url, {
      credentials: 'include',
      signal: controller.signal,
    });
    if (!res.ok) return null;

    const blob = await res.blob();
    if (!blob || blob.size === 0 || blob.size > MAX_RAW_BYTES) return null;

    const rawMime = (blob.type || res.headers.get('content-type') || '')
      .split(';')[0]
      .trim()
      .toLowerCase();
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
 * Fetch and compress up to `maxCount` page images in parallel for multimodal LLM requests.
 */
export async function preparePageImageAttachments(
  images: PageImage[],
  maxCount = 6,
): Promise<LLMImageAttachment[]> {
  if (!Array.isArray(images) || images.length === 0) return [];
  const selected = images.slice(0, Math.min(8, Math.max(1, maxCount)));
  const settled = await Promise.all(selected.map((img) => fetchSingleImage(img)));
  return settled.filter((item): item is LLMImageAttachment => Boolean(item)).slice(0, maxCount);
}
