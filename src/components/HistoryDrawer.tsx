import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, m } from 'motion/react';
import { ExternalLink, Layers, Search, Trash2, X } from 'lucide-react';
import type { HistorySessionItem } from '../types';
import { resolveStaticFaviconSrc } from '../lib/favicon';
import { useI18n } from '../lib/i18n';
import { listSessionIndex, subscribeSessionIndex } from '../lib/storage';
import { sanitizeHttpUrl } from '../lib/webSearchRouting';
import { BACKDROP_VARIANTS, DRAWER_VARIANTS, OVERLAY_VARIANTS } from '../lib/motion';
import { Favicon } from './Favicon';
import { LayerHeader } from './LayerHeader';
import { Segmented } from './settings/primitives';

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

type TypeFilter = 'all' | 'multi' | 'article' | 'video' | 'discussion';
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
      if (e.key !== 'Escape' || e.isComposing) return;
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
      if (item.isMultiTab) set.add('multi');
      else if (item.contentType === 'video') set.add('video');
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
        const normalizedType: Exclude<TypeFilter, 'all'> = item.isMultiTab
          ? 'multi'
          : item.contentType === 'video'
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
        item.preview.toLowerCase().includes(q) ||
        Boolean(item.sourceTitles?.some((st) => st.toLowerCase().includes(q)))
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

  const typeLabels: Record<TypeFilter, string> = {
    all: t('全部', 'All'),
    article: t('网页', 'Pages'),
    video: t('视频', 'Videos'),
    discussion: t('讨论帖', 'Threads'),
    multi: t('多标签', 'Tabs'),
  };
  const typeOrder: TypeFilter[] = ['all', 'article', 'video', 'discussion', 'multi'];
  const normalizedQuery = query.trim().toLowerCase();

  const describeItem = (item: HistorySessionItem): string =>
    [
      item.isMultiTab
        ? t(`多标签 ${item.sourceCount || 2} 页`, `${item.sourceCount || 2} tabs`)
        : item.contentType === 'video'
          ? t('视频', 'Video')
          : item.contentType === 'discussion'
            ? t('讨论帖', 'Thread')
            : '',
      formatRelativeTime(item.updatedAt, groupedItems.now, isZh),
      t(`${item.messageCount} 条`, `${item.messageCount} messages`),
      liveTabKey && item.key === liveTabKey
        ? t('当前页', 'This page')
        : item.key === activeSessionKey
          ? t('正在看', 'Open now')
          : '',
      item.partExcerpt ? t(`选中「${item.partExcerpt}」`, `Selected “${item.partExcerpt}”`) : '',
    ]
      .filter(Boolean)
      .join(' · ');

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
            style={{ backgroundColor: 'var(--backdrop-scrim)', willChange: 'opacity' }}
          />
          <m.div
            role="dialog"
            aria-modal="true"
            aria-label={t('历史', 'History')}
            variants={DRAWER_VARIANTS}
            className="relative w-full max-w-[460px] h-full flex flex-col overflow-hidden"
            style={{
              backgroundColor: 'var(--bg-canvas)',
              boxShadow: 'var(--shadow-drawer)',
              willChange: 'transform',
              contain: 'layout paint',
            }}
          >
            <LayerHeader title={t('历史', 'History')} onBack={onClose}>
              {items.length > 0 && (
                <button
                  type="button"
                  disabled={clearingAll}
                  onClick={handleClearAllClick}
                  className="ui-link px-2.5"
                  style={{ color: 'var(--danger)' }}
                >
                  {t('清空', 'Clear all')}
                </button>
              )}
            </LayerHeader>

            {items.length > 0 && (
              <div className="shrink-0 px-5 pb-1 pt-4 space-y-2.5">
                <label className="ui-find">
                  <Search strokeWidth={1.6} className="w-4 h-4 shrink-0" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={t('搜索标题、网址或内容', 'Search title, URL or text')}
                  />
                  {query && (
                    <button
                      type="button"
                      onClick={() => setQuery('')}
                      className="ui-ib ui-ib-xs hover:!bg-[var(--bg-hover)]"
                      title={t('清除搜索', 'Clear search')}
                      aria-label={t('清除搜索', 'Clear search')}
                    >
                      <X strokeWidth={1.6} className="w-3.5 h-3.5" />
                    </button>
                  )}
                </label>

                {showTypeFilters && (
                  <Segmented<TypeFilter>
                    label={t('类型', 'Type')}
                    value={effectiveTypeFilter}
                    onChange={setTypeFilter}
                    options={typeOrder
                      .filter((id) => id === 'all' || availableTypes.has(id))
                      .map((id) => ({ value: id, label: typeLabels[id] }))}
                  />
                )}
              </div>
            )}

            <div className="flex-1 min-h-0 overflow-y-auto px-5 pt-4 pb-6 space-y-5">
              {loading && items.length === 0 ? (
                <p className="ui-sub py-12 text-center">{t('正在读取', 'Loading')}</p>
              ) : groupedItems.groups.length === 0 ? (
                <div className="pt-[18vh] text-center">
                  <p className="font-medium">
                    {items.length === 0
                      ? t('还没有历史', 'No history yet')
                      : t('没有找到', 'Nothing found')}
                  </p>
                  <p className="ui-sub mt-1">
                    {items.length === 0
                      ? t(
                          '总结过的网页和视频会存在本机，方便回看和继续提问。',
                          'Pages and videos you summarize are saved on this device.',
                        )
                      : t('换个关键词，或选「全部」再试。', 'Try another word, or choose All.')}
                  </p>
                </div>
              ) : (
                <>
                  {groupedItems.groups.map((group) => (
                    <section key={group.key}>
                      <div className="ui-cap">{group.label}</div>
                      <div className="ui-group">
                        {group.list.map((item) => {
                          const canOpenUrl = Boolean(sanitizeHttpUrl(item.url));
                          const title = item.title || safeHostname(item.url) || item.url;
                          const previewMatched =
                            normalizedQuery &&
                            item.preview.toLowerCase().includes(normalizedQuery);

                          return (
                            <div key={item.key} className="group ui-row !gap-1 !py-0">
                              <button
                                type="button"
                                onClick={() => onSelectSession(item)}
                                title={
                                  item.isMultiTab && item.sourceTitles?.length
                                    ? item.sourceTitles.join('\n')
                                    : title
                                }
                                className="flex-1 min-w-0 flex items-center gap-3 py-[9px] text-left cursor-pointer rounded-[8px]"
                              >
                                {item.isMultiTab ? (
                                  <Layers
                                    strokeWidth={1.6}
                                    className="w-[18px] h-[18px] shrink-0"
                                    style={{ color: 'var(--text-muted)' }}
                                  />
                                ) : (
                                  // Already-resolved icons only, so a long list never triggers remote fetches
                                  <Favicon
                                    url={item.url}
                                    favIconUrl={
                                      resolveStaticFaviconSrc(item.url, item.favIconUrl) || undefined
                                    }
                                  />
                                )}
                                <span className="min-w-0 flex-1">
                                  <span className="block truncate font-medium leading-[1.45]">
                                    {title}
                                  </span>
                                  <span className="ui-sub block truncate font-mono-tabular">
                                    {describeItem(item)}
                                  </span>
                                  {previewMatched && (
                                    <span className="ui-sub line-clamp-2 break-words">
                                      {item.preview}
                                    </span>
                                  )}
                                </span>
                              </button>

                              <span className="hidden group-hover:flex group-focus-within:flex shrink-0 -mr-1.5">
                                {canOpenUrl && (
                                  <button
                                    type="button"
                                    onClick={() => onOpenOriginalUrl(item.url)}
                                    title={t('打开原网页', 'Open the page')}
                                    aria-label={t('打开原网页', 'Open the page')}
                                    className="ui-ib ui-ib-sm"
                                  >
                                    <ExternalLink strokeWidth={1.6} className="w-4 h-4" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  disabled={deletingKey === item.key}
                                  onClick={(e) => handleDelete(e, item.key)}
                                  title={t('删除', 'Delete')}
                                  aria-label={t('删除', 'Delete')}
                                  className="ui-ib ui-ib-sm ui-ib-danger"
                                >
                                  <Trash2 strokeWidth={1.6} className="w-4 h-4" />
                                </button>
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  ))}
                  <p className="ui-sub text-center">
                    {t(
                      '最多保留 200 条，最近 15 条含原文',
                      'Keeps up to 200 records; the latest 15 include the page text',
                    )}
                  </p>
                </>
              )}
            </div>
          </m.div>
        </m.div>
      )}
    </AnimatePresence>
  );
}
