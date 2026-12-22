import { useEffect, useState } from 'react';
import { AnimatePresence, m } from 'motion/react';
import {
  ChevronDown,
  FileText,
  Globe,
  RefreshCw,
  Lock,
  Maximize2,
  Minimize2,
  ArrowRight,
  CornerUpLeft,
  ExternalLink,
  History,
  X,
  Trash2,
  Settings,
  Subtitles,
  Info,
  Play,
} from 'lucide-react';
import type { PageContext, VideoSubtitleSource } from '../types';
import { useResolvedFavicon } from '../lib/favicon';
import { useI18n } from '../lib/i18n';
import { formatTimestamp } from '../lib/extractors/common';
import { EASE_FUNCTIONAL, SPRING_SNAPPY } from '../lib/motion';

interface PendingTabNotice {
  tabId: number;
  url: string;
  title: string;
  favIconUrl?: string;
  hasSavedHistory?: boolean;
}

export interface HistoryViewBanner {
  savedAt: number;
  url: string;
  contextStripped?: boolean;
}

interface ContextCardProps {
  page: PageContext | null;
  extracting: boolean;
  hasMessages: boolean;
  pendingTab: PendingTabNotice | null;
  historyBanner?: HistoryViewBanner | null;
  onRefresh: () => void;
  onClearChat: () => void;
  onOpenHistory: () => void;
  onOpenSettings: () => void;
  onPreloadHistory?: () => void;
  onPreloadSettings?: () => void;
  onReturnToCurrentPage?: () => void;
  onOpenHistoryUrl?: () => void;
  onSwitchToPendingTab: (autoSummarize: boolean) => void;
  onDismissPendingTab: () => void;
  onSeekVideo?: (seconds: number) => void;
  floatingExpanded?: boolean;
  onToggleFloatingExpanded?: () => void;
  onCloseFloating?: () => void;
}

function formatSubtitleBadge(source: VideoSubtitleSource, isZh: boolean): string {
  switch (source) {
    case 'manual':
      return isZh ? '人工字幕' : 'CC';
    case 'ai':
      return isZh ? 'AI 字幕' : 'AI CC';
    case 'auto':
      return isZh ? '自动字幕' : 'Auto CC';
    case 'description':
      return isZh ? '仅简介' : 'Desc only';
    case 'none':
      return isZh ? '无字幕' : 'No captions';
  }
}

function formatCharCount(n: number, isZh: boolean): string {
  if (isZh) {
    if (n >= 1000) return `${(n / 1000).toFixed(1)}k 字`;
    return `${n} 字`;
  }
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k chars`;
  return `${n} chars`;
}

function safeHostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

function formatSavedTime(ts: number, isZh: boolean): string {
  if (!ts) return '';
  const d = new Date(ts);
  const now = new Date();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const dayMs = 24 * 60 * 60 * 1000;
  if (ts >= startOfToday) return isZh ? `今天 ${hh}:${mm}` : `Today ${hh}:${mm}`;
  if (ts >= startOfToday - dayMs) return isZh ? `昨天 ${hh}:${mm}` : `Yesterday ${hh}:${mm}`;
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  if (d.getFullYear() === now.getFullYear()) return `${month}-${day} ${hh}:${mm}`;
  return `${d.getFullYear()}-${month}-${day}`;
}

export function ContextCard({
  page,
  extracting,
  hasMessages,
  pendingTab,
  historyBanner,
  onRefresh,
  onClearChat,
  onOpenHistory,
  onOpenSettings,
  onPreloadHistory,
  onPreloadSettings,
  onReturnToCurrentPage,
  onOpenHistoryUrl,
  onSwitchToPendingTab,
  onDismissPendingTab,
  onSeekVideo,
  floatingExpanded,
  onToggleFloatingExpanded,
  onCloseFloating,
}: ContextCardProps) {
  const { isZh, t } = useI18n();
  const [expanded, setExpanded] = useState(false);
  const [failedFaviconUrl, setFailedFaviconUrl] = useState<string | null>(null);

  useEffect(() => {
    setExpanded(false);
  }, [page?.url, historyBanner?.url]);
  const faviconSrc = useResolvedFavicon(page?.url, page?.favIconUrl);
  const faviconKey = faviconSrc ? `${page?.url || ''}::${faviconSrc}` : '';
  const showFavicon = Boolean(faviconSrc && faviconKey !== failedFaviconUrl);

  const host = page?.url ? safeHostname(page.url) : '';
  const estimatedTokens = page ? Math.round(page.charCount / 2.2) : 0;
  const isVideo = page?.contentType === 'video' && Boolean(page.video);
  const isDiscussion = page?.contentType === 'discussion' && Boolean(page.discussion);
  const hasTranscript =
    isVideo &&
    page?.video?.subtitleSource !== 'description' &&
    page?.video?.subtitleSource !== 'none';
  const canExpand = Boolean(page && !page.restricted && page.paragraphs.length > 0);

  return (
    <div className="shrink-0">
      {/* Unified single top bar directly beneath Chrome's native side panel header */}
      <div
        className="border-b"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="flex items-center gap-2 pl-5 pr-3 py-2.5">
          <button
            type="button"
            onClick={() => canExpand && setExpanded((v) => !v)}
            disabled={!canExpand}
            title={
              page?.restricted
                ? t(
                    '浏览器受限页面，无法自动读取正文，可直接粘贴文本提问',
                    'Restricted browser page — paste text directly to ask',
                  )
                : page?.title
            }
            className={`flex items-center gap-2.5 min-w-0 flex-1 text-left rounded-[8px] px-1.5 py-1 -mx-1.5 transition-colors ${
              canExpand ? 'cursor-pointer hover:bg-[var(--bg-subtle)]' : 'cursor-default'
            }`}
          >
            <span
              className="w-6 h-6 rounded-[6px] flex items-center justify-center shrink-0 p-[2px]"
              style={{ backgroundColor: 'var(--bg-subtle)' }}
            >
              {showFavicon && faviconSrc ? (
                <img
                  src={faviconSrc}
                  alt=""
                  className="w-full h-full object-contain"
                  onError={() => setFailedFaviconUrl(faviconKey)}
                />
              ) : (
                <Globe
                  strokeWidth={1.8}
                  className="w-4 h-4 shrink-0"
                  style={{ color: 'var(--text-muted)' }}
                />
              )}
            </span>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1">
                <span
                  className="text-[13px] font-medium truncate leading-snug"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {extracting
                    ? isVideo
                      ? t('正在提取视频字幕...', 'Extracting video transcript...')
                      : t('正在提取页面内容...', 'Extracting content...')
                    : page?.title || t('未绑定网页', 'No active page')}
                </span>
                {canExpand && (
                  <m.span
                    animate={{ rotate: expanded ? 180 : 0 }}
                    transition={{ duration: 0.16, ease: EASE_FUNCTIONAL }}
                    className="shrink-0"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <ChevronDown strokeWidth={1.85} className="w-3.5 h-3.5" />
                  </m.span>
                )}
              </div>

              <div
                className="flex items-center gap-1.5 text-[11px] font-mono-tabular leading-tight mt-[1px] overflow-hidden whitespace-nowrap"
                style={{ color: 'var(--text-muted)' }}
              >
                {host && <span className="truncate max-w-[110px]">{host}</span>}
                {isVideo && page?.video ? (
                  <>
                    {page.video.durationSec ? (
                      <>
                        <span>·</span>
                        <span>{formatTimestamp(page.video.durationSec)}</span>
                      </>
                    ) : null}
                    <span>·</span>
                    <span
                      className="inline-flex items-center gap-0.5 px-1.5 py-[0.5px] rounded text-[10px] font-medium shrink-0"
                      style={{
                        backgroundColor: hasTranscript ? 'var(--seek-bg)' : 'var(--bg-subtle)',
                        color: hasTranscript ? 'var(--seek-fg)' : 'var(--text-secondary)',
                      }}
                    >
                      {formatSubtitleBadge(page.video.subtitleSource, isZh)}
                    </span>
                    {page.charCount > 0 && (
                      <>
                        <span>·</span>
                        <span>{formatCharCount(page.charCount, isZh)}</span>
                      </>
                    )}
                    {page.images && page.images.length > 0 && (
                      <>
                        <span>·</span>
                        <span>
                          {isZh ? `${page.images.length} 图` : `${page.images.length} imgs`}
                        </span>
                      </>
                    )}
                    {page.truncated && (
                      <span
                        className="px-1 py-[0.5px] rounded text-[10px]"
                        style={{
                          backgroundColor: 'var(--bg-subtle)',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        {t('已截断', 'Trimmed')}
                      </span>
                    )}
                  </>
                ) : isDiscussion && page?.discussion ? (
                  <>
                    <span>·</span>
                    {(() => {
                      const { commentCount, totalCommentCount, coverageMode } = page.discussion;
                      const showRatio =
                        coverageMode !== 'full' &&
                        typeof totalCommentCount === 'number' &&
                        totalCommentCount > commentCount;
                      const badgeTitle =
                        coverageMode === 'full'
                          ? t(
                              `已完整读取全帖所有楼层（有效评论 ${commentCount} 条）`,
                              `All thread posts scanned (${commentCount} replies)`,
                            )
                          : coverageMode === 'sampled' && showRatio
                            ? t(
                                `原帖约 ${totalCommentCount} 条回复，已智能采样 ${commentCount} 条（含前排、热门高赞、当前位置与最新回复）`,
                                `Smartly sampled ${commentCount} of ~${totalCommentCount} replies (head, top replies, current spot & latest)`,
                              )
                            : showRatio
                              ? t(
                                  `原帖约 ${totalCommentCount} 条回复，当前已提取 ${commentCount} 条`,
                                  `Extracted ${commentCount} of ~${totalCommentCount} replies`,
                                )
                              : undefined;
                      return (
                        <span
                          title={badgeTitle}
                          className="inline-flex items-center px-1.5 py-[0.5px] rounded text-[10px] font-medium shrink-0"
                          style={{
                            backgroundColor: 'var(--cite-bg)',
                            color: 'var(--cite-fg)',
                          }}
                        >
                          {showRatio
                            ? isZh
                              ? `讨论帖 · ${commentCount}/${totalCommentCount} 评`
                              : `Thread · ${commentCount}/${totalCommentCount}`
                            : isZh
                              ? `讨论帖 · ${commentCount} 评`
                              : `Thread · ${commentCount} replies`}
                        </span>
                      );
                    })()}
                    {page.charCount > 0 && (
                      <>
                        <span>·</span>
                        <span>{formatCharCount(page.charCount, isZh)}</span>
                      </>
                    )}
                    {page.images && page.images.length > 0 && (
                      <>
                        <span>·</span>
                        <span>
                          {isZh ? `${page.images.length} 图` : `${page.images.length} imgs`}
                        </span>
                      </>
                    )}
                    {page.truncated &&
                      !(
                        page.discussion.coverageMode !== 'full' &&
                        typeof page.discussion.totalCommentCount === 'number' &&
                        page.discussion.totalCommentCount > page.discussion.commentCount
                      ) && (
                        <span
                          className="px-1 py-[0.5px] rounded text-[10px]"
                          style={{
                            backgroundColor: 'var(--bg-subtle)',
                            color: 'var(--text-secondary)',
                          }}
                        >
                          {t('已截断', 'Trimmed')}
                        </span>
                      )}
                  </>
                ) : (
                  page &&
                  !page.restricted &&
                  (page.charCount > 0 || (page.images && page.images.length > 0)) && (
                    <>
                      {page.charCount > 0 && (
                        <>
                          <span>·</span>
                          <span>{formatCharCount(page.charCount, isZh)}</span>
                          <span>·</span>
                          <span>
                            {isZh ? `${page.paragraphs.length} 段` : `${page.paragraphs.length} ¶`}
                          </span>
                        </>
                      )}
                      {page.images && page.images.length > 0 && (
                        <>
                          <span>·</span>
                          <span>
                            {isZh ? `${page.images.length} 图` : `${page.images.length} imgs`}
                          </span>
                        </>
                      )}
                      {page.truncated && (
                        <span
                          className="px-1 py-[0.5px] rounded text-[10px]"
                          style={{
                            backgroundColor: 'var(--bg-subtle)',
                            color: 'var(--text-secondary)',
                          }}
                        >
                          {t('已截断', 'Trimmed')}
                        </span>
                      )}
                    </>
                  )
                )}
                {page?.restricted && hasMessages && (
                  <>
                    <span>·</span>
                    <span
                      className="inline-flex items-center gap-1 px-1.5 py-[0.5px] rounded text-[10px] font-medium shrink-0"
                      style={{
                        backgroundColor: 'var(--warning-soft)',
                        color: 'var(--warning)',
                      }}
                    >
                      <Lock strokeWidth={1.85} className="w-2.5 h-2.5 shrink-0" />
                      <span>{t('受限页面', 'Restricted')}</span>
                    </span>
                  </>
                )}
              </div>
            </div>
          </button>

          {/* Right-side utility actions */}
          <div className="flex items-center gap-1 shrink-0">
            {!historyBanner && (
              <button
                type="button"
                onClick={onRefresh}
                disabled={extracting}
                title={t('重新提取当前网页正文', 'Re-extract page content')}
                aria-label={t('重新提取当前网页正文', 'Re-extract page content')}
                className={`fm-pressable inline-flex items-center justify-center w-8 h-8 rounded-[8px] cursor-pointer disabled:opacity-65 transition-colors ${
                  extracting
                    ? 'text-[var(--seek-fg)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
                }`}
              >
                <RefreshCw
                  strokeWidth={1.8}
                  className={`w-[18px] h-[18px] ${extracting ? 'animate-spin' : ''}`}
                />
              </button>
            )}

            {hasMessages && (
              <button
                type="button"
                onClick={onClearChat}
                title={
                  historyBanner
                    ? t('删除此历史记录', 'Delete this history record')
                    : t('清空并开始新对话', 'Clear & start new chat')
                }
                aria-label={
                  historyBanner
                    ? t('删除此历史记录', 'Delete this history record')
                    : t('清空并开始新对话', 'Clear & start new chat')
                }
                className="fm-pressable inline-flex items-center justify-center w-8 h-8 rounded-[8px] text-[var(--text-secondary)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)] cursor-pointer transition-colors"
              >
                <Trash2 strokeWidth={1.8} className="w-[18px] h-[18px]" />
              </button>
            )}

            <button
              type="button"
              onClick={onOpenHistory}
              onPointerEnter={onPreloadHistory}
              onFocus={onPreloadHistory}
              title={t('历史总结与对话记录', 'History & saved chats')}
              aria-label={t('历史记录', 'History')}
              className={`fm-pressable inline-flex items-center justify-center w-8 h-8 rounded-[8px] cursor-pointer transition-colors ${
                historyBanner
                  ? 'bg-[var(--cite-bg)] text-[var(--cite-fg)]'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
              }`}
            >
              <History strokeWidth={1.8} className="w-[18px] h-[18px]" />
            </button>

            <button
              type="button"
              onClick={onOpenSettings}
              onPointerEnter={onPreloadSettings}
              onFocus={onPreloadSettings}
              title={t('模型与参数设置', 'Models & settings')}
              aria-label={t('模型与参数设置', 'Models & settings')}
              className="fm-pressable inline-flex items-center justify-center w-8 h-8 rounded-[8px] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer transition-colors"
            >
              <Settings strokeWidth={1.8} className="w-[18px] h-[18px]" />
            </button>

            {onToggleFloatingExpanded && (
              <button
                type="button"
                onClick={onToggleFloatingExpanded}
                title={
                  floatingExpanded
                    ? t('还原窗口大小', 'Restore window size')
                    : t('扩大窗口', 'Expand window')
                }
                aria-label={
                  floatingExpanded
                    ? t('还原窗口大小', 'Restore window size')
                    : t('扩大窗口', 'Expand window')
                }
                className="fm-pressable inline-flex items-center justify-center w-8 h-8 rounded-[8px] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
                style={{ color: 'var(--text-secondary)' }}
              >
                {floatingExpanded ? (
                  <Minimize2 strokeWidth={1.8} className="w-[17px] h-[17px]" />
                ) : (
                  <Maximize2 strokeWidth={1.8} className="w-[17px] h-[17px]" />
                )}
              </button>
            )}

            {onCloseFloating && (
              <button
                type="button"
                onClick={onCloseFloating}
                title={t('关闭悬浮窗 (Esc)', 'Close floating window (Esc)')}
                aria-label={t('关闭悬浮窗', 'Close floating window')}
                className="fm-pressable inline-flex items-center justify-center w-8 h-8 rounded-[8px] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
                style={{ color: 'var(--text-secondary)' }}
              >
                <X strokeWidth={1.85} className="w-[18px] h-[18px]" />
              </button>
            )}
          </div>
        </div>

        <AnimatePresence initial={false}>
          {expanded && canExpand && page && (
            <m.div
              key="context-preview"
              initial={{ height: 0, opacity: 0 }}
              animate={{
                height: 'auto',
                opacity: 1,
                transition: {
                  height: { duration: 0.22, ease: EASE_FUNCTIONAL },
                  opacity: { duration: 0.16, delay: 0.04 },
                },
              }}
              exit={{
                height: 0,
                opacity: 0,
                transition: {
                  opacity: { duration: 0.1 },
                  height: { duration: 0.18, delay: 0.04, ease: EASE_FUNCTIONAL },
                },
              }}
              className="overflow-hidden border-t"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <div
                className="p-2.5 space-y-2 max-h-48 overflow-y-auto text-[11.5px]"
                style={{ backgroundColor: 'var(--bg-subtle)' }}
              >
                <div
                  className="flex items-center justify-between font-mono-tabular text-[11px]"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <span className="inline-flex items-center gap-1.5">
                    {isVideo ? (
                      <Subtitles strokeWidth={1.85} className="w-3.5 h-3.5" />
                    ) : (
                      <FileText strokeWidth={1.85} className="w-3.5 h-3.5" />
                    )}
                    {isVideo
                      ? hasTranscript
                        ? isZh
                          ? `已提取视频字幕 (${page.paragraphs.length})`
                          : `Extracted transcript (${page.paragraphs.length})`
                        : isZh
                          ? `视频简介与元信息 (${page.paragraphs.length})`
                          : `Video description & metadata (${page.paragraphs.length})`
                      : isDiscussion && page?.discussion
                        ? (() => {
                            const { opParagraphCount, commentCount, totalCommentCount, coverageMode } =
                              page.discussion;
                            const hasRatio =
                              coverageMode !== 'full' &&
                              typeof totalCommentCount === 'number' &&
                              totalCommentCount > commentCount;
                            if (isZh) {
                              if (coverageMode === 'full') {
                                return `主帖 ${opParagraphCount} 段 · 评论 ${commentCount} 条（全帖已覆盖）`;
                              }
                              if (coverageMode === 'sampled' && hasRatio) {
                                return `主帖 ${opParagraphCount} 段 · 评论 ${commentCount}/${totalCommentCount} 条（智能采样）`;
                              }
                              if (hasRatio) {
                                return `主帖 ${opParagraphCount} 段 · 评论 ${commentCount}/${totalCommentCount} 条`;
                              }
                              return `主帖 ${opParagraphCount} 段 · 评论 ${commentCount} 条`;
                            }
                            const suffix =
                              coverageMode === 'full'
                                ? ' · full'
                                : coverageMode === 'sampled' && hasRatio
                                  ? `/${totalCommentCount} · sampled`
                                  : hasRatio
                                    ? `/${totalCommentCount}`
                                    : '';
                            return `Post (${opParagraphCount}) · Replies (${commentCount}${suffix})`;
                          })()
                        : isZh
                          ? `已提取正文切片 (${page.paragraphs.length})`
                          : `Extracted paragraphs (${page.paragraphs.length})`}
                  </span>
                  <span>
                    {isZh
                      ? `约 ${estimatedTokens.toLocaleString()} tok`
                      : `~${estimatedTokens.toLocaleString()} tok`}
                  </span>
                </div>
                <div className="space-y-1.5">
                  {page.paragraphs.slice(0, 8).map((p) => (
                    <div
                      key={p.index}
                      className="rounded-[7px] px-2 py-1.5 border leading-relaxed"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      {typeof p.startTime === 'number' && onSeekVideo ? (
                        <button
                          type="button"
                          onClick={() => onSeekVideo(p.startTime!)}
                          title={
                            isZh
                              ? `跳转视频至 ${formatTimestamp(p.startTime)}`
                              : `Seek video to ${formatTimestamp(p.startTime)}`
                          }
                          className="fm-pressable zephyr-seek-pill inline-flex items-center gap-[3px] px-[5px] py-[0.5px] rounded-[5px] font-mono-tabular text-[10px] font-semibold mr-1.5 align-baseline cursor-pointer"
                        >
                          <Play strokeWidth={2.2} className="w-[8px] h-[8px] fill-current shrink-0" />
                          <span>{formatTimestamp(p.startTime)}</span>
                        </button>
                      ) : (
                        <>
                          <span
                            className="zephyr-cite-pill inline-flex items-center px-[4.5px] py-[0.5px] rounded-[4px] font-mono-tabular text-[10px] font-semibold mr-1.5"
                          >
                            {p.index}
                          </span>
                          {p.role === 'comment' && (
                            <span
                              className="inline-flex items-center px-1 py-[0.5px] rounded text-[9.5px] font-medium mr-1"
                              style={{
                                backgroundColor: 'var(--bg-subtle)',
                                color: 'var(--text-muted)',
                              }}
                            >
                              {p.author ? `@${p.author}` : t('评论', 'Reply')}
                            </span>
                          )}
                        </>
                      )}
                      <span className="line-clamp-2">{p.text}</span>
                    </div>
                  ))}
                  {page.paragraphs.length > 8 && (
                    <div
                      className="text-center text-[11px] py-0.5"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {isZh
                        ? `其余 ${page.paragraphs.length - 8} 段已同步至上下文`
                        : `${page.paragraphs.length - 8} more segments synced to context`}
                    </div>
                  )}
                </div>
              </div>
            </m.div>
          )}
        </AnimatePresence>
      </div>

      {/* Video subtitle fallback notice (e.g. Bilibili not logged in or no captions) */}
      {isVideo && page?.video?.issue && (
        <div className="px-3 pt-2">
          <div
            className="flex items-start gap-2 px-2.5 py-1.5 rounded-[9px] border text-[11.5px] leading-snug"
            style={{
              backgroundColor: 'var(--bg-subtle)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-secondary)',
            }}
          >
            <Info strokeWidth={1.85} className="w-3.5 h-3.5 shrink-0 mt-0.5" style={{ color: 'var(--text-muted)' }} />
            <span className="flex-1">
              {page.video.issue === 'login_required'
                ? t(
                    '当前未登录 B 站，无法读取 AI 字幕。登录后点击右上角刷新即可获取完整字幕。',
                    'Sign in to Bilibili to access AI captions, then click refresh above.',
                  )
                : page.video.issue === 'fetch_failed'
                  ? t(
                      '暂未能拉取该视频字幕，可点击右上角刷新重试（或在页面展开原生字幕面板后刷新）。',
                      'Could not load captions yet — retry via refresh, or open the native transcript panel and refresh.',
                    )
                  : t(
                      '该视频暂无可用字幕，当前仅提取到标题与简介信息。',
                      'No captions available for this video — showing title & description only.',
                    )}
            </span>
          </div>
        </div>
      )}

      {/* History viewing banner: distinguishes archived records from the live active browser tab */}
      <AnimatePresence>
        {historyBanner && (
          <m.div
            key={`history-banner-${historyBanner.url}`}
            initial={{ opacity: 0, y: -6, height: 0 }}
            animate={{
              opacity: 1,
              y: 0,
              height: 'auto',
              transition: SPRING_SNAPPY,
            }}
            exit={{
              opacity: 0,
              y: -4,
              height: 0,
              transition: { duration: 0.16, ease: EASE_FUNCTIONAL },
            }}
            className="overflow-hidden px-3 pt-2"
          >
            <div
              className="rounded-[9px] border px-2.5 py-1.5 space-y-1 text-[11.5px]"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                borderColor: 'var(--border-strong)',
              }}
            >
              <div className="flex items-center gap-2">
                <span
                  className="inline-flex items-center gap-1.5 min-w-0 flex-1 font-medium"
                  style={{ color: 'var(--text-primary)' }}
                >
                  <History
                    strokeWidth={1.9}
                    className="w-3.5 h-3.5 shrink-0"
                    style={{ color: 'var(--text-secondary)' }}
                  />
                  <span className="truncate">
                    {t('历史记录', 'History')}
                    {historyBanner.savedAt ? (
                      <span
                        className="font-mono-tabular font-normal ml-1.5 text-[11px]"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        · {formatSavedTime(historyBanner.savedAt, isZh)}
                      </span>
                    ) : null}
                  </span>
                </span>

                <div className="flex items-center gap-1 shrink-0">
                  {onOpenHistoryUrl && (
                    <button
                      type="button"
                      onClick={onOpenHistoryUrl}
                      className="fm-pressable inline-flex items-center gap-1 px-2 py-1 rounded-[7px] border text-[11px] font-medium cursor-pointer hover:bg-[var(--bg-surface)]"
                      style={{
                        borderColor: 'var(--border-strong)',
                        color: 'var(--text-primary)',
                      }}
                      title={t('在浏览器中打开原网页', 'Open original webpage')}
                    >
                      <ExternalLink strokeWidth={1.9} className="w-3 h-3" />
                      <span>{t('打开原网页', 'Open page')}</span>
                    </button>
                  )}
                  {onReturnToCurrentPage && (
                    <button
                      type="button"
                      onClick={onReturnToCurrentPage}
                      className="fm-pressable inline-flex items-center gap-1 px-2 py-1 rounded-[7px] text-[11px] font-medium cursor-pointer hover:opacity-90"
                      style={{
                        backgroundColor: 'var(--btn-primary-bg)',
                        color: 'var(--btn-primary-fg)',
                      }}
                    >
                      <CornerUpLeft strokeWidth={2} className="w-3 h-3" />
                      <span>{t('返回当前页', 'Current tab')}</span>
                    </button>
                  )}
                </div>
              </div>

              {historyBanner.contextStripped && (
                <div
                  className="text-[11px] leading-snug"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {t(
                    '此记录已归档仅保留对话，可直接追问；打开原网页可重新载入正文。',
                    'Archived with chat only — you can still ask follow-ups, or open the page to reload full text.',
                  )}
                </div>
              )}
            </div>
          </m.div>
        )}
      </AnimatePresence>

      {/* Non-intrusive banner when user switches browser tabs while chatting */}
      <AnimatePresence>
        {!historyBanner && pendingTab && (
          <m.div
            key={pendingTab.url}
            initial={{ opacity: 0, y: -6, height: 0 }}
            animate={{
              opacity: 1,
              y: 0,
              height: 'auto',
              transition: SPRING_SNAPPY,
            }}
            exit={{
              opacity: 0,
              y: -4,
              height: 0,
              transition: { duration: 0.16, ease: EASE_FUNCTIONAL },
            }}
            className="overflow-hidden px-3 pt-2"
          >
            <div
              className="flex items-center gap-2 px-2.5 py-1.5 rounded-[9px] border text-[12px]"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                borderColor: 'var(--border-strong)',
              }}
            >
              <span
                className="truncate flex-1"
                style={{ color: 'var(--text-primary)' }}
                title={pendingTab.title}
              >
                {t('新页面：', 'New page: ')}
                {pendingTab.title || safeHostname(pendingTab.url)}
              </span>
              <button
                type="button"
                onClick={() => onSwitchToPendingTab(!pendingTab.hasSavedHistory)}
                className="fm-pressable inline-flex items-center gap-1 px-2.5 py-1 rounded-[7px] text-[11.5px] font-medium shrink-0 cursor-pointer hover:opacity-90"
                style={{
                  backgroundColor: 'var(--btn-primary-bg)',
                  color: 'var(--btn-primary-fg)',
                }}
              >
                {pendingTab.hasSavedHistory
                  ? t('查看历史', 'Load chat')
                  : t('切换总结', 'Switch')}
                <ArrowRight strokeWidth={2} className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={onDismissPendingTab}
                className="p-1 rounded-[6px] hover:bg-[var(--bg-hover)] shrink-0 cursor-pointer"
                style={{ color: 'var(--text-muted)' }}
                title={t('继续留在当前对话', 'Stay in current chat')}
              >
                <X strokeWidth={1.85} className="w-4 h-4" />
              </button>
            </div>
          </m.div>
        )}
      </AnimatePresence>
    </div>
  );
}
