import { useEffect, useMemo, useRef, useState } from 'react';
import { m } from 'motion/react';
import { Check, RefreshCw, Search, X } from 'lucide-react';
import type { FetchedModelItem, LLMProtocol, ProviderProfile } from '../../types';
import { PROTOCOL_META, isLocalEndpoint } from '../../lib/defaults';
import { POPOVER_VARIANTS } from '../../lib/motion';
import { useI18n } from '../../lib/i18n';
import { ModelIcon } from '../ModelIcon';

export interface ModelGroupItem {
  profile: ProviderProfile;
  models: FetchedModelItem[];
  totalCount: number;
}

interface ModelPickerPopoverProps {
  modelGroups: ModelGroupItem[];
  totalAvailableModels: number;
  modelSearch: string;
  activeProfile: ProviderProfile;
  conversationProtocol: LLMProtocol | null;
  refreshingProfileId: string | null;
  onChangeSearch: (q: string) => void;
  onRefreshModels: (profileId: string) => Promise<void>;
  onSelectModel: (profileId: string, modelId: string) => void;
  onClose?: () => void;
}

export function ModelPickerPopover({
  modelGroups,
  totalAvailableModels,
  modelSearch,
  activeProfile,
  conversationProtocol,
  refreshingProfileId,
  onChangeSearch,
  onRefreshModels,
  onSelectModel,
  onClose,
}: ModelPickerPopoverProps) {
  const { isZh, t } = useI18n();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const hasQuery = modelSearch.trim().length > 0;

  const visibleGroups = useMemo(
    () => (hasQuery ? modelGroups.filter((g) => g.models.length > 0) : modelGroups),
    [hasQuery, modelGroups],
  );

  const flatEntries = useMemo(() => {
    const list: Array<{ profileId: string; modelId: string }> = [];
    for (const g of visibleGroups) {
      for (const item of g.models) {
        list.push({ profileId: g.profile.id, modelId: item.id });
      }
    }
    return list;
  }, [visibleGroups]);

  const [highlightIndex, setHighlightIndex] = useState(0);
  const keyboardNavRef = useRef(false);

  useEffect(() => {
    const id = window.requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(id);
  }, []);

  useEffect(() => {
    keyboardNavRef.current = false;
    if (!hasQuery) {
      const currentIdx = flatEntries.findIndex(
        (e) => e.profileId === activeProfile.id && e.modelId === activeProfile.model,
      );
      setHighlightIndex(currentIdx >= 0 ? currentIdx : 0);
    } else {
      setHighlightIndex(0);
    }
  }, [hasQuery, modelSearch, flatEntries, activeProfile.id, activeProfile.model]);

  useEffect(() => {
    if (!keyboardNavRef.current) return;
    keyboardNavRef.current = false;
    itemRefs.current[highlightIndex]?.scrollIntoView({ block: 'nearest' });
  }, [highlightIndex]);

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (modelSearch) {
        onChangeSearch('');
      } else {
        onClose?.();
      }
      return;
    }
    if (flatEntries.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      keyboardNavRef.current = true;
      setHighlightIndex((i) => (i + 1) % flatEntries.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      keyboardNavRef.current = true;
      setHighlightIndex((i) => (i - 1 + flatEntries.length) % flatEntries.length);
    } else if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
      e.preventDefault();
      const target = flatEntries[highlightIndex] ?? flatEntries[0];
      if (target) onSelectModel(target.profileId, target.modelId);
    }
  };

  itemRefs.current.length = flatEntries.length;
  let flatCursor = 0;

  return (
    <m.div
      key="model-popover"
      variants={POPOVER_VARIANTS}
      initial="initial"
      animate="animate"
      exit="exit"
      className="origin-bottom-left absolute bottom-full left-0 mb-2 w-[288px] max-w-full rounded-[12px] border overflow-hidden z-30"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-strong)',
        boxShadow: 'var(--shadow-popover)',
      }}
    >
      {totalAvailableModels > 0 && (
        <div
          className="flex items-center gap-2 px-2.5 py-2 border-b"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <Search className="w-4 h-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
          <input
            ref={inputRef}
            type="text"
            value={modelSearch}
            onChange={(e) => onChangeSearch(e.target.value)}
            onKeyDown={handleSearchKeyDown}
            placeholder={
              isZh
                ? `模糊搜索 ${totalAvailableModels} 个模型（支持缩写）...`
                : `Fuzzy search ${totalAvailableModels} models...`
            }
            aria-label={t('模糊搜索模型', 'Fuzzy search models')}
            className="w-full bg-transparent text-[12.5px] outline-none placeholder:text-[var(--text-muted)]"
          />
          {modelSearch && (
            <button
              type="button"
              onClick={() => {
                onChangeSearch('');
                inputRef.current?.focus();
              }}
              className="p-0.5 cursor-pointer"
              style={{ color: 'var(--text-muted)' }}
              aria-label={t('清空搜索', 'Clear search')}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      <div className="max-h-[min(260px,42vh)] overflow-y-auto p-1.5 space-y-1.5">
        {modelGroups.length === 0 ? (
          <div
            className="px-3 py-4 text-center text-[12px]"
            style={{ color: 'var(--text-muted)' }}
          >
            {t(
              '暂未配置模型，请前往右上角设置完成配置',
              'No models configured yet. Open Settings to add one.',
            )}
          </div>
        ) : visibleGroups.length === 0 ? (
          <div
            className="px-3 py-5 text-center space-y-1.5"
            style={{ color: 'var(--text-muted)' }}
          >
            <div className="text-[12px]">
              {isZh
                ? `未找到匹配「${modelSearch.trim()}」的模型`
                : `No models matching "${modelSearch.trim()}"`}
            </div>
            <button
              type="button"
              onClick={() => {
                onChangeSearch('');
                inputRef.current?.focus();
              }}
              className="text-[11.5px] underline underline-offset-2 hover:text-[var(--text-primary)] cursor-pointer"
            >
              {t('清空搜索', 'Clear search')}
            </button>
          </div>
        ) : (
          visibleGroups.map(({ profile, models }) => {
            const isRefreshing = refreshingProfileId === profile.id;
            const isCrossProtocol = Boolean(
              conversationProtocol && profile.protocol !== conversationProtocol,
            );
            const isConfigured =
              profile.apiKey.trim().length > 0 || isLocalEndpoint(profile.baseUrl);
            return (
              <div key={profile.id} className="space-y-0.5">
                <div
                  className="flex items-center justify-between gap-1.5 px-2 py-1 text-[11px]"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className="w-1.5 h-1.5 rounded-full shrink-0"
                      style={{
                        backgroundColor: isConfigured ? 'var(--success)' : 'var(--text-muted)',
                      }}
                    />
                    <span
                      className="font-medium truncate"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {profile.name}
                    </span>
                    <span className="font-mono-tabular text-[10px] shrink-0">
                      {PROTOCOL_META[profile.protocol].shortLabel}
                    </span>
                    {isCrossProtocol && (
                      <span
                        className="text-[9.5px] px-1 py-[0.5px] rounded shrink-0"
                        style={{
                          backgroundColor: 'var(--bg-subtle)',
                          color: 'var(--text-muted)',
                        }}
                      >
                        {t('需新对话', 'New chat')}
                      </span>
                    )}
                  </div>

                  {isConfigured && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onRefreshModels(profile.id);
                      }}
                      disabled={isRefreshing}
                      title={t('刷新该渠道模型列表', 'Refresh models for this provider')}
                      aria-label={t('刷新该渠道模型列表', 'Refresh models for this provider')}
                      className="fm-pressable p-1 rounded-[6px] hover:bg-[var(--bg-subtle)] cursor-pointer disabled:opacity-50"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <RefreshCw
                        strokeWidth={1.85}
                        className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`}
                      />
                    </button>
                  )}
                </div>

                {models.length === 0 ? (
                  <div
                    className="px-2.5 py-2 text-[11.5px]"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {t('无匹配模型', 'No matching models')}
                  </div>
                ) : (
                  models.map((item) => {
                    const entryIdx = flatCursor++;
                    const isCurrent =
                      profile.id === activeProfile.id && item.id === activeProfile.model;
                    const isHighlighted = entryIdx === highlightIndex;
                    return (
                      <button
                        key={`${profile.id}-${item.id}`}
                        ref={(el) => {
                          itemRefs.current[entryIdx] = el;
                        }}
                        type="button"
                        onMouseEnter={() => setHighlightIndex(entryIdx)}
                        onClick={() => onSelectModel(profile.id, item.id)}
                        className="w-full flex items-center justify-between gap-2.5 px-2.5 py-1.5 rounded-[8px] text-left cursor-pointer transition-colors"
                        style={{
                          backgroundColor: isHighlighted
                            ? 'var(--bg-subtle)'
                            : isCurrent
                              ? 'var(--accent-soft)'
                              : 'transparent',
                        }}
                      >
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          <ModelIcon
                            model={item.id}
                            protocol={profile.protocol}
                            profileName={profile.name}
                            className="w-[18px] h-[18px] shrink-0"
                          />
                          <div className="min-w-0 flex-1">
                            <div
                              className="text-[12.5px] font-mono-tabular truncate"
                              style={{
                                color: 'var(--text-primary)',
                                fontWeight: isCurrent ? 600 : 400,
                              }}
                            >
                              {item.id}
                            </div>
                            {item.label && (
                              <div
                                className="text-[10.5px] truncate"
                                style={{ color: 'var(--text-muted)' }}
                              >
                                {item.label}
                              </div>
                            )}
                          </div>
                        </div>
                        {isCurrent && (
                          <Check
                            strokeWidth={2.2}
                            className="w-4 h-4 shrink-0"
                            style={{ color: 'var(--text-primary)' }}
                          />
                        )}
                      </button>
                    );
                  })
                )}
              </div>
            );
          })
        )}
      </div>
    </m.div>
  );
}
