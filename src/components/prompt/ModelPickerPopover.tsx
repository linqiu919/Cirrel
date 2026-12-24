import { useEffect, useMemo, useRef, useState } from 'react';
import { m } from 'motion/react';
import {
  Brain,
  Check,
  ChevronRight,
  LayoutGrid,
  RefreshCw,
  Search,
  Settings,
  SlidersHorizontal,
  X,
  type LucideIcon,
} from 'lucide-react';
import type { FetchedModelItem, LLMProtocol, ProviderProfile } from '../../types';
import { isLocalEndpoint } from '../../lib/defaults';
import { POPOVER_VARIANTS } from '../../lib/motion';
import { useI18n } from '../../lib/i18n';
import { ModelIcon } from '../ModelIcon';
import { Switch } from '../settings/primitives';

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
  thinkingEnabled: boolean;
  onToggleThinking: () => void;
  intelligentUIEnabled: boolean;
  onToggleIntelligentUI: () => void;
  temperature: number;
  /** This chat uses settings of its own */
  hasParamOverride: boolean;
  onOpenParams: () => void;
  onManageModels?: () => void;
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
  thinkingEnabled,
  onToggleThinking,
  intelligentUIEnabled,
  onToggleIntelligentUI,
  temperature,
  hasParamOverride,
  onOpenParams,
  onManageModels,
  onClose,
}: ModelPickerPopoverProps) {
  const { t } = useI18n();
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
      className="ui-pop origin-bottom-right absolute bottom-full right-0 mb-2 w-[320px] max-w-full p-1.5 z-30"
    >
      {totalAvailableModels > 0 && (
        <div className="ui-find mb-1">
          <Search strokeWidth={1.6} className="w-4 h-4 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={modelSearch}
            onChange={(e) => onChangeSearch(e.target.value)}
            onKeyDown={handleSearchKeyDown}
            placeholder={t(
              `搜索 ${totalAvailableModels} 个模型`,
              `Search ${totalAvailableModels} models`,
            )}
            aria-label={t('搜索模型', 'Search models')}
          />
          {modelSearch && (
            <button
              type="button"
              onClick={() => {
                onChangeSearch('');
                inputRef.current?.focus();
              }}
              className="cursor-pointer"
              aria-label={t('清空搜索', 'Clear search')}
            >
              <X strokeWidth={1.6} className="w-4 h-4" />
            </button>
          )}
        </div>
      )}

      {/* 300px: the rows below, the search box and the bottom bar, so the menu fits a short window */}
      <div className="max-h-[clamp(72px,calc(100vh-300px),300px)] overflow-y-auto">
        {modelGroups.length === 0 ? (
          <div className="ui-sub px-2.5 py-3">{t('还没有配置模型', 'No models yet')}</div>
        ) : visibleGroups.length === 0 ? (
          <div className="ui-sub px-2.5 py-3">
            {t(`没有匹配「${modelSearch.trim()}」的模型`, `No models match "${modelSearch.trim()}"`)}
          </div>
        ) : (
          visibleGroups.map(({ profile, models }) => {
            const isRefreshing = refreshingProfileId === profile.id;
            const isCrossProtocol = Boolean(
              conversationProtocol && profile.protocol !== conversationProtocol,
            );
            const canRefresh =
              profile.apiKey.trim().length > 0 || isLocalEndpoint(profile.baseUrl);
            return (
              <div key={profile.id}>
                <div className="ui-sub flex items-center gap-2 pl-2.5 pr-1 min-h-[30px]">
                  <span className="truncate">{profile.name}</span>
                  {isCrossProtocol && (
                    <span className="shrink-0">· {t('需新对话', 'needs a new chat')}</span>
                  )}
                  <span className="flex-1" />
                  {canRefresh && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onRefreshModels(profile.id);
                      }}
                      disabled={isRefreshing}
                      title={t('刷新模型列表', 'Refresh models')}
                      aria-label={t('刷新模型列表', 'Refresh models')}
                      className="ui-ib ui-ib-xs"
                    >
                      <RefreshCw
                        strokeWidth={1.6}
                        className={`w-[14px] h-[14px] ${isRefreshing ? 'animate-spin' : ''}`}
                      />
                    </button>
                  )}
                </div>

                {models.length === 0 ? (
                  <div className="ui-sub px-2.5 pb-2">{t('没有模型', 'No models')}</div>
                ) : (
                  models.map((item) => {
                    const entryIdx = flatCursor++;
                    const isCurrent =
                      profile.id === activeProfile.id && item.id === activeProfile.model;
                    return (
                      <button
                        key={`${profile.id}-${item.id}`}
                        ref={(el) => {
                          itemRefs.current[entryIdx] = el;
                        }}
                        type="button"
                        data-active={entryIdx === highlightIndex}
                        onMouseEnter={() => setHighlightIndex(entryIdx)}
                        onClick={() => onSelectModel(profile.id, item.id)}
                        className="ui-mi"
                      >
                        <ModelIcon
                          model={item.id}
                          protocol={profile.protocol}
                          profileName={profile.name}
                          className="w-[18px] h-[18px] shrink-0"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate">{item.id}</span>
                          {item.label && item.label !== item.id && (
                            <span className="ui-sub block truncate">{item.label}</span>
                          )}
                        </span>
                        {isCurrent && (
                          <Check
                            strokeWidth={2.2}
                            className="w-[17px] h-[17px] !text-[var(--ac)]"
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

      <div className="ui-sep" />
      <ToggleRow
        icon={Brain}
        label={t('深度思考', 'Deep thinking')}
        checked={thinkingEnabled}
        onToggle={onToggleThinking}
      />
      <ToggleRow
        icon={LayoutGrid}
        label={t('智能视图', 'Smart views')}
        checked={intelligentUIEnabled}
        onToggle={onToggleIntelligentUI}
      />
      <button type="button" onClick={onOpenParams} className="ui-mi">
        <SlidersHorizontal strokeWidth={1.6} className="w-[18px] h-[18px]" />
        <span className="flex-1">{t('回答参数', 'Answer settings')}</span>
        <span
          className="ui-sub shrink-0"
          style={hasParamOverride ? { color: 'var(--ac)' } : undefined}
        >
          {hasParamOverride
            ? t('已调整', 'Changed')
            : `${t('温度', 'Temperature')} ${temperature.toFixed(1)}`}
        </span>
        <ChevronRight strokeWidth={1.6} className="w-4 h-4 -mr-1" />
      </button>
      {onManageModels && (
        <button type="button" onClick={onManageModels} className="ui-mi">
          <Settings strokeWidth={1.6} className="w-[18px] h-[18px]" />
          <span>{t('管理模型', 'Manage models')}</span>
        </button>
      )}
    </m.div>
  );
}

function ToggleRow({
  icon: Icon,
  label,
  checked,
  onToggle,
}: {
  icon: LucideIcon;
  label: string;
  checked: boolean;
  onToggle: () => void;
}) {
  return (
    <label className="ui-mi">
      <Icon strokeWidth={1.6} className="w-[18px] h-[18px]" />
      <span className="flex-1">{label}</span>
      <Switch checked={checked} onChange={onToggle} label={label} />
    </label>
  );
}
