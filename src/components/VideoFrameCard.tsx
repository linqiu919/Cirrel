import { memo, useEffect, useRef, useState } from 'react';
import { AnimatePresence, m } from 'motion/react';
import { Loader2, Maximize2, Play, X } from 'lucide-react';
import type { VideoFrameCaptureResult, VideoMeta } from '../types';
import { useI18n } from '../lib/i18n';
import { BACKDROP_VARIANTS, EASE_FUNCTIONAL } from '../lib/motion';

interface VideoFrameCardProps {
  seconds: number;
  timestamp: string;
  caption: string;
  tabId?: number;
  videoMeta?: VideoMeta;
  onSeekAndCapture?: (seconds: number) => Promise<VideoFrameCaptureResult | null>;
}

const MAX_MEMORY_FRAMES = 80;
const HD_FAIL_COOLDOWN_MS = 60 * 1000;
const frameMemoryCache = new Map<string, VideoFrameCaptureResult>();
const inflightStoryboard = new Map<string, Promise<VideoFrameCaptureResult>>();
const inflightHd = new Map<string, Promise<VideoFrameCaptureResult>>();
const hdFailCooldown = new Map<string, number>();

function makeFrameCacheKey(videoMeta: VideoMeta | undefined, seconds: number): string {
  const id = videoMeta ? `${videoMeta.platform}:${videoMeta.videoId}:${videoMeta.cid ?? ''}` : 'unknown';
  return `${id}:${Math.max(0, Math.round(seconds))}`;
}

function getCachedFrame(key: string): VideoFrameCaptureResult | undefined {
  const hit = frameMemoryCache.get(key);
  if (!hit) return undefined;
  frameMemoryCache.delete(key);
  frameMemoryCache.set(key, hit);
  return hit;
}

function setCachedFrame(key: string, value: VideoFrameCaptureResult): void {
  const prev = frameMemoryCache.get(key);
  // Never downgrade an already captured HD frame back to a storyboard tile
  if (prev?.ok && prev.quality === 'hd' && value.quality !== 'hd') return;
  if (frameMemoryCache.has(key)) frameMemoryCache.delete(key);
  frameMemoryCache.set(key, value);
  while (frameMemoryCache.size > MAX_MEMORY_FRAMES) {
    const oldest = frameMemoryCache.keys().next().value;
    if (oldest === undefined) break;
    frameMemoryCache.delete(oldest);
  }
}

function fetchStoryboardFrameDeduped(
  cacheKey: string,
  videoMeta: VideoMeta,
  seconds: number,
): Promise<VideoFrameCaptureResult> {
  const existing = inflightStoryboard.get(cacheKey);
  if (existing) return existing;

  const task = (async (): Promise<VideoFrameCaptureResult> => {
    try {
      const res = (await chrome.runtime.sendMessage({
        type: 'ZEPHYR_FETCH_VIDEO_FRAME',
        video: videoMeta,
        seconds,
      })) as VideoFrameCaptureResult | undefined;
      if (res?.ok && res.dataUrl) {
        hdFailCooldown.delete(cacheKey);
        setCachedFrame(cacheKey, res);
        return res;
      }
      hdFailCooldown.set(cacheKey, Date.now());
      if (hdFailCooldown.size > MAX_MEMORY_FRAMES) {
        const oldest = hdFailCooldown.keys().next().value;
        if (oldest !== undefined) hdFailCooldown.delete(oldest);
      }
      return { ok: false };
    } catch {
      return { ok: false };
    } finally {
      inflightStoryboard.delete(cacheKey);
    }
  })();

  inflightStoryboard.set(cacheKey, task);
  return task;
}

function fetchSilentHdFrameDeduped(
  cacheKey: string,
  tabId: number,
  videoMeta: VideoMeta,
  seconds: number,
): Promise<VideoFrameCaptureResult> {
  const existing = inflightHd.get(cacheKey);
  if (existing) return existing;

  const task = (async (): Promise<VideoFrameCaptureResult> => {
    try {
      const res = (await chrome.runtime.sendMessage({
        type: 'ZEPHYR_CAPTURE_VIDEO_HD_FRAME',
        tabId,
        video: videoMeta,
        seconds,
      })) as VideoFrameCaptureResult | undefined;
      if (res?.ok && res.dataUrl) {
        hdFailCooldown.delete(cacheKey);
        setCachedFrame(cacheKey, res);
        return res;
      }
      hdFailCooldown.set(cacheKey, Date.now());
      if (hdFailCooldown.size > MAX_MEMORY_FRAMES) {
        const oldest = hdFailCooldown.keys().next().value;
        if (oldest !== undefined) hdFailCooldown.delete(oldest);
      }
      return { ok: false };
    } catch {
      return { ok: false };
    } finally {
      inflightHd.delete(cacheKey);
    }
  })();

  inflightHd.set(cacheKey, task);
  return task;
}

export const VideoFrameCard = memo(function VideoFrameCard({
  seconds,
  timestamp,
  caption,
  tabId,
  videoMeta,
  onSeekAndCapture,
}: VideoFrameCardProps) {
  const { t } = useI18n();
  const cacheKey = makeFrameCacheKey(videoMeta, seconds);
  const [frame, setFrame] = useState<VideoFrameCaptureResult | null>(
    () => getCachedFrame(cacheKey) ?? null,
  );
  const [loading, setLoading] = useState<boolean>(
    () => !getCachedFrame(cacheKey) && Boolean(videoMeta),
  );
  const [upgradingHd, setUpgradingHd] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const mountedRef = useRef(true);
  const videoMetaRef = useRef(videoMeta);
  videoMetaRef.current = videoMeta;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const hasVideoMeta = Boolean(videoMeta);
  const storyboardSpecKey = videoMeta?.storyboardSpec || '';
  const hdStreamKey = videoMeta?.hdStreamUrl || '';

  useEffect(() => {
    const meta = videoMetaRef.current;
    const cached = getCachedFrame(cacheKey);
    if (cached?.ok && cached.quality === 'hd') {
      setFrame(cached);
      setLoading(false);
      setUpgradingHd(false);
      return;
    }
    if (!meta) {
      setFrame({ ok: false });
      setLoading(false);
      setUpgradingHd(false);
      return;
    }

    const failedAt = hdFailCooldown.get(cacheKey);
    const skipAutoHd = Boolean(failedAt && Date.now() - failedAt < HD_FAIL_COOLDOWN_MS);
    const shouldTryAutoHd = !skipAutoHd && typeof tabId === 'number' && tabId >= 0;

    let cancelled = false;
    let storyboardSettled = Boolean(cached?.ok);
    let hdSettled = !shouldTryAutoHd;

    if (cached?.ok) {
      setFrame(cached);
      setLoading(false);
    } else {
      setLoading(true);
    }

    const maybeFinishLoading = () => {
      if (!cancelled && storyboardSettled && hdSettled) {
        setLoading(false);
      }
    };

    // 1. Instant storyboard preview (if not already cached)
    if (!cached?.ok) {
      fetchStoryboardFrameDeduped(cacheKey, meta, seconds).then((res) => {
        storyboardSettled = true;
        if (cancelled) return;
        if (res.ok && res.dataUrl) {
          setFrame((prev) => (prev?.ok && prev.quality === 'hd' ? prev : res));
          setLoading(false);
        } else {
          maybeFinishLoading();
        }
      });
    }

    // 2. Automatic silent HD frame upgrade (offscreen MP4 stream or paused-player fallback)
    if (shouldTryAutoHd && typeof tabId === 'number') {
      setUpgradingHd(true);
      fetchSilentHdFrameDeduped(cacheKey, tabId, meta, seconds).then((hdRes) => {
        hdSettled = true;
        if (cancelled) return;
        setUpgradingHd(false);
        if (hdRes.ok && hdRes.dataUrl) {
          setFrame(hdRes);
          setLoading(false);
        } else {
          maybeFinishLoading();
        }
      });
    } else {
      setUpgradingHd(false);
    }

    return () => {
      cancelled = true;
    };
  }, [cacheKey, tabId, hasVideoMeta, storyboardSpecKey, hdStreamKey, seconds]);

  useEffect(() => {
    if (!lightboxOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setLightboxOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [lightboxOpen]);

  const handleSeekClick = async () => {
    if (!onSeekAndCapture) return;
    const needHdUpgrade = !frame?.ok || frame.quality !== 'hd';
    if (needHdUpgrade) setUpgradingHd(true);
    try {
      const hdResult = await onSeekAndCapture(seconds);
      if (hdResult?.ok && hdResult.dataUrl) {
        hdFailCooldown.delete(cacheKey);
        setCachedFrame(cacheKey, hdResult);
        if (mountedRef.current) setFrame(hdResult);
      }
    } finally {
      if (mountedRef.current && needHdUpgrade) setUpgradingHd(false);
    }
  };

  const hasImage = Boolean(frame?.ok && frame.dataUrl);
  const seekLabel = t(`从 ${timestamp} 开始播放`, `Play from ${timestamp}`);
  const seekIcon = upgradingHd ? (
    <Loader2 strokeWidth={2} className="w-3.5 h-3.5 shrink-0 animate-spin" />
  ) : (
    <Play strokeWidth={2} className="w-3.5 h-3.5 shrink-0" />
  );

  // Neither the HD stream nor the storyboard is available: keep a plain jump row
  if (!loading && !hasImage) {
    return (
      <button
        type="button"
        onClick={handleSeekClick}
        disabled={!onSeekAndCapture || upgradingHd}
        title={onSeekAndCapture ? seekLabel : undefined}
        className="fm-pressable ui-note my-2.5 w-full text-left enabled:cursor-pointer enabled:hover:bg-[var(--bg-hover)]"
      >
        <span
          className="inline-flex items-center gap-1.5 shrink-0 font-medium font-mono-tabular"
          style={{ color: 'var(--ac)' }}
        >
          {seekIcon}
          {timestamp}
        </span>
        <span className="min-w-0 flex-1 truncate">
          {caption || t('从这一刻开始播放', 'Play from this moment')}
        </span>
      </button>
    );
  }

  return (
    <>
      <figure className="my-3 max-w-[520px]">
        <div
          className="relative aspect-video w-full overflow-hidden rounded-[14px]"
          style={{ backgroundColor: 'var(--bg-subtle)' }}
        >
          {loading ? (
            <div
              className="w-full h-full animate-pulse"
              style={{ backgroundColor: 'var(--bg-hover)' }}
            />
          ) : (
            <button
              type="button"
              onClick={handleSeekClick}
              disabled={!onSeekAndCapture}
              title={onSeekAndCapture ? seekLabel : undefined}
              aria-label={seekLabel}
              className="block w-full h-full enabled:cursor-pointer"
            >
              <img
                src={frame?.dataUrl}
                alt={caption || timestamp}
                className="w-full h-full object-cover"
                loading="lazy"
              />
            </button>
          )}

          <span className="pointer-events-none absolute left-2.5 bottom-2.5 inline-flex items-center gap-1.5 h-[30px] pl-2 pr-2.5 rounded-[9px] bg-black/72 text-white text-[13px] font-mono-tabular">
            {seekIcon}
            {timestamp}
          </span>

          {hasImage && (
            <button
              type="button"
              onClick={() => setLightboxOpen(true)}
              title={t('放大', 'Enlarge')}
              aria-label={t('放大', 'Enlarge')}
              className="fm-pressable absolute right-2.5 bottom-2.5 w-[30px] h-[30px] rounded-[9px] inline-flex items-center justify-center bg-black/72 hover:bg-black/85 text-white cursor-pointer"
            >
              <Maximize2 strokeWidth={1.8} className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {caption && <figcaption className="ui-sub mt-1.5">{caption}</figcaption>}
      </figure>

      <AnimatePresence>
        {lightboxOpen && hasImage && (
          <m.div
            key="frame-lightbox"
            variants={BACKDROP_VARIANTS}
            initial="initial"
            animate="animate"
            exit="exit"
            onClick={() => setLightboxOpen(false)}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 text-white"
            role="dialog"
            aria-modal="true"
            aria-label={caption || timestamp}
          >
            <m.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1, transition: { duration: 0.16, ease: EASE_FUNCTIONAL } }}
              exit={{ opacity: 0, scale: 0.96, transition: { duration: 0.12 } }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-[720px]"
            >
              <img
                src={frame?.dataUrl}
                alt={caption || timestamp}
                className="w-full max-h-[70vh] object-contain rounded-[14px]"
              />
              <div className="mt-3 flex items-center gap-3 text-[13px]">
                <button
                  type="button"
                  disabled={!onSeekAndCapture}
                  onClick={() => {
                    setLightboxOpen(false);
                    handleSeekClick();
                  }}
                  title={seekLabel}
                  className="fm-pressable inline-flex items-center gap-1.5 h-[30px] pl-2 pr-2.5 rounded-[9px] shrink-0 bg-white/15 enabled:hover:bg-white/25 enabled:cursor-pointer font-mono-tabular"
                >
                  <Play strokeWidth={2} className="w-3.5 h-3.5 shrink-0" />
                  {timestamp}
                </button>
                <span className="min-w-0 flex-1">{caption}</span>
                <button
                  type="button"
                  onClick={() => setLightboxOpen(false)}
                  title={t('关闭', 'Close')}
                  aria-label={t('关闭', 'Close')}
                  className="fm-pressable w-[30px] h-[30px] rounded-[9px] shrink-0 inline-flex items-center justify-center bg-white/15 hover:bg-white/25 cursor-pointer"
                >
                  <X strokeWidth={1.8} className="w-4 h-4" />
                </button>
              </div>
            </m.div>
          </m.div>
        )}
      </AnimatePresence>
    </>
  );
});
