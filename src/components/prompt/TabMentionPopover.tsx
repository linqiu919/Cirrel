import { useEffect, useRef } from 'react';
import { m } from 'motion/react';
import { Check, Loader2, RefreshCw, Search, X } from 'lucide-react';
import type { BrowserTabSummary } from '../../types';
import { POPOVER_VARIANTS } from '../../lib/motion';
import { useI18n } from '../../lib/i18n';
import { MAX_MULTI_TAB_PAGES } from '../../lib/multiTab';
import { Favicon } from '../Favicon';

interface TabMentionPopoverProps {
  tabs: BrowserTabSummary[];
  loading: boolean;
  selectedIndex: number;
  primaryTabId?: number;
  primaryComparableUrl?: string;
  attachedTabIds: Set<number>;
  attachedComparableUrls: Set<string>;
  attachingTabIds: Set<number>;
  totalSourceCount: number;
  normalizeUrl: (url: string) => string;
  /** When opened via the bottom toolbar button (instead of inline `@`), show search & refresh controls */
  showSearch?: boolean;
  searchQuery?: string;
  onChangeSearch?: (q: string) => void;
  onRefresh?: () => void;
  onClose?: () => void;
  onHoverIndex: (idx: number) => void;
  onSelect: (tab: BrowserTabSummary) => void;
}

function safeHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

export function TabMentionPopover({
  tabs,
  loading,
  selectedIndex,
  primaryTabId,
  primaryComparableUrl,
  attachedTabIds,
  attachedComparableUrls,
  attachingTabIds,
  totalSourceCount,
  normalizeUrl,
  showSearch = false,
  searchQuery = '',
  onChangeSearch,
  onRefresh,
  onClose,
  onHoverIndex,
  onSelect,
}: TabMentionPopoverProps) {
  const { t } = useI18n();
  const limitReached = totalSourceCount >= MAX_MULTI_TAB_PAGES;
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!showSearch) return;
    const timer = window.setTimeout(() => {
      searchInputRef.current?.focus({ preventScroll: true });
    }, 60);
    return () => window.clearTimeout(timer);
  }, [showSearch]);

  return (
    <m.div
      key="tab-mention-popover"
      variants={POPOVER_VARIANTS}
      initial="initial"
      animate="animate"
      exit="exit"
      className="ui-pop origin-bottom-left absolute bottom-full left-0 right-0 mb-2 max-w-[440px] p-1.5 z-30"
    >
      <div className="ui-sub flex items-center gap-2 pl-2.5 pr-1 pb-1.5 min-h-[30px]">
        <span className="flex-1 truncate">
          {t('引用标签页，和当前网页一起问', 'Ask about these tabs together')}
        </span>
        <span className="font-mono-tabular shrink-0">
          {totalSourceCount} / {MAX_MULTI_TAB_PAGES}
        </span>
        {showSearch && onRefresh && (
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            title={t('刷新列表', 'Refresh list')}
            aria-label={t('刷新列表', 'Refresh list')}
            className="ui-ib ui-ib-xs"
          >
            <RefreshCw
              strokeWidth={1.6}
              className={`w-[14px] h-[14px] ${loading ? 'animate-spin' : ''}`}
            />
          </button>
        )}
      </div>

      {showSearch && onChangeSearch && (
        <div className="ui-find mb-1">
          <Search strokeWidth={1.6} className="w-4 h-4 shrink-0" />
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => onChangeSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && onClose) {
                e.preventDefault();
                e.stopPropagation();
                onClose();
              }
            }}
            placeholder={t('搜索标题或网址', 'Search title or URL')}
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onChangeSearch('')}
              aria-label={t('清空搜索', 'Clear search')}
              className="cursor-pointer"
            >
              <X strokeWidth={1.6} className="w-4 h-4" />
            </button>
          )}
        </div>
      )}

      <div className="max-h-[min(280px,40vh)] overflow-y-auto">
        {tabs.length === 0 ? (
          <div className="ui-sub flex items-center gap-2 px-2.5 py-3">
            {loading && <Loader2 className="w-4 h-4 animate-spin" />}
            {loading
              ? t('正在读取标签页', 'Loading tabs')
              : t('没有匹配的标签页', 'No matching tabs')}
          </div>
        ) : (
          tabs.map((tab, idx) => {
            const normUrl = normalizeUrl(tab.url);
            const isPrimary =
              (primaryTabId !== undefined && tab.tabId === primaryTabId) ||
              Boolean(primaryComparableUrl && normUrl === primaryComparableUrl);
            const isAttached =
              !isPrimary &&
              (attachedTabIds.has(tab.tabId) || attachedComparableUrls.has(normUrl));
            const isBusy = attachingTabIds.has(tab.tabId);
            const disabled = isPrimary || (!isAttached && limitReached) || isBusy;
            const selected = idx === selectedIndex;
            const host = safeHost(tab.url);
            const note = isPrimary
              ? t('当前网页', 'Current page')
              : tab.discarded && !isAttached
                ? t('已休眠，选中后自动唤醒', 'Sleeping, wakes when selected')
                : !isAttached && limitReached
                  ? t('已到数量上限', 'Limit reached')
                  : '';

            return (
              <button
                key={tab.tabId}
                type="button"
                disabled={disabled}
                data-active={selected && !disabled}
                onMouseEnter={() => onHoverIndex(idx)}
                onClick={() => !disabled && onSelect(tab)}
                className="ui-mi"
              >
                <Favicon url={tab.url} favIconUrl={tab.favIconUrl} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{tab.title || host || tab.url}</span>
                  <span className="ui-sub block truncate">
                    {[host, note].filter(Boolean).join(' · ')}
                  </span>
                </span>
                {isBusy ? (
                  <Loader2 className="w-[18px] h-[18px] animate-spin" />
                ) : (
                  <span className="ui-check" data-checked={isPrimary || isAttached}>
                    <Check strokeWidth={2.6} className="w-3.5 h-3.5" />
                  </span>
                )}
              </button>
            );
          })
        )}
      </div>
    </m.div>
  );
}
