import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, m } from 'motion/react';
import {
  ChevronsRight,
  ExternalLink,
  FileText,
  Globe,
  History,
  MessageSquare,
  PlayCircle,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { HistorySessionItem } from '../types';
import { resolveStaticFaviconSrc } from '../lib/favicon';
import { useI18n } from '../lib/i18n';
import { listSessionIndex, subscribeSessionIndex } from '../lib/storage';
import { sanitizeHttpUrl } from '../lib/webSearchRouting';
import { BACKDROP_VARIANTS, DRAWER_VARIANTS, OVERLAY_VARIANTS } from '../lib/motion';

interface HistoryDrawerProps {
  open: boolean;
  /** Session key currently displayed in the main panel (either active page or viewing history) */
  activeSessionKey: string;
  /** Normalized URL of the current live browser tab, if any */
  liveTabKey?: string;
  onClose: () => void;
  onSelectSession: (item: HistorySessionItem) => void;
  onOpenOriginalUrl: (url: string) => void;
  onDeleteSession: (key: string) => Promise<void> | void;
  onClearAll: () => Promise<void> | void;
}

type TypeFilter = 'all' | 'article' | 'video' | 'discussion';
type TimeBucketKey = 'today' | 'yesterday' | 'week' | 'older';

function safeHostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

function getTimeBucket(ts: number, startOfToday: number): TimeBucketKey {
  const dayMs = 24 * 60 * 60 * 1000;
  if (ts >= startOfToday) return 'today';
  if (ts >= startOfToday - dayMs) return 'yesterday';
  if (ts >= startOfToday - 6 * dayMs) return 'week';
  return 'older';
}

function formatRelativeTime(ts: number, now: number, isZh: boolean): string {
  if (!ts) return '';
  const diffSec = Math.max(0, Math.floor((now - ts) / 1000));
  if (diffSec < 60) return isZh ? '刚刚' : 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return isZh ? `${diffMin} 分钟前` : `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const startOfToday = new Date(now).setHours(0, 0, 0, 0);
  const dayMs = 24 * 60 * 60 * 1000;
  if (ts >= startOfToday) {
    return diffHr < 6 ? (isZh ? `${diffHr} 小时前` : `${diffHr}h ago`) : `${hh}:${mm}`;
  }
  if (ts >= startOfToday - dayMs) {
    return isZh ? `昨天 ${hh}:${mm}` : `Yesterday ${hh}:${mm}`;
  }
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const sameYear = d.getFullYear() === new Date(now).getFullYear();
  if (sameYear) {
    return `${month}-${day} ${hh}:${mm}`;
  }
  return `${d.getFullYear()}-${month}-${day}`;
}

export function HistoryDrawer({
  open,
  activeSessionKey,
  liveTabKey,
  onClose,
  onSelectSession,
  onOpenOriginalUrl,
  onDeleteSession,
  onClearAll,
}: HistoryDrawerProps) {
  const { isZh, t } = useI18n();
  const [items, setItems] = useState<HistorySessionItem[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [failedFavicons, setFailedFavicons] = useState<Set<string>>(() => new Set());
  const [deletingKey, setDeletingKey] = useState<string | null>(null);
  const [clearingAll, setClearingAll] = useState(false);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Warm the lightweight history index once on mount & keep synced across windows,
  // so first open renders items immediately on frame 0 with zero mid-animation reflow.
  useEffect(() => {
    let cancelled = false;
    listSessionIndex()
      .then((list) => {
        if (cancelled) return;
        setItems(list);
        setHydrated(true);
      })
      .catch(() => {
        if (!cancelled) setHydrated(true);
      });

    const unsub = subscribeSessionIndex((next) => {
      if (!cancelled) {
        setItems(next);
        setHydrated(true);
      }
    });

    return () => {
      cancelled = true;
      unsub();
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    if (!hydrated) {
      setLoading(true);
      listSessionIndex()
        .then((list) => {
          if (cancelled) return;
          setItems(list);
          setHydrated(true);
        })
        .catch(() => {
          if (!cancelled) setHydrated(true);
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }

    // Defer focus until after the slide-in spring settles to avoid mid-animation layout jank
    const timer = window.setTimeout(() => {
      searchInputRef.current?.focus({ preventScroll: true });
    }, 280);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, hydrated]);

  // Reset transient search when closed
  useEffect(() => {
    if (!open) {
      setQuery('');
      setTypeFilter('all');
    }
  }, [open]);

  // Capture Escape key so closing HistoryDrawer does not close floating window
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, onClose]);

  const availableTypes = useMemo(() => {
    const set = new Set<TypeFilter>();
    for (const item of items) {
      if (item.contentType === 'video') set.add('video');
      else if (item.contentType === 'discussion') set.add('discussion');
      else set.add('article');
    }
    return set;
  }, [items]);

  const showTypeFilters = availableTypes.size >= 2;
  const effectiveTypeFilter: TypeFilter =
    typeFilter !== 'all' && availableTypes.has(typeFilter) ? typeFilter : 'all';

  useEffect(() => {
    if (typeFilter !== effectiveTypeFilter) {
      setTypeFilter('all');
    }
  }, [typeFilter, effectiveTypeFilter]);

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (effectiveTypeFilter !== 'all') {
        const normalizedType: Exclude<TypeFilter, 'all'> =
          item.contentType === 'video'
            ? 'video'
            : item.contentType === 'discussion'
              ? 'discussion'
              : 'article';
        if (normalizedType !== effectiveTypeFilter) return false;
      }
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.url.toLowerCase().includes(q) ||
        item.preview.toLowerCase().includes(q)
      );
    });
  }, [items, query, effectiveTypeFilter]);

  const groupedItems = useMemo(() => {
    const now = Date.now();
    const startOfToday = new Date(now).setHours(0, 0, 0, 0);
    const buckets: Record<TimeBucketKey, HistorySessionItem[]> = {
      today: [],
      yesterday: [],
      week: [],
      older: [],
    };
    for (const item of filteredItems) {
      buckets[getTimeBucket(item.updatedAt, startOfToday)].push(item);
    }
    const order: { key: TimeBucketKey; label: string }[] = [
      { key: 'today', label: isZh ? '今天' : 'Today' },
      { key: 'yesterday', label: isZh ? '昨天' : 'Yesterday' },
      { key: 'week', label: isZh ? '近 7 天' : 'Last 7 Days' },
      { key: 'older', label: isZh ? '更早' : 'Earlier' },
    ];
    return {
      now,
      groups: order
        .map((meta) => ({ ...meta, list: buckets[meta.key] }))
        .filter((g) => g.list.length > 0),
    };
  }, [filteredItems, isZh]);

  const handleDelete = async (e: React.MouseEvent, key: string) => {
    e.stopPropagation();
    if (deletingKey === key) return;
    setDeletingKey(key);
    try {
      await onDeleteSession(key);
      setItems((prev) => prev.filter((item) => item.key !== key));
    } finally {
      setDeletingKey(null);
    }
  };

  const handleClearAllClick = async () => {
    if (items.length === 0 || clearingAll) return;
    const confirmed = window.confirm(
      isZh
        ? `确定清空全部 ${items.length} 条历史总结与对话记录吗？此操作无法撤销。`
        : `Clear all ${items.length} saved summary & chat records? This cannot be undone.`,
    );
    if (!confirmed) return;
    setClearingAll(true);
    try {
      await onClearAll();
      setItems([]);
    } finally {
      setClearingAll(false);
    }
  };

  const handleFaviconError = (key: string) => {
    setFailedFavicons((prev) => {
      if (prev.has(key)) return prev;
      const next = new Set(prev);
      next.add(key);
      return next;
    });
  };

  return (
    <AnimatePresence>
      {open && (
        <m.div
          key="history-overlay"
          variants={OVERLAY_VARIANTS}
          initial="initial"
          animate="animate"
          exit="exit"
          className="fixed inset-0 z-40 flex justify-end overflow-hidden"
        >
          <m.div
            variants={BACKDROP_VARIANTS}
            onClick={onClose}
            className="absolute inset-0"
            style={{
              backgroundColor: 'var(--backdrop-scrim)',
              willChange: 'opacity',
            }}
          />
          <m.div
            role="dialog"
            aria-modal="true"
            aria-label={t('历史记录', 'History')}
            variants={DRAWER_VARIANTS}
            className="relative w-full max-w-[460px] h-full flex flex-col overflow-hidden"
            style={{
              backgroundColor: 'var(--bg-canvas)',
              boxShadow: 'var(--shadow-drawer)',
              willChange: 'transform',
              contain: 'layout paint',
            }}
          >
            {/* Header */}
            <div
              className="shrink-0 flex items-center justify-between px-3.5 py-2.5 border-b"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <div className="flex items-center gap-2 min-w-0">
                <History
                  strokeWidth={1.85}
                  className="w-[18px] h-[18px] shrink-0"
                  style={{ color: 'var(--text-primary)' }}
                />
                <span className="text-[13.5px] font-semibold truncate">
                  {t('历史记录', 'History')}
                </span>
                {items.length > 0 && (
                  <span
                    className="font-mono-tabular text-[11px] px-1.5 py-[1px] rounded-full shrink-0"
                    style={{
                      backgroundColor: 'var(--bg-subtle)',
                      color: 'var(--text-muted)',
                    }}
                  >
                    {items.length}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {items.length > 0 && (
                  <button
                    type="button"
                    disabled={clearingAll}
                    onClick={handleClearAllClick}
                    className="fm-pressable inline-flex items-center gap-1 px-2 h-7 rounded-[7px] text-[11.5px] font-medium hover:bg-[var(--danger-soft)] hover:text-[var(--danger)] cursor-pointer disabled:opacity-50"
                    style={{ color: 'var(--text-muted)' }}
                    title={t('清空全部历史记录', 'Clear all history')}
                  >
                    <Trash2 strokeWidth={1.8} className="w-3.5 h-3.5" />
                    <span>{t('清空', 'Clear')}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="fm-pressable inline-flex items-center gap-1 px-2 h-7 rounded-[7px] text-[12px] font-medium hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
                  style={{ color: 'var(--text-secondary)' }}
                  title={t('收起历史记录', 'Collapse history')}
                  aria-label={t('收起历史记录', 'Collapse history')}
                >
                  <span>{t('收起', 'Collapse')}</span>
                  <ChevronsRight strokeWidth={1.85} className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Search & Optional Content-Type Filter */}
            <div
              className="shrink-0 px-3 py-2.5 border-b space-y-2"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <div
                className="flex items-center gap-2 px-2.5 h-8 rounded-[8px] border focus-within:border-[var(--accent-border)] transition-colors"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <Search
                  strokeWidth={1.85}
                  className="w-3.5 h-3.5 shrink-0"
                  style={{ color: 'var(--text-muted)' }}
                />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t('搜索标题、网址或摘要内容...', 'Search title, URL or summary...')}
                  className="min-w-0 flex-1 bg-transparent text-[12.5px] outline-none placeholder:text-[var(--text-muted)]"
                  style={{ color: 'var(--text-primary)' }}
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery('')}
                    className="p-0.5 rounded hover:bg-[var(--bg-subtle)] cursor-pointer"
                    style={{ color: 'var(--text-muted)' }}
                    aria-label={t('清除搜索', 'Clear search')}
                  >
                    <X strokeWidth={1.9} className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {showTypeFilters && (
                <div className="flex items-center gap-1.5 flex-wrap">
                  {(
                    [
                      { id: 'all' as const, label: t('全部', 'All'), show: true },
                      {
                        id: 'article' as const,
                        label: t('网页', 'Pages'),
                        show: availableTypes.has('article'),
                      },
                      {
                        id: 'video' as const,
                        label: t('视频', 'Videos'),
                        show: availableTypes.has('video'),
                      },
                      {
                        id: 'discussion' as const,
                        label: t('讨论帖', 'Threads'),
                        show: availableTypes.has('discussion'),
                      },
                    ]
                  )
                    .filter((tab) => tab.show)
                    .map((tab) => {
                      const active = effectiveTypeFilter === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setTypeFilter(tab.id)}
                          className="fm-pressable px-2.5 py-0.5 rounded-full text-[11.5px] border cursor-pointer transition-colors"
                          style={
                            active
                              ? {
                                  backgroundColor: 'var(--btn-primary-bg)',
                                  borderColor: 'var(--btn-primary-bg)',
                                  color: 'var(--btn-primary-fg)',
                                  fontWeight: 500,
                                }
                              : {
                                  backgroundColor: 'transparent',
                                  borderColor: 'var(--border-subtle)',
                                  color: 'var(--text-secondary)',
                                }
                          }
                        >
                          {tab.label}
                        </button>
                      );
                    })}
                </div>
              )}
            </div>

            {/* Scrollable History List */}
            <div className="flex-1 min-h-0 overflow-y-auto px-3 py-3 space-y-4">
              {loading && items.length === 0 ? (
                <div
                  className="py-12 text-center text-[12px]"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {t('正在加载历史记录...', 'Loading history...')}
                </div>
              ) : groupedItems.groups.length === 0 ? (
                <div className="py-14 px-6 flex flex-col items-center text-center gap-2">
                  <div
                    className="w-10 h-10 rounded-[11px] flex items-center justify-center border"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-muted)',
                    }}
                  >
                    <History strokeWidth={1.7} className="w-5 h-5" />
                  </div>
                  <div className="text-[13px] font-medium" style={{ color: 'var(--text-primary)' }}>
                    {items.length === 0
                      ? t('暂无历史总结记录', 'No saved history yet')
                      : t('未找到匹配的历史记录', 'No matching history records')}
                  </div>
                  <p className="text-[11.5px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                    {items.length === 0
                      ? t(
                          '总结网页或视频后会自动保存在本地，方便随时回看与继续追问。',
                          'Summaries and chats are saved locally so you can revisit and continue anytime.',
                        )
                      : t('试试更换关键词或切换筛选条件', 'Try another keyword or clear filters')}
                  </p>
                </div>
              ) : (
                groupedItems.groups.map((group) => (
                  <section key={group.key} className="space-y-1.5">
                    <div
                      className="px-1 flex items-center justify-between text-[11px] font-medium"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <span>{group.label}</span>
                      <span className="font-mono-tabular">{group.list.length}</span>
                    </div>

                    <div className="space-y-1.5">
                      {group.list.map((item) => {
                        const isActive = item.key === activeSessionKey;
                        const isLivePage = Boolean(liveTabKey && item.key === liveTabKey);
                        const host = safeHostname(item.url);
                        const faviconSrc = resolveStaticFaviconSrc(item.url, item.favIconUrl);
                        const showFavicon = Boolean(faviconSrc) && !failedFavicons.has(item.key);
                        const canOpenUrl = Boolean(sanitizeHttpUrl(item.url));
                        const isVideo = item.contentType === 'video';
                        const isDiscussion = item.contentType === 'discussion';

                        return (
                          <div
                            key={item.key}
                            role="button"
                            tabIndex={0}
                            onClick={() => onSelectSession(item)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                onSelectSession(item);
                              }
                            }}
                            className="group relative rounded-[10px] border px-2.5 py-2 transition-colors cursor-pointer hover:bg-[var(--bg-subtle)]"
                            style={{
                              backgroundColor: 'var(--bg-surface)',
                              borderColor: isActive
                                ? 'var(--card-active-border)'
                                : 'var(--border-subtle)',
                              boxShadow: isActive ? 'var(--card-active-shadow)' : undefined,
                            }}
                          >
                            <div className="flex items-start gap-2.5">
                              {/* Site Favicon */}
                              <span
                                className="w-6 h-6 mt-0.5 rounded-[6px] flex items-center justify-center shrink-0 p-[2px]"
                                style={{ backgroundColor: 'var(--bg-subtle)' }}
                              >
                                {showFavicon ? (
                                  <img
                                    src={faviconSrc}
                                    alt=""
                                    className="w-full h-full object-contain"
                                    onError={() => handleFaviconError(item.key)}
                                  />
                                ) : (
                                  <Globe
                                    strokeWidth={1.8}
                                    className="w-3.5 h-3.5 shrink-0"
                                    style={{ color: 'var(--text-muted)' }}
                                  />
                                )}
                              </span>

                              <div className="min-w-0 flex-1 space-y-1">
                                {/* Title Row */}
                                <div className={`flex items-center gap-1.5 ${canOpenUrl ? 'pr-12' : 'pr-7'}`}>
                                  <span
                                    className="text-[12.5px] font-medium truncate leading-snug"
                                    style={{ color: 'var(--text-primary)' }}
                                    title={item.title}
                                  >
                                    {item.title || host || item.url}
                                  </span>
                                  {isLivePage && (
                                    <span
                                      className="px-1.5 py-[0.5px] rounded text-[10px] font-medium shrink-0"
                                      style={{
                                        backgroundColor: 'var(--bg-subtle)',
                                        color: 'var(--text-secondary)',
                                      }}
                                    >
                                      {t('当前页', 'Current')}
                                    </span>
                                  )}
                                </div>

                                {/* Meta Row */}
                                <div
                                  className="flex items-center gap-1.5 text-[11px] font-mono-tabular leading-tight overflow-hidden whitespace-nowrap"
                                  style={{ color: 'var(--text-muted)' }}
                                >
                                  {host && <span className="truncate max-w-[125px]">{host}</span>}
                                  {isVideo && (
                                    <>
                                      <span>·</span>
                                      <span
                                        className="inline-flex items-center gap-0.5 px-1 py-[0.5px] rounded text-[10px] font-medium shrink-0"
                                        style={{
                                          backgroundColor: 'var(--seek-bg)',
                                          color: 'var(--seek-fg)',
                                        }}
                                      >
                                        <PlayCircle strokeWidth={2} className="w-2.5 h-2.5" />
                                        {t('视频', 'Video')}
                                      </span>
                                    </>
                                  )}
                                  {isDiscussion && (
                                    <>
                                      <span>·</span>
                                      <span
                                        className="inline-flex items-center gap-0.5 px-1 py-[0.5px] rounded text-[10px] font-medium shrink-0"
                                        style={{
                                          backgroundColor: 'var(--cite-bg)',
                                          color: 'var(--cite-fg)',
                                        }}
                                      >
                                        <MessageSquare strokeWidth={2} className="w-2.5 h-2.5" />
                                        {t('讨论帖', 'Thread')}
                                      </span>
                                    </>
                                  )}
                                  <span>·</span>
                                  <span className="shrink-0">
                                    {formatRelativeTime(item.updatedAt, groupedItems.now, isZh)}
                                  </span>
                                  <span>·</span>
                                  <span className="shrink-0 inline-flex items-center gap-0.5">
                                    <FileText strokeWidth={1.8} className="w-2.5 h-2.5" />
                                    {isZh ? `${item.messageCount} 条` : `${item.messageCount}`}
                                  </span>
                                </div>

                                {/* Preview Snippet */}
                                {item.preview && (
                                  <p
                                    className="text-[11.5px] leading-relaxed line-clamp-2 break-words"
                                    style={{ color: 'var(--text-secondary)' }}
                                  >
                                    {item.preview}
                                  </p>
                                )}
                              </div>
                            </div>

                            {/* Hover Actions (Open Original + Delete) */}
                            <div className="absolute top-2 right-2 flex items-center gap-0.5 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity">
                              {canOpenUrl && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onOpenOriginalUrl(item.url);
                                  }}
                                  title={t('打开原网页', 'Open original page')}
                                  aria-label={t('打开原网页', 'Open original page')}
                                  className="fm-pressable inline-flex items-center justify-center w-6 h-6 rounded-[6px] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                                  style={{ color: 'var(--text-muted)' }}
                                >
                                  <ExternalLink strokeWidth={1.85} className="w-3.5 h-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={deletingKey === item.key}
                                onClick={(e) => handleDelete(e, item.key)}
                                title={t('删除此记录', 'Delete record')}
                                aria-label={t('删除此记录', 'Delete record')}
                                className="fm-pressable inline-flex items-center justify-center w-6 h-6 rounded-[6px] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)] cursor-pointer disabled:opacity-45"
                                style={{ color: 'var(--text-muted)' }}
                              >
                                <Trash2 strokeWidth={1.85} className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                ))
              )}
            </div>

            {/* Footer retention info */}
            {items.length > 0 && (
              <div
                className="shrink-0 px-3.5 py-2 border-t text-[11px] flex items-center justify-between gap-2"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-muted)',
                }}
              >
                <span className="truncate">
                  {t(
                    '本地最多保留 200 条记录，最近 15 条含完整原文',
                    'Stores up to 200 records locally (latest 15 keep full text)',
                  )}
                </span>
              </div>
            )}
          </m.div>
        </m.div>
      )}
    </AnimatePresence>
  );
}
