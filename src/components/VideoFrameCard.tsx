import { memo, useEffect, useRef, useState } from 'react';
import { AnimatePresence, m } from 'motion/react';
import { Expand, Play, Sparkles, X } from 'lucide-react';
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
  const { isZh, t } = useI18n();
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
  const isHd = frame?.quality === 'hd';

  // Graceful fallback strip when neither HD stream nor storyboard is available
  if (!loading && !hasImage) {
    return (
      <div className="my-2 max-w-[520px]">
        <button
          type="button"
          onClick={handleSeekClick}
          disabled={!onSeekAndCapture || upgradingHd}
          className="fm-pressable w-full flex items-center gap-2 rounded-[10px] border px-2.5 py-2 text-left transition-colors hover:bg-[var(--bg-subtle)] cursor-pointer disabled:cursor-default"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <span className="zephyr-seek-pill inline-flex items-center gap-[3px] px-[7px] py-[2px] rounded-[6px] font-mono-tabular text-[11px] font-semibold shrink-0">
            <Play strokeWidth={2.2} className="w-[9px] h-[9px] fill-current shrink-0" />
            <span>{timestamp}</span>
          </span>
          <span
            className="min-w-0 flex-1 text-[12px] truncate"
            style={{ color: 'var(--text-secondary)' }}
          >
            {caption || (isZh ? '跳转查看该时刻画面' : 'Jump to this video moment')}
          </span>
          {onSeekAndCapture && (
            <span
              className="text-[10.5px] shrink-0 font-medium"
              style={{ color: 'var(--text-muted)' }}
            >
              {upgradingHd ? t('截帧中...', 'Capturing...') : t('跳播截帧', 'Seek & capture')}
            </span>
          )}
        </button>
      </div>
    );
  }

  return (
    <>
      <figure
        className="my-2 mx-auto w-[90%] max-w-[468px] rounded-[11px] border overflow-hidden group/frame"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="relative aspect-video w-full overflow-hidden bg-black/85">
          {loading ? (
            <div
              className="w-full h-full animate-pulse flex items-center justify-center"
              style={{ backgroundColor: 'var(--bg-subtle)' }}
            >
              <span
                className="font-mono-tabular text-[11px]"
                style={{ color: 'var(--text-muted)' }}
              >
                {timestamp}
              </span>
            </div>
          ) : (
            <button
              type="button"
              onClick={handleSeekClick}
              disabled={!onSeekAndCapture}
              title={
                isHd
                  ? isZh
                    ? `点击跳转视频至 ${timestamp}`
                    : `Seek video to ${timestamp}`
                  : isZh
                    ? `点击跳转至 ${timestamp} 并自动升级高清画面`
                    : `Seek to ${timestamp} and upgrade to HD frame`
              }
              className="block w-full h-full relative cursor-pointer disabled:cursor-default text-left"
            >
              <img
                src={frame?.dataUrl}
                alt={caption || timestamp}
                className="w-full h-full object-cover transition-transform duration-300 group-hover/frame:scale-[1.015]"
                loading="lazy"
              />
              {/* Bottom gradient scrim for legible timestamp overlay */}
              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-black/70 via-black/25 to-transparent" />

              {/* Bottom-left seek pill */}
              <span className="absolute left-2 bottom-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-[6px] bg-black/65 backdrop-blur-sm text-white font-mono-tabular text-[11px] font-semibold border border-white/15">
                <Play strokeWidth={2.2} className="w-[9px] h-[9px] fill-current shrink-0" />
                <span>{timestamp}</span>
              </span>

              {/* Bottom-right subtle HD upgrade status/hint */}
              {!isHd && onSeekAndCapture && (
                <span
                  className={`absolute right-2 bottom-2 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[5px] bg-black/60 backdrop-blur-sm text-white/90 text-[10px] font-medium transition-opacity duration-150 ${
                    upgradingHd ? 'opacity-100' : 'opacity-0 group-hover/frame:opacity-100'
                  }`}
                >
                  <Sparkles strokeWidth={2} className="w-2.5 h-2.5 shrink-0" />
                  <span>
                    {upgradingHd
                      ? t('高清加载中...', 'Loading HD...')
                      : t('跳播升级高清', 'Seek for HD')}
                  </span>
                </span>
              )}

              {/* Top-left HD badge once captured */}
              {isHd && (
                <span className="absolute left-2 top-2 px-1.5 py-[1px] rounded-[4px] bg-black/55 backdrop-blur-sm text-white/95 font-mono-tabular text-[9.5px] font-semibold tracking-wide border border-white/15">
                  HD
                </span>
              )}
            </button>
          )}

          {/* Top-right lightbox expand button */}
          {hasImage && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setLightboxOpen(true);
              }}
              title={t('放大预览', 'Expand preview')}
              aria-label={t('放大预览', 'Expand preview')}
              className="fm-pressable absolute right-2 top-2 w-7 h-7 rounded-[7px] bg-black/55 hover:bg-black/75 backdrop-blur-sm text-white/95 inline-flex items-center justify-center border border-white/15 opacity-0 group-hover/frame:opacity-100 focus:opacity-100 transition-opacity duration-150 cursor-pointer"
            >
              <Expand strokeWidth={1.9} className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {caption && (
          <figcaption
            className="px-2.5 py-1.5 text-[11.5px] leading-snug flex items-center justify-between gap-2"
            style={{ color: 'var(--text-secondary)' }}
          >
            <span className="min-w-0 truncate">{caption}</span>
          </figcaption>
        )}
      </figure>

      {/* Lightbox Modal */}
      <AnimatePresence>
        {lightboxOpen && hasImage && (
          <m.div
            key="frame-lightbox"
            variants={BACKDROP_VARIANTS}
            initial="initial"
            animate="animate"
            exit="exit"
            onClick={() => setLightboxOpen(false)}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs"
            role="dialog"
            aria-modal="true"
            aria-label={caption || timestamp}
          >
            <m.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1, transition: { duration: 0.16, ease: EASE_FUNCTIONAL } }}
              exit={{ opacity: 0, scale: 0.96, transition: { duration: 0.12 } }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-[720px] rounded-[12px] overflow-hidden border"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-strong)',
                boxShadow: 'var(--shadow-popover)',
              }}
            >
              <div className="relative bg-black">
                <img
                  src={frame?.dataUrl}
                  alt={caption || timestamp}
                  className="w-full max-h-[70vh] object-contain"
                />
                <button
                  type="button"
                  onClick={() => setLightboxOpen(false)}
                  aria-label={t('关闭预览', 'Close preview')}
                  className="fm-pressable absolute right-2.5 top-2.5 w-8 h-8 rounded-full bg-black/60 hover:bg-black/80 text-white inline-flex items-center justify-center cursor-pointer"
                >
                  <X strokeWidth={2} className="w-4 h-4" />
                </button>
              </div>
              <div
                className="px-3 py-2.5 flex items-center justify-between gap-3 border-t"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <div className="min-w-0 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setLightboxOpen(false);
                      handleSeekClick();
                    }}
                    className="fm-pressable zephyr-seek-pill inline-flex items-center gap-1 px-2 py-0.5 rounded-[6px] font-mono-tabular text-[11px] font-semibold cursor-pointer shrink-0"
                  >
                    <Play strokeWidth={2.2} className="w-[9px] h-[9px] fill-current shrink-0" />
                    <span>{timestamp}</span>
                  </button>
                  <span
                    className="text-[12px] truncate"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    {caption || (isZh ? '视频关键帧' : 'Video keyframe')}
                  </span>
                </div>
                <span
                  className="text-[10.5px] font-mono-tabular shrink-0"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {isHd
                    ? t('高清帧', 'HD frame')
                    : t('预览缩略图 · 点时间跳播可升级高清', 'Preview · seek to upgrade HD')}
                </span>
              </div>
            </m.div>
          </m.div>
        )}
      </AnimatePresence>
    </>
  );
});
