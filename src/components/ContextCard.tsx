import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { AnimatePresence, m } from 'motion/react';
import {
  AlignLeft,
  ChevronLeft,
  ChevronRight,
  Ellipsis,
  ExternalLink,
  History,
  Maximize2,
  Minimize2,
  RefreshCw,
  Settings,
  SquareDashedMousePointer,
  Trash2,
  X,
} from 'lucide-react';
import type { PageContext, ProviderProfile, VideoSubtitleSource } from '../types';
import {
  formatCompactTokens,
  formatWindowLabel,
  type ContextUsageStats,
} from '../lib/contextUsage';
import { useI18n } from '../lib/i18n';
import { formatTimestamp } from '../lib/extractors/common';
import { MAX_MULTI_TAB_PAGES } from '../lib/multiTab';
import { normalizeComparableUrl } from '../lib/storage';
import { EASE_FUNCTIONAL, POPOVER_VARIANTS } from '../lib/motion';
import { Favicon } from './Favicon';
import { FeatherMark } from './FeatherMark';
import { ContextUsagePanel, UsageBar } from './prompt/ContextUsagePopover';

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
  extraPages?: PageContext[];
  previewRequest?: { sourceIdx: number; nonce: number } | null;
  /** Bumped by the composer to open the usage breakdown */
  usageRequest?: number;
  /** Kept up to date by the composer, read only while the menu is open */
  usageRef: RefObject<ContextUsageStats | null>;
  activeProfile: ProviderProfile;
  maxOutputTokens: number;
  /** The start page shows the title itself, so the bar stays empty */
  hideTitle?: boolean;
  extracting: boolean;
  hasMessages: boolean;
  pendingTab: PendingTabNotice | null;
  /** The page now differs from the text the chat is based on */
  pageUpdated?: boolean;
  historyBanner?: HistoryViewBanner | null;
  onRefresh: () => void;
  /** Let the user click the part of the page to summarize */
  onPickPart?: () => void;
  /** Go back from a part to the whole page */
  onLeavePart: () => void;
  onClearChat: () => void;
  onOpenHistory: () => void;
  onOpenSettings: () => void;
  onPreloadHistory?: () => void;
  onPreloadSettings?: () => void;
  onReturnToCurrentPage?: () => void;
  onOpenHistoryUrl?: () => void;
  onOpenSourceUrl?: (url: string) => void;
  onAddPendingTabToChat?: () => void;
  onSwitchToPendingTab: (autoSummarize: boolean) => void;
  onDismissPendingTab: () => void;
  onUpdateSummary: () => void;
  onDismissPageUpdate: () => void;
  onSeekVideo?: (seconds: number) => void;
  floatingExpanded?: boolean;
  onToggleFloatingExpanded?: () => void;
  onCloseFloating?: () => void;
}

function formatSubtitleState(source: VideoSubtitleSource, isZh: boolean): string {
  switch (source) {
    case 'manual':
      return isZh ? '人工字幕' : 'Captions';
    case 'ai':
      return isZh ? 'AI 字幕' : 'AI captions';
    case 'auto':
      return isZh ? '自动字幕' : 'Auto captions';
    case 'description':
      return isZh ? '仅简介' : 'Description only';
    case 'none':
      return isZh ? '无字幕' : 'No captions';
  }
}

function formatChars(n: number, isZh: boolean): string {
  return isZh ? `${n.toLocaleString()} 字` : `${n.toLocaleString()} chars`;
}

function hasPartialComments(d: NonNullable<PageContext['discussion']>): boolean {
  return (
    d.coverageMode !== 'full' &&
    typeof d.totalCommentCount === 'number' &&
    d.totalCommentCount > d.commentCount
  );
}

const describePart = (page: PageContext, isZh: boolean) =>
  `${isZh ? '仅选中部分' : 'Selected part only'} · ${formatChars(page.charCount, isZh)}`;

/** One-line facts about a page: site, kind, length. */
export function describePage(page: PageContext, isZh: boolean): string {
  const host = safeHostname(page.url);
  if (page.restricted) {
    return [host, isZh ? '受限页面' : 'Restricted'].filter(Boolean).join(' · ');
  }
  const parts: string[] = page.partKey ? [host, describePart(page, isZh)] : [host];
  if (page.contentType === 'video' && page.video) {
    parts.push(isZh ? '视频' : 'Video');
    if (page.video.durationSec) parts.push(formatTimestamp(page.video.durationSec));
    parts.push(formatSubtitleState(page.video.subtitleSource, isZh));
  } else if (page.contentType === 'discussion' && page.discussion) {
    const d = page.discussion;
    const count = hasPartialComments(d) ? `${d.commentCount}/${d.totalCommentCount}` : d.commentCount;
    parts.push(isZh ? `讨论帖 ${count} 评` : `Thread, ${count} replies`);
  }
  if (page.charCount > 0 && !page.partKey) parts.push(formatChars(page.charCount, isZh));
  if (page.images && page.images.length > 0) {
    parts.push(isZh ? `${page.images.length} 图` : `${page.images.length} images`);
  }
  if (page.truncated && !(page.discussion && hasPartialComments(page.discussion))) {
    parts.push(isZh ? '已截断' : 'Trimmed');
  }
  return parts.filter(Boolean).join(' · ');
}

function describeExtract(page: PageContext, isZh: boolean): string {
  const n = page.paragraphs.length;
  if (page.contentType === 'video' && page.video) {
    const captions =
      page.video.subtitleSource !== 'description' && page.video.subtitleSource !== 'none';
    if (captions) return isZh ? `视频字幕，${n} 段` : `Video captions, ${n} segments`;
    return isZh ? `视频简介与信息，${n} 段` : `Video description, ${n} segments`;
  }
  if (page.contentType === 'discussion' && page.discussion) {
    const d = page.discussion;
    const partial = hasPartialComments(d);
    const count = partial ? `${d.commentCount}/${d.totalCommentCount}` : `${d.commentCount}`;
    const how =
      d.coverageMode === 'full'
        ? isZh
          ? '，已读完整帖'
          : ', full thread'
        : d.coverageMode === 'sampled' && partial
          ? isZh
            ? '，含前排、高赞、当前位置与最新回复'
            : ', sampled from top, liked, current and latest'
          : '';
    return isZh
      ? `主帖 ${d.opParagraphCount} 段 · 评论 ${count} 条${how}`
      : `Post ${d.opParagraphCount} · Replies ${count}${how}`;
  }
  return isZh ? `${n} 段` : `${n} paragraphs`;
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
  extraPages = [],
  previewRequest = null,
  usageRequest = 0,
  usageRef,
  activeProfile,
  maxOutputTokens,
  hideTitle = false,
  extracting,
  hasMessages,
  pendingTab,
  pageUpdated = false,
  historyBanner,
  onRefresh,
  onPickPart,
  onLeavePart,
  onClearChat,
  onOpenHistory,
  onOpenSettings,
  onPreloadHistory,
  onPreloadSettings,
  onReturnToCurrentPage,
  onOpenHistoryUrl,
  onOpenSourceUrl,
  onAddPendingTabToChat,
  onSwitchToPendingTab,
  onDismissPendingTab,
  onUpdateSummary,
  onDismissPageUpdate,
  onSeekVideo,
  floatingExpanded,
  onToggleFloatingExpanded,
  onCloseFloating,
}: ContextCardProps) {
  const { isZh, t } = useI18n();
  const [menu, setMenu] = useState<'main' | 'usage' | null>(null);
  const [textOpen, setTextOpen] = useState(false);
  const [previewSourceIdx, setPreviewSourceIdx] = useState(0);
  const lastPreviewNonceRef = useRef(0);
  const lastUsageRequestRef = useRef(usageRequest);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setTextOpen(false);
    setMenu(null);
    setPreviewSourceIdx(0);
  }, [page?.url, historyBanner?.url]);

  useEffect(() => {
    if (usageRequest === lastUsageRequestRef.current) return;
    lastUsageRequestRef.current = usageRequest;
    setMenu('usage');
  }, [usageRequest]);

  useEffect(() => {
    if (!menu && !textOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenu(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.isComposing) return;
      e.preventDefault();
      e.stopPropagation();
      setMenu(null);
      setTextOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [menu, textOpen]);

  const attachedTabIds = useMemo(() => new Set(extraPages.map((p) => p.tabId)), [extraPages]);
  const attachedComparableUrls = useMemo(
    () => new Set(extraPages.map((p) => normalizeComparableUrl(p.url))),
    [extraPages],
  );
  const primaryComparableUrl = useMemo(
    () => (page?.url ? normalizeComparableUrl(page.url) : ''),
    [page?.url],
  );
  const activeSources = useMemo(
    () => [page, ...extraPages].filter((p): p is PageContext => Boolean(p && !p.restricted)),
    [page, extraPages],
  );
  const hasMultipleSources = activeSources.length > 1;

  useEffect(() => {
    if (previewSourceIdx >= activeSources.length && activeSources.length > 0) {
      setPreviewSourceIdx(0);
    }
  }, [activeSources.length, previewSourceIdx]);

  useEffect(() => {
    if (!previewRequest || previewRequest.nonce === lastPreviewNonceRef.current) return;
    lastPreviewNonceRef.current = previewRequest.nonce;
    const target = activeSources[previewRequest.sourceIdx];
    if (!target || target.paragraphs.length === 0) return;
    setPreviewSourceIdx(previewRequest.sourceIdx);
    setTextOpen(true);
  }, [previewRequest, activeSources]);

  const canAddPendingTab = useMemo(() => {
    if (!pendingTab || !onAddPendingTabToChat || activeSources.length >= MAX_MULTI_TAB_PAGES) {
      return false;
    }
    const norm = normalizeComparableUrl(pendingTab.url);
    if (primaryComparableUrl && norm === primaryComparableUrl) return false;
    return !attachedTabIds.has(pendingTab.tabId) && !attachedComparableUrls.has(norm);
  }, [
    pendingTab,
    onAddPendingTabToChat,
    activeSources.length,
    primaryComparableUrl,
    attachedTabIds,
    attachedComparableUrls,
  ]);

  const previewTarget = activeSources[previewSourceIdx] ?? activeSources[0] ?? null;
  const canOpenText = Boolean(previewTarget && previewTarget.paragraphs.length > 0);

  const isPart = Boolean(page?.partKey) && !historyBanner && !hasMultipleSources;
  const title = hasMultipleSources
    ? t(`${activeSources.length} 个标签页`, `${activeSources.length} tabs`)
    : page?.title || (page ? safeHostname(page.url) : t('没有打开的网页', 'No page open'));
  const subtitle = historyBanner
    ? [t('历史记录', 'History'), formatSavedTime(historyBanner.savedAt, isZh)]
        .filter(Boolean)
        .join(' · ')
    : hasMultipleSources
      ? [
          t(`${safeHostname(activeSources[0].url)} 等`, `${safeHostname(activeSources[0].url)} and more`),
          formatChars(
            activeSources.reduce((total, p) => total + p.charCount, 0),
            isZh,
          ),
        ].join(' · ')
      : page
        ? isPart
          ? safeHostname(page.url)
          : describePage(page, isZh)
        : '';

  const closeMenuAnd = (action: () => void) => () => {
    setMenu(null);
    action();
  };

  const usage = menu ? usageRef.current : null;
  const videoIssue = page?.contentType === 'video' ? page.video?.issue : undefined;

  return (
    <div className="ui-bar shrink-0">
      <header className="ui-top">
        {hideTitle && !extracting ? (
          <div className="flex-1" />
        ) : (
          <button
            type="button"
            onClick={() => canOpenText && setTextOpen(true)}
            disabled={!canOpenText}
            title={
              hasMultipleSources
                ? activeSources.map((s, i) => `${i + 1}. ${s.title || s.url}`).join('\n')
                : page?.title
            }
            className="flex-1 min-w-0 pr-1.5 text-left enabled:cursor-pointer rounded-[8px]"
          >
            {extracting ? (
              <span className="flex items-center gap-2">
                <FeatherMark live />
                <span className="truncate font-medium">
                  {page?.contentType === 'video'
                    ? t('正在读取视频字幕', 'Reading captions')
                    : t('正在读取网页', 'Reading the page')}
                </span>
              </span>
            ) : (
              <>
                <span className="block truncate font-semibold leading-[1.4]">{title}</span>
                {subtitle && <span className="ui-sub block truncate font-mono-tabular">{subtitle}</span>}
              </>
            )}
          </button>
        )}

        <button
          type="button"
          onClick={onOpenHistory}
          onPointerEnter={onPreloadHistory}
          onFocus={onPreloadHistory}
          title={t('历史', 'History')}
          aria-label={t('历史', 'History')}
          className="ui-ib fm-pressable"
        >
          <History strokeWidth={1.6} className="w-[18px] h-[18px]" />
        </button>

        <div ref={menuRef} className="relative">
          <button
            type="button"
            onClick={() => setMenu((v) => (v ? null : 'main'))}
            onPointerEnter={onPreloadSettings}
            onFocus={onPreloadSettings}
            title={t('更多', 'More')}
            aria-label={t('更多', 'More')}
            aria-haspopup="menu"
            aria-expanded={menu !== null}
            className="ui-ib fm-pressable"
          >
            <Ellipsis strokeWidth={1.6} className="w-[18px] h-[18px]" />
          </button>

          <AnimatePresence>
            {menu && (
              <m.div
                key="top-menu"
                variants={POPOVER_VARIANTS}
                initial="initial"
                animate="animate"
                exit="exit"
                className="ui-pop absolute right-0 top-full mt-1 z-40 origin-top-right w-[264px] max-w-[calc(100vw-20px)] max-h-[calc(100vh-72px)] overflow-y-auto p-1.5"
              >
                {menu === 'usage' && usage ? (
                  <ContextUsagePanel
                    usage={usage}
                    profile={activeProfile}
                    maxOutputTokens={maxOutputTokens}
                    onBack={() => setMenu('main')}
                  />
                ) : (
                  <>
                    {!historyBanner && !isPart && (
                      <button
                        type="button"
                        className="ui-mi"
                        disabled={extracting}
                        onClick={closeMenuAnd(onRefresh)}
                      >
                        <RefreshCw strokeWidth={1.6} className="w-[18px] h-[18px]" />
                        <span className="flex-1">{t('重新读取网页', 'Read page again')}</span>
                      </button>
                    )}
                    {onPickPart && (
                      <button
                        type="button"
                        className="ui-mi"
                        disabled={extracting}
                        onClick={closeMenuAnd(onPickPart)}
                      >
                        <SquareDashedMousePointer strokeWidth={1.6} className="w-[18px] h-[18px]" />
                        <span className="flex-1">{t('选择网页区域', 'Pick part of the page')}</span>
                      </button>
                    )}
                    {canOpenText && previewTarget && (
                      <button
                        type="button"
                        className="ui-mi"
                        onClick={closeMenuAnd(() => setTextOpen(true))}
                      >
                        <AlignLeft strokeWidth={1.6} className="w-[18px] h-[18px]" />
                        <span className="flex-1">{t('查看提取的正文', 'View extracted text')}</span>
                        <span className="ui-sub font-mono-tabular">
                          {t(`${previewTarget.paragraphs.length} 段`, `${previewTarget.paragraphs.length} ¶`)}
                        </span>
                      </button>
                    )}
                    {usage && (
                      <>
                        {(!historyBanner || canOpenText) && <div className="ui-sep" />}
                        <button
                          type="button"
                          className="ui-mi !block !py-2.5"
                          onClick={() => setMenu('usage')}
                        >
                          <span className="flex items-center gap-1 mb-2">
                            <span className="flex-1">{t('上下文', 'Context')}</span>
                            <span className="ui-sub font-mono-tabular">
                              {formatCompactTokens(usage.usedTokens)} /{' '}
                              {formatWindowLabel(usage.contextWindow)}
                            </span>
                            <ChevronRight
                              strokeWidth={1.6}
                              className="w-4 h-4 -mr-1"
                              style={{ color: 'var(--text-muted)' }}
                            />
                          </span>
                          <UsageBar usage={usage} />
                        </button>
                      </>
                    )}
                    <div className="ui-sep" />
                    <button type="button" className="ui-mi" onClick={closeMenuAnd(onOpenSettings)}>
                      <Settings strokeWidth={1.6} className="w-[18px] h-[18px]" />
                      <span className="flex-1">{t('设置', 'Settings')}</span>
                    </button>
                    {hasMessages && (
                      <button
                        type="button"
                        className="ui-mi ui-mi-danger"
                        onClick={closeMenuAnd(onClearChat)}
                      >
                        <Trash2 strokeWidth={1.6} className="w-[18px] h-[18px]" />
                        <span className="flex-1">
                          {historyBanner
                            ? t('删除此历史记录', 'Delete this record')
                            : t('清空这段对话', 'Clear this chat')}
                        </span>
                      </button>
                    )}
                  </>
                )}
              </m.div>
            )}
          </AnimatePresence>
        </div>

        {onToggleFloatingExpanded && (
          <button
            type="button"
            onClick={onToggleFloatingExpanded}
            title={floatingExpanded ? t('还原窗口', 'Restore window') : t('扩大窗口', 'Expand window')}
            aria-label={
              floatingExpanded ? t('还原窗口', 'Restore window') : t('扩大窗口', 'Expand window')
            }
            className="ui-ib fm-pressable"
          >
            {floatingExpanded ? (
              <Minimize2 strokeWidth={1.6} className="w-[17px] h-[17px]" />
            ) : (
              <Maximize2 strokeWidth={1.6} className="w-[17px] h-[17px]" />
            )}
          </button>
        )}
        {onCloseFloating && (
          <button
            type="button"
            onClick={onCloseFloating}
            title={t('关闭 (Esc)', 'Close (Esc)')}
            aria-label={t('关闭悬浮窗', 'Close floating window')}
            className="ui-ib fm-pressable"
          >
            <X strokeWidth={1.6} className="w-[19px] h-[19px]" />
          </button>
        )}
      </header>

      {/* Video subtitle fallback notice (e.g. Bilibili not logged in or no captions) */}
      {videoIssue && (
        <div className="px-3 pb-2.5">
          <div className="ui-note">
            <span className="flex-1">
              {videoIssue === 'login_required'
                ? t(
                    '没有登录 B 站，读不到 AI 字幕。登录后重新读取即可。',
                    'Sign in to Bilibili to get AI captions, then read the page again.',
                  )
                : videoIssue === 'fetch_failed'
                  ? t(
                      '没能读到这个视频的字幕。可以先展开页面自带的字幕面板，再重新读取。',
                      'Captions did not load. Try opening the native transcript panel, then read again.',
                    )
                  : t(
                      '这个视频没有字幕，只读到了标题和简介。',
                      'This video has no captions; only the title and description were read.',
                    )}
            </span>
            {videoIssue !== 'no_subtitles' && !historyBanner && (
              <button type="button" className="ui-link" disabled={extracting} onClick={onRefresh}>
                {t('重新读取', 'Read again')}
              </button>
            )}
          </div>
        </div>
      )}

      {isPart && page && !extracting && (
        <div className="px-3 pb-2.5">
          <div className="ui-note !pr-2">
            <span className="flex-1 font-mono-tabular">{describePart(page, isZh)}</span>
            <button
              type="button"
              onClick={onLeavePart}
              title={t('回到整个网页', 'Back to the whole page')}
              aria-label={t('回到整个网页', 'Back to the whole page')}
              className="ui-ib ui-ib-xs"
            >
              <X strokeWidth={1.6} className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {historyBanner && (
        <div className="px-3 pb-2.5">
          <div className="ui-note flex-wrap !gap-y-1">
            <span className="flex-1 min-w-[100px]">
              {historyBanner.contextStripped
                ? t(
                    '历史对话，原文已清理，仍可追问',
                    'Saved chat without the page text; you can still ask',
                  )
                : t('正在看历史对话', 'Viewing a saved chat')}
            </span>
            {onOpenHistoryUrl && (
              <button
                type="button"
                onClick={onOpenHistoryUrl}
                className="ui-link"
                style={{ color: 'var(--text-muted)' }}
              >
                {t('打开原网页', 'Open page')}
              </button>
            )}
            {onReturnToCurrentPage && (
              <button type="button" onClick={onReturnToCurrentPage} className="ui-link">
                {t('回到当前页', 'Current page')}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Shown when the user switches browser tabs while chatting */}
      <AnimatePresence>
        {!historyBanner && pendingTab && (
          <m.div
            key={pendingTab.url}
            initial={{ opacity: 0, height: 0 }}
            animate={{
              opacity: 1,
              height: 'auto',
              transition: { duration: 0.2, ease: EASE_FUNCTIONAL },
            }}
            exit={{ opacity: 0, height: 0, transition: { duration: 0.16, ease: EASE_FUNCTIONAL } }}
            className="overflow-hidden"
          >
            <div className="px-3 pb-2.5">
              <div className="ui-note !pr-2">
                <span className="truncate flex-1" title={pendingTab.title}>
                  {pendingTab.title || safeHostname(pendingTab.url)}
                </span>
                {canAddPendingTab && (
                  <button
                    type="button"
                    onClick={onAddPendingTabToChat}
                    className="ui-link"
                    style={{ color: 'var(--text-muted)' }}
                    title={t('和当前网页一起问', 'Ask about both pages together')}
                  >
                    {t('加入对话', 'Add')}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onSwitchToPendingTab(!pendingTab.hasSavedHistory)}
                  className="ui-link"
                >
                  {pendingTab.hasSavedHistory
                    ? t('查看对话', 'Open chat')
                    : t('总结它', 'Summarize')}
                </button>
                <button
                  type="button"
                  onClick={onDismissPendingTab}
                  className="ui-ib ui-ib-xs"
                  title={t('留在当前对话', 'Stay in this chat')}
                  aria-label={t('留在当前对话', 'Stay in this chat')}
                >
                  <X strokeWidth={1.6} className="w-[15px] h-[15px]" />
                </button>
              </div>
            </div>
          </m.div>
        )}
      </AnimatePresence>

      {/* Shown when the page was edited or got new content since it was summarized */}
      <AnimatePresence>
        {!historyBanner && !pendingTab && pageUpdated && hasMessages && (
          <m.div
            key="page-updated"
            initial={{ opacity: 0, height: 0 }}
            animate={{
              opacity: 1,
              height: 'auto',
              transition: { duration: 0.2, ease: EASE_FUNCTIONAL },
            }}
            exit={{ opacity: 0, height: 0, transition: { duration: 0.16, ease: EASE_FUNCTIONAL } }}
            className="overflow-hidden"
          >
            <div className="px-3 pb-2.5">
              <div className="ui-note !pr-2" role="status">
                <span className="flex-1">{t('网页内容有更新', 'This page has changed')}</span>
                <button
                  type="button"
                  onClick={onUpdateSummary}
                  disabled={extracting}
                  className="ui-link"
                  title={t('重新总结，现在的对话会留在历史里', 'Summarize again; this chat stays in history')}
                >
                  {t('更新总结', 'Update summary')}
                </button>
                <button
                  type="button"
                  onClick={onDismissPageUpdate}
                  className="ui-ib ui-ib-xs"
                  title={t('保留现在的总结', 'Keep this summary')}
                  aria-label={t('保留现在的总结', 'Keep this summary')}
                >
                  <X strokeWidth={1.6} className="w-[15px] h-[15px]" />
                </button>
              </div>
            </div>
          </m.div>
        )}
      </AnimatePresence>

      {/* Extracted text, covering the whole panel */}
      <AnimatePresence>
        {textOpen && previewTarget && (
          <m.div
            key="extracted-text"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0, transition: { duration: 0.2, ease: EASE_FUNCTIONAL } }}
            exit={{ opacity: 0, y: 8, transition: { duration: 0.14, ease: EASE_FUNCTIONAL } }}
            role="dialog"
            aria-label={t('提取的正文', 'Extracted text')}
            className="absolute inset-0 z-30 flex flex-col"
            style={{ backgroundColor: 'var(--bg-canvas)' }}
          >
            <header className="ui-top !pl-2.5">
              <button
                type="button"
                onClick={() => setTextOpen(false)}
                title={t('返回', 'Back')}
                aria-label={t('返回', 'Back')}
                className="ui-ib fm-pressable"
              >
                <ChevronLeft strokeWidth={1.6} className="w-5 h-5" />
              </button>
              <div className="flex-1 min-w-0 px-1.5">
                <div className="truncate font-semibold leading-[1.4]">
                  {t('提取的正文', 'Extracted text')}
                </div>
                <div className="ui-sub truncate" title={describeExtract(previewTarget, isZh)}>
                  {describeExtract(previewTarget, isZh)}
                </div>
              </div>
              {historyBanner && onOpenSourceUrl && (
                <button
                  type="button"
                  onClick={() => onOpenSourceUrl(previewTarget.url)}
                  title={t('打开原网页', 'Open page')}
                  aria-label={t('打开原网页', 'Open page')}
                  className="ui-ib fm-pressable"
                >
                  <ExternalLink strokeWidth={1.6} className="w-[17px] h-[17px]" />
                </button>
              )}
            </header>

            {hasMultipleSources && (
              <div className="ui-bar flex gap-1.5 px-5 pb-2.5 overflow-x-auto no-scrollbar shrink-0">
                {activeSources.map((src, idx) => (
                  <button
                    key={`${src.tabId}-${src.url}-${idx}`}
                    type="button"
                    aria-pressed={previewSourceIdx === idx}
                    onClick={() => setPreviewSourceIdx(idx)}
                    title={src.title || src.url}
                    className="ui-btn ui-btn-sm !justify-start max-w-[160px] shrink-0 aria-pressed:bg-[var(--acs)] aria-pressed:text-[var(--ac)]"
                  >
                    <Favicon url={src.url} favIconUrl={src.favIconUrl} className="w-4 h-4" />
                    <span className="truncate">{src.title || safeHostname(src.url)}</span>
                  </button>
                ))}
              </div>
            )}

            <div className="flex-1 min-h-0 overflow-y-auto px-5 pt-2 pb-6">
              <div className="ui-col">
                {previewTarget.paragraphs.map((p) => {
                  const canSeek =
                    typeof p.startTime === 'number' &&
                    onSeekVideo &&
                    previewTarget.tabId === page?.tabId;
                  return (
                    <div
                      key={p.index}
                      className="flex gap-3 py-2.5 leading-[1.7]"
                      style={{ contentVisibility: 'auto', containIntrinsicSize: 'auto 48px' }}
                    >
                      {canSeek ? (
                        <button
                          type="button"
                          onClick={() => onSeekVideo(p.startTime!)}
                          title={t('从这里播放', 'Play from here')}
                          className="ui-link self-start !text-[12px] leading-[24px] font-mono-tabular"
                        >
                          {formatTimestamp(p.startTime!)}
                        </button>
                      ) : (
                        <span
                          className="shrink-0 min-w-[18px] text-[12px] leading-[24px] font-semibold font-mono-tabular"
                          style={{ color: 'var(--ac)' }}
                        >
                          {hasMultipleSources ? `${previewSourceIdx + 1}-${p.index}` : p.index}
                        </span>
                      )}
                      <div className="min-w-0 flex-1 break-words">
                        {p.role === 'comment' && (
                          <div className="ui-sub">
                            {p.author ? `@${p.author}` : t('评论', 'Reply')}
                          </div>
                        )}
                        {p.text}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </m.div>
        )}
      </AnimatePresence>
    </div>
  );
}
