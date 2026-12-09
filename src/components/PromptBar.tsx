import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowUp,
  Brain,
  ChevronDown,
  Globe,
  SlidersHorizontal,
  Square,
  Check,
  LayoutGrid,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import type {
  ChatMessage,
  LLMProtocol,
  PageContext,
  PromptTemplate,
  ProviderProfile,
  SessionParamsOverride,
} from '../types';
import {
  PROTOCOL_META,
  formatTokenPreset,
  isLocalEndpoint,
  isProfileConfigured,
} from '../lib/defaults';
import {
  computeContextUsage,
  formatCompactTokens,
  formatWindowLabel,
} from '../lib/contextUsage';
import { POPOVER_VARIANTS } from '../lib/motion';
import { localizePromptDisplay, useI18n } from '../lib/i18n';
import { FineTunePopover } from './FineTunePopover';
import { PromptIcon } from './PromptIcon';
import { ModelIcon } from './ModelIcon';

export interface PendingProtocolSwitch {
  profileId: string;
  modelId: string;
  profileName: string;
  fromProtocol: LLMProtocol;
  toProtocol: LLMProtocol;
}

interface PromptBarProps {
  profiles: ProviderProfile[];
  activeProfile: ProviderProfile;
  allPrompts: PromptTemplate[];
  activePrompt: PromptTemplate;
  globalSystemPrompt: string;
  pageContext: PageContext | null;
  messages: ChatMessage[];
  conversationProtocol: LLMProtocol | null;
  pendingProtocolSwitch: PendingProtocolSwitch | null;
  paramsOverride: SessionParamsOverride;
  intelligentUIEnabled: boolean;
  thinkingEnabled: boolean;
  webSearchEnabled: boolean;
  webSearchRouteLabel: string;
  webSearchReady: boolean;
  isStreaming: boolean;
  disabled?: boolean;
  placeholder?: string;
  refreshingProfileId?: string | null;
  inputRef?: React.RefObject<HTMLTextAreaElement | null>;
  onSelectModel: (profileId: string, modelId: string) => void;
  onConfirmProtocolSwitch: () => void;
  onCancelProtocolSwitch: () => void;
  onRefreshModels: (profileId: string) => Promise<void>;
  onToggleIntelligentUI: () => void;
  onToggleThinking: () => void;
  onToggleWebSearch: () => void;
  onChangeParamsOverride: (next: SessionParamsOverride) => void;
  onSaveOverrideToProfile: () => void;
  onSubmitText: (text: string) => void;
  onTriggerPromptTemplate: (template: PromptTemplate) => void;
  onAbort: () => void;
}

export function PromptBar({
  profiles,
  activeProfile,
  allPrompts,
  activePrompt,
  globalSystemPrompt,
  pageContext,
  messages,
  conversationProtocol,
  pendingProtocolSwitch,
  paramsOverride,
  intelligentUIEnabled,
  thinkingEnabled,
  webSearchEnabled,
  webSearchRouteLabel,
  webSearchReady,
  isStreaming,
  disabled = false,
  placeholder,
  refreshingProfileId = null,
  inputRef,
  onSelectModel,
  onConfirmProtocolSwitch,
  onCancelProtocolSwitch,
  onRefreshModels,
  onToggleIntelligentUI,
  onToggleThinking,
  onToggleWebSearch,
  onChangeParamsOverride,
  onSaveOverrideToProfile,
  onSubmitText,
  onTriggerPromptTemplate,
  onAbort,
}: PromptBarProps) {
  const { locale, isZh, t } = useI18n();
  const effectivePlaceholder =
    placeholder ??
    t(
      '针对当前网页继续提问，或输入 / 选择提示词...',
      'Ask about this page, or type / to choose a prompt...',
    );
  const activePromptDisplay = localizePromptDisplay(activePrompt, locale);
  const [value, setValue] = useState('');
  const [openMenu, setOpenMenu] = useState<'none' | 'model' | 'finetune' | 'slash' | 'context'>('none');
  const [slashIndex, setSlashIndex] = useState(0);
  const [modelSearch, setModelSearch] = useState('');
  const autoFetchedRef = useRef<Set<string>>(new Set());
  const internalRef = useRef<HTMLTextAreaElement | null>(null);
  const textareaRef = inputRef ?? internalRef;
  const barRef = useRef<HTMLDivElement | null>(null);

  // Close popovers on outside click
  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (!barRef.current?.contains(e.target as Node)) {
        setOpenMenu('none');
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, []);

  // Auto-grow textarea height WITHOUT height transition (wxad Functional Motion rule)
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;

    const syncHeight = () => {
      // Never measure wrapped placeholder text when input is empty (prevents narrow-open 184px lock)
      if (!value) {
        el.style.height = '64px';
        return;
      }
      // Skip measurement while Chrome Side Panel is still at zero/tiny width during open animation
      if (el.clientWidth < 80) return;
      el.style.height = '0px';
      el.style.height = `${Math.min(Math.max(el.scrollHeight, 64), 184)}px`;
    };

    syncHeight();

    if (typeof ResizeObserver === 'undefined') return;
    let lastWidth = el.clientWidth;
    const ro = new ResizeObserver(() => {
      if (el.clientWidth !== lastWidth) {
        lastWidth = el.clientWidth;
        syncHeight();
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [value, textareaRef]);

  const slashQuery = useMemo(() => {
    if (!value.startsWith('/')) return null;
    if (value.includes('\n')) return null;
    return value.slice(1).trim().toLowerCase();
  }, [value]);

  const showSlashPopover = openMenu === 'slash' || slashQuery !== null;

  const filteredPrompts = useMemo(() => {
    const q = slashQuery ?? '';
    if (!q) return allPrompts;
    return allPrompts.filter((p) => {
      const display = localizePromptDisplay(p, locale);
      const hay = `${p.name} ${display.name} ${p.slashCommand || ''} ${p.description} ${display.description}`.toLowerCase();
      return hay.includes(q);
    });
  }, [allPrompts, slashQuery, locale]);

  useEffect(() => {
    setSlashIndex(0);
  }, [slashQuery, filteredPrompts.length]);

  const configuredProfiles = useMemo(
    () => profiles.filter((p) => isProfileConfigured(p)),
    [profiles],
  );

  const modelGroups = useMemo(() => {
    const q = modelSearch.trim().toLowerCase();
    return configuredProfiles.map((profile) => {
      const currentModel = profile.model.trim();
      const baseList =
        profile.availableModels && profile.availableModels.length > 0
          ? profile.availableModels
          : currentModel
            ? [{ id: currentModel }]
            : [];
      const hasCurrent = !currentModel || baseList.some((m) => m.id === currentModel);
      const fullList = hasCurrent ? baseList : [{ id: currentModel }, ...baseList];
      const filtered = q
        ? fullList.filter(
            (m) =>
              m.id.toLowerCase().includes(q) ||
              (m.label && m.label.toLowerCase().includes(q)) ||
              profile.name.toLowerCase().includes(q),
          )
        : fullList;
      return { profile, models: filtered, totalCount: fullList.length };
    });
  }, [configuredProfiles, modelSearch]);

  const totalAvailableModels = useMemo(
    () => modelGroups.reduce((sum, g) => sum + g.totalCount, 0),
    [modelGroups],
  );

  // Lazily fetch models the first time the user opens the model popover if active profile has none cached
  useEffect(() => {
    if (openMenu !== 'model') {
      setModelSearch('');
      return;
    }
    const hasAccess =
      activeProfile.apiKey.trim().length > 0 || isLocalEndpoint(activeProfile.baseUrl);
    if (
      hasAccess &&
      (!activeProfile.availableModels || activeProfile.availableModels.length === 0) &&
      !autoFetchedRef.current.has(activeProfile.id)
    ) {
      autoFetchedRef.current.add(activeProfile.id);
      onRefreshModels(activeProfile.id);
    }
  }, [openMenu, activeProfile, onRefreshModels]);

  const effectiveTemp = paramsOverride.temperature ?? activeProfile.temperature;
  const effectiveMaxTokens = paramsOverride.maxTokens ?? activeProfile.maxTokens;
  const hasParamOverride =
    paramsOverride.temperature !== undefined ||
    paramsOverride.maxTokens !== undefined ||
    paramsOverride.thinkingEnabled !== undefined;

  const contextUsage = useMemo(
    () =>
      computeContextUsage({
        model: activeProfile.model,
        protocol: activeProfile.protocol,
        customContextWindow: activeProfile.contextWindow,
        globalSystemPrompt,
        intelligentUIEnabled,
        pageContext,
        messages,
        draftText: value,
      }),
    [
      activeProfile.model,
      activeProfile.protocol,
      activeProfile.contextWindow,
      globalSystemPrompt,
      intelligentUIEnabled,
      pageContext,
      messages,
      value,
    ],
  );

  const ringRadius = 7.25;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const visualRatio =
    contextUsage.usedTokens > 0 ? Math.max(0.04, contextUsage.ratio) : 0;
  const ringDashOffset = ringCircumference * (1 - visualRatio);
  const ringStrokeColor =
    contextUsage.ratio >= 0.85
      ? 'var(--danger)'
      : contextUsage.ratio >= 0.65
        ? 'var(--warning)'
        : 'var(--cite-fg)';
  const percentLabel =
    contextUsage.percent > 0 && contextUsage.percent < 1
      ? `${contextUsage.percent.toFixed(1)}%`
      : `${Math.round(contextUsage.percent)}%`;

  const handleSelectSlashPrompt = (tpl: PromptTemplate) => {
    setValue('');
    setOpenMenu('none');
    onTriggerPromptTemplate(tpl);
  };

  const handleSend = () => {
    const trimmed = value.trim();
    if (!trimmed || disabled || isStreaming) return;

    // Exact match for /command
    if (trimmed.startsWith('/')) {
      const cmd = trimmed.slice(1).trim().toLowerCase();
      const matched = allPrompts.find(
        (p) => p.slashCommand?.toLowerCase() === cmd || p.name.toLowerCase() === cmd,
      );
      if (matched) {
        handleSelectSlashPrompt(matched);
        return;
      }
    }

    setValue('');
    setOpenMenu('none');
    onSubmitText(trimmed);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return;

    if (showSlashPopover && filteredPrompts.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSlashIndex((i) => (i + 1) % filteredPrompts.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSlashIndex((i) => (i - 1 + filteredPrompts.length) % filteredPrompts.length);
        return;
      }
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        handleSelectSlashPrompt(filteredPrompts[slashIndex]);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpenMenu('none');
        if (value === '/') setValue('');
        return;
      }
    }

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  return (
    <div
      ref={barRef}
      className="relative shrink-0 px-3 pb-3 pt-1.5 border-t"
      style={{
        backgroundColor: 'var(--bg-canvas)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      {/* Cross-protocol switch guard banner (staggered height/opacity Functional Motion) */}
      <AnimatePresence initial={false}>
        {pendingProtocolSwitch && (
          <motion.div
            key="protocol-switch-guard"
            initial={{ height: 0, opacity: 0 }}
            animate={{
              height: 'auto',
              opacity: 1,
              transition: {
                height: { duration: 0.2, ease: [0.16, 1, 0.3, 1] },
                opacity: { duration: 0.16, delay: 0.04 },
              },
            }}
            exit={{
              height: 0,
              opacity: 0,
              transition: {
                opacity: { duration: 0.11 },
                height: { duration: 0.18, delay: 0.04, ease: [0.16, 1, 0.3, 1] },
              },
            }}
            className="overflow-hidden"
          >
          <div
            className="mb-2 rounded-[11px] border px-3 py-2.5 space-y-2"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-strong)',
              boxShadow: 'var(--shadow-popover)',
            }}
          >
            <div className="text-[12px] leading-relaxed" style={{ color: 'var(--text-primary)' }}>
              {isZh ? (
                <>
                  当前对话使用{' '}
                  <span className="font-semibold font-mono-tabular">
                    {PROTOCOL_META[pendingProtocolSwitch.fromProtocol].shortLabel}
                  </span>
                  ，暂不支持中途切换为{' '}
                  <span className="font-semibold font-mono-tabular">
                    {PROTOCOL_META[pendingProtocolSwitch.toProtocol].shortLabel}
                  </span>
                  （<span className="font-mono-tabular">{pendingProtocolSwitch.modelId}</span>）。
                </>
              ) : (
                <>
                  This chat uses{' '}
                  <span className="font-semibold font-mono-tabular">
                    {PROTOCOL_META[pendingProtocolSwitch.fromProtocol].shortLabel}
                  </span>{' '}
                  and cannot switch mid-thread to{' '}
                  <span className="font-semibold font-mono-tabular">
                    {PROTOCOL_META[pendingProtocolSwitch.toProtocol].shortLabel}
                  </span>{' '}
                  (<span className="font-mono-tabular">{pendingProtocolSwitch.modelId}</span>).
                </>
              )}
            </div>
            <div className="flex items-center justify-end gap-1.5">
              <button
                type="button"
                onClick={onCancelProtocolSwitch}
                className="fm-pressable px-2.5 py-1 rounded-[7px] text-[12px] border hover:bg-[var(--bg-subtle)] cursor-pointer"
                style={{
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)',
                }}
              >
                {t('保持当前对话', 'Keep current chat')}
              </button>
              <button
                type="button"
                onClick={onConfirmProtocolSwitch}
                className="fm-pressable px-2.5 py-1 rounded-[7px] text-[12px] font-medium cursor-pointer hover:opacity-90"
                style={{
                  backgroundColor: 'var(--btn-primary-bg)',
                  color: 'var(--btn-primary-fg)',
                }}
              >
                {t('从头开始并切换', 'Start fresh & switch')}
              </button>
            </div>
          </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="relative">
      {/* Slash Command Search Popover (Beautiful UI Command Search + Spross auto max-height) */}
      <AnimatePresence>
        {showSlashPopover && (
          <motion.div
            key="slash-popover"
            variants={POPOVER_VARIANTS}
            initial="initial"
            animate="animate"
            exit="exit"
            className="origin-bottom-left absolute bottom-full left-0 right-0 mb-2 rounded-[12px] border overflow-hidden z-30"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-strong)',
              boxShadow: 'var(--shadow-popover)',
            }}
          >
            <div
              className="px-2.5 py-1.5 border-b flex items-center justify-between text-[11px]"
              style={{
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-muted)',
              }}
            >
              <span>{t('选择提示词模板', 'Prompt Templates')}</span>
              <span className="font-mono-tabular">
                {t('↑↓ 选择 · ⏎ 触发', '↑↓ Select · ⏎ Run')}
              </span>
            </div>

            <div className="max-h-[min(220px,38vh)] overflow-y-auto p-1">
              {filteredPrompts.length === 0 ? (
                <div
                  className="px-3 py-4 text-center text-[12px]"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {t('未找到匹配的提示词模板', 'No matching prompt templates')}
                </div>
              ) : (
                filteredPrompts.map((tpl, idx) => {
                  const selected = idx === slashIndex;
                  const tplDisplay = localizePromptDisplay(tpl, locale);
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      onMouseEnter={() => setSlashIndex(idx)}
                      onClick={() => handleSelectSlashPrompt(tpl)}
                      className="w-full flex items-start justify-between gap-2 px-2.5 py-1.5 rounded-[8px] text-left cursor-pointer transition-colors"
                      style={{
                        backgroundColor: selected ? 'var(--bg-subtle)' : 'transparent',
                      }}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <PromptIcon template={tpl} className="w-[17px] h-[17px] shrink-0" />
                          <span
                            className="text-[13px] font-medium truncate"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            {tplDisplay.name}
                          </span>
                          {!tpl.isBuiltin && (
                            <span
                              className="text-[10px] px-1.5 py-[0.5px] rounded font-medium"
                              style={{
                                backgroundColor: 'var(--accent-soft)',
                                color: 'var(--text-secondary)',
                              }}
                            >
                              {t('自定义', 'Custom')}
                            </span>
                          )}
                        </div>
                        {tplDisplay.description && (
                          <div
                            className="text-[11.5px] truncate mt-0.5 pl-[25px]"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            {tplDisplay.description}
                          </div>
                        )}
                      </div>
                      {tpl.slashCommand && (
                        <span
                          className="font-mono-tabular text-[11px] shrink-0 mt-0.5"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          /{tpl.slashCommand}
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Model Switcher Popover (Configured Channel Models) */}
      <AnimatePresence>
        {openMenu === 'model' && (
          <motion.div
            key="model-popover"
            variants={POPOVER_VARIANTS}
            initial="initial"
            animate="animate"
            exit="exit"
            className="origin-bottom-left absolute bottom-full left-0 mb-2 w-[280px] max-w-full rounded-[12px] border overflow-hidden z-30"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-strong)',
              boxShadow: 'var(--shadow-popover)',
            }}
          >
            {totalAvailableModels > 6 && (
              <div
                className="flex items-center gap-2 px-2.5 py-2 border-b"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <Search className="w-4 h-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
                <input
                  type="text"
                  value={modelSearch}
                  onChange={(e) => setModelSearch(e.target.value)}
                  placeholder={
                    isZh
                      ? `搜索 ${totalAvailableModels} 个模型...`
                      : `Search ${totalAvailableModels} models...`
                  }
                  className="w-full bg-transparent text-[12.5px] outline-none placeholder:text-[var(--text-muted)]"
                />
                {modelSearch && (
                  <button
                    type="button"
                    onClick={() => setModelSearch('')}
                    className="p-0.5 cursor-pointer"
                    style={{ color: 'var(--text-muted)' }}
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
              ) : (
                modelGroups.map(({ profile, models }) => {
                const isRefreshing = refreshingProfileId === profile.id;
                const isCrossProtocol = Boolean(
                  conversationProtocol && profile.protocol !== conversationProtocol,
                );
                const isConfigured =
                  profile.apiKey.trim().length > 0 ||
                  /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?/i.test(
                    profile.baseUrl.trim(),
                  );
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
                        <span className="font-medium truncate" style={{ color: 'var(--text-secondary)' }}>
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
                        const isCurrent =
                          profile.id === activeProfile.id && item.id === activeProfile.model;
                        return (
                          <button
                            key={`${profile.id}-${item.id}`}
                            type="button"
                            onClick={() => {
                              onSelectModel(profile.id, item.id);
                              setOpenMenu('none');
                            }}
                            className="w-full flex items-center justify-between gap-2.5 px-2.5 py-1.5 rounded-[8px] text-left hover:bg-[var(--bg-subtle)] cursor-pointer transition-colors"
                            style={{
                              backgroundColor: isCurrent ? 'var(--accent-soft)' : 'transparent',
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
          </motion.div>
        )}
      </AnimatePresence>

      {/* Fine-tune Popover */}
      <AnimatePresence>
        {openMenu === 'finetune' && (
          <FineTunePopover
            key="finetune-popover"
            profile={activeProfile}
            override={paramsOverride}
            onChangeOverride={onChangeParamsOverride}
            onSaveToProfile={() => {
              onSaveOverrideToProfile();
              setOpenMenu('none');
            }}
          />
        )}
      </AnimatePresence>

      {/* Composite Composer Box */}
      <div
        className="rounded-[13px] border transition-colors focus-within:border-[var(--border-strong)]"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <textarea
          ref={textareaRef}
          rows={2}
          value={value}
          disabled={disabled}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={effectivePlaceholder}
          className="block w-full min-h-[64px] max-h-[184px] overflow-y-auto resize-none bg-transparent px-3.5 pt-3 pb-2 text-[13.5px] leading-relaxed outline-none placeholder:text-[var(--text-muted)]"
          style={{ color: 'var(--text-primary)' }}
        />

        <div className="relative flex items-center justify-between gap-1.5 px-2.5 pb-2.5 pt-1">
          {/* Context Usage Popover anchored directly above the bottom toolbar */}
          <AnimatePresence>
            {openMenu === 'context' && (
              <motion.div
                key="context-popover"
                variants={POPOVER_VARIANTS}
                initial="initial"
                animate="animate"
                exit="exit"
                className="origin-bottom-right absolute bottom-full right-2.5 mb-1.5 w-[264px] max-w-[calc(100%-20px)] rounded-[12px] border p-3 z-30 space-y-2.5"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-strong)',
                  boxShadow: 'var(--shadow-popover)',
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span
                      className="text-[12.5px] font-semibold"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {t('上下文占用', 'Context Usage')}
                    </span>
                    <span
                      className="text-[10px] px-1.5 py-[0.5px] rounded font-medium"
                      style={{
                        backgroundColor: 'var(--bg-subtle)',
                        color: 'var(--text-muted)',
                      }}
                    >
                      {contextUsage.source === 'api'
                        ? t('接口统计', 'API usage')
                        : t('实时估算', 'Estimated')}
                    </span>
                  </div>
                  <span
                    className="font-mono-tabular text-[13px] font-semibold"
                    style={{ color: ringStrokeColor }}
                  >
                    {percentLabel}
                  </span>
                </div>

                <div
                  className="h-1.5 w-full rounded-full overflow-hidden"
                  style={{ backgroundColor: 'var(--bg-subtle)' }}
                >
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${Math.min(100, Math.max(contextUsage.usedTokens > 0 ? 2 : 0, contextUsage.percent))}%`,
                      backgroundColor: ringStrokeColor,
                    }}
                  />
                </div>

                <div className="space-y-1.5 text-[11.5px]">
                  <div className="flex items-center justify-between">
                    <span style={{ color: 'var(--text-secondary)' }}>
                      {t('已用 / 窗口上限', 'Used / Context Window')}
                    </span>
                    <span
                      className="font-mono-tabular font-semibold"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {formatCompactTokens(contextUsage.usedTokens)} /{' '}
                      {formatWindowLabel(contextUsage.contextWindow)} tok
                    </span>
                  </div>

                  {contextUsage.pageTokens > 0 && (
                    <div className="flex items-center justify-between">
                      <span style={{ color: 'var(--text-muted)' }}>
                        {t('网页正文（估算）', 'Page content (est.)')}
                      </span>
                      <span
                        className="font-mono-tabular"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        ~{formatCompactTokens(contextUsage.pageTokens)} tok
                      </span>
                    </div>
                  )}

                  {contextUsage.messageCount > 0 && (
                    <div className="flex items-center justify-between">
                      <span style={{ color: 'var(--text-muted)' }}>
                        {isZh
                          ? `对话历史（${contextUsage.messageCount} 条）`
                          : `Chat history (${contextUsage.messageCount})`}
                      </span>
                      <span
                        className="font-mono-tabular"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        ~{formatCompactTokens(contextUsage.historyTokens)} tok
                      </span>
                    </div>
                  )}

                  {contextUsage.draftTokens > 0 && (
                    <div className="flex items-center justify-between">
                      <span style={{ color: 'var(--text-muted)' }}>
                        {t('当前输入草稿', 'Current draft')}
                      </span>
                      <span
                        className="font-mono-tabular"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        +{formatCompactTokens(contextUsage.draftTokens)} tok
                      </span>
                    </div>
                  )}
                  <div className="flex items-center justify-between">
                    <span style={{ color: 'var(--text-muted)' }}>
                      {t('单次最大输出', 'Max output tokens')}
                    </span>
                    <span
                      className="font-mono-tabular"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {formatTokenPreset(effectiveMaxTokens)} tok
                    </span>
                  </div>
                </div>

                <div
                  className="pt-2 border-t text-[10.5px] leading-relaxed"
                  style={{
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-muted)',
                  }}
                >
                  {contextUsage.windowSource === 'custom' ? (
                    <>
                      {t('窗口上限已手动设为 ', 'Context window manually set to ')}
                      <span className="font-mono-tabular">
                        {formatWindowLabel(contextUsage.contextWindow)}
                      </span>
                    </>
                  ) : (
                    <>
                      {t('窗口上限按 ', 'Window auto-inferred from ')}
                      <span className="font-mono-tabular">
                        {activeProfile.model.trim() || PROTOCOL_META[activeProfile.protocol].shortLabel}
                      </span>
                      {t(' 自动推断为 ', ' as ')}
                      <span className="font-mono-tabular">
                        {formatWindowLabel(contextUsage.contextWindow)}
                      </span>
                      {t('（可在模型设置中自定义）', ' (customizable in model settings)')}
                    </>
                  )}
                  {contextUsage.ratio >= 0.75
                    ? t(
                        '；当前占用较高，建议清空对话以保持回答质量。',
                        '. Context usage is high — consider clearing chat for best quality.',
                      )
                    : t('。', '.')}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
          <div className="flex items-center gap-1 min-w-0">
            {/* Active prompt template trigger (shows active template icon) */}
            <button
              type="button"
              onClick={() => setOpenMenu((m) => (m === 'slash' ? 'none' : 'slash'))}
              title={
                isZh
                  ? `当前提示词：${activePromptDisplay.name}（点击切换或输入 / 调用）`
                  : `Active prompt: ${activePromptDisplay.name} (click or type /)`
              }
              className="fm-pressable inline-flex items-center justify-center w-7 h-7 rounded-[7px] border hover:bg-[var(--bg-subtle)] cursor-pointer shrink-0"
              style={{
                backgroundColor: openMenu === 'slash' ? 'var(--accent-soft)' : 'transparent',
                borderColor: openMenu === 'slash' ? 'var(--accent-border)' : 'transparent',
              }}
            >
              <PromptIcon template={activePrompt} className="w-[15.5px] h-[15.5px] shrink-0" />
            </button>

            {/* Model selector */}
            <button
              type="button"
              onClick={() => setOpenMenu((m) => (m === 'model' ? 'none' : 'model'))}
              className="fm-pressable inline-flex items-center gap-1.5 px-2 h-7 rounded-[7px] border text-[12px] hover:bg-[var(--bg-subtle)] min-w-0 max-w-[205px] cursor-pointer"
              style={{
                color: openMenu === 'model' ? 'var(--text-primary)' : 'var(--text-secondary)',
                backgroundColor: openMenu === 'model' ? 'var(--accent-soft)' : 'transparent',
                borderColor: openMenu === 'model' ? 'var(--accent-border)' : 'transparent',
              }}
              title={
                activeProfile.model.trim()
                  ? `${activeProfile.name} (${activeProfile.model})`
                  : isZh
                    ? `${activeProfile.name}（未配置模型）`
                    : `${activeProfile.name} (no model configured)`
              }
            >
              <ModelIcon
                model={activeProfile.model}
                protocol={activeProfile.protocol}
                profileName={activeProfile.name}
                className="w-4 h-4 shrink-0"
              />
              <span className="truncate font-medium">
                {activeProfile.model.trim() || t('未配置模型', 'No model')}
              </span>
              <ChevronDown strokeWidth={1.85} className="w-3.5 h-3.5 shrink-0 opacity-65" />
            </button>
          </div>

          <div className="flex items-center gap-0.5 shrink-0">
            {/* Context usage ring indicator */}
            <button
              type="button"
              onClick={() => setOpenMenu((m) => (m === 'context' ? 'none' : 'context'))}
              title={
                isZh
                  ? `上下文占用 ${percentLabel}（${formatCompactTokens(contextUsage.usedTokens)} / ${formatWindowLabel(contextUsage.contextWindow)} tok），点击查看明细`
                  : `Context usage ${percentLabel} (${formatCompactTokens(contextUsage.usedTokens)} / ${formatWindowLabel(contextUsage.contextWindow)} tok)`
              }
              className="fm-pressable inline-flex items-center justify-center w-7 h-7 rounded-[7px] border hover:bg-[var(--bg-subtle)] cursor-pointer"
              style={{
                backgroundColor: openMenu === 'context' ? 'var(--accent-soft)' : 'transparent',
                borderColor: openMenu === 'context' ? 'var(--accent-border)' : 'transparent',
              }}
              aria-label={isZh ? `上下文占用 ${percentLabel}` : `Context usage ${percentLabel}`}
            >
              <svg
                viewBox="0 0 20 20"
                className="w-[15px] h-[15px] -rotate-90"
                aria-hidden="true"
              >
                <circle
                  cx="10"
                  cy="10"
                  r={ringRadius}
                  fill="none"
                  stroke="var(--border-strong)"
                  strokeWidth="1.65"
                />
                {visualRatio > 0 && (
                  <circle
                    cx="10"
                    cy="10"
                    r={ringRadius}
                    fill="none"
                    stroke={ringStrokeColor}
                    strokeWidth="1.85"
                    strokeLinecap="round"
                    strokeDasharray={ringCircumference}
                    strokeDashoffset={ringDashOffset}
                    style={{
                      transition: 'stroke-dashoffset 280ms cubic-bezier(0.16, 1, 0.3, 1), stroke 200ms ease',
                    }}
                  />
                )}
              </svg>
            </button>

            {/* Web Search quick toggle (default ON, user decides) */}
            <button
              type="button"
              onClick={onToggleWebSearch}
              title={
                webSearchEnabled
                  ? webSearchReady
                    ? isZh
                      ? `联网搜索已开启（${webSearchRouteLabel}），点击关闭`
                      : `Web search ON (${webSearchRouteLabel}) — click to turn off`
                    : t(
                        '联网搜索已开启（暂未配置 Exa/Tavily Key 且当前模型不支持原生联网，请前往「设置 → 偏好」配置）',
                        'Web search ON (add a free Exa/Tavily key in Settings → Preferences or use a native-search model)',
                      )
                  : t('联网搜索已关闭，点击开启', 'Web search OFF — click to enable')
              }
              className="fm-pressable relative inline-flex items-center justify-center w-7 h-7 rounded-[7px] border hover:bg-[var(--bg-subtle)] cursor-pointer transition-colors"
              style={{
                color: webSearchEnabled ? 'var(--tool-web-fg)' : 'var(--text-muted)',
                backgroundColor: webSearchEnabled ? 'var(--tool-web-bg)' : 'transparent',
                borderColor: webSearchEnabled ? 'var(--tool-web-border)' : 'transparent',
              }}
            >
              <Globe strokeWidth={1.5} className="w-[15px] h-[15px]" />
              {webSearchEnabled && !webSearchReady && (
                <span
                  className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full"
                  style={{ backgroundColor: 'var(--warning)' }}
                />
              )}
            </button>

            {/* Thinking quick toggle (default OFF, user can opt in) */}
            <button
              type="button"
              onClick={onToggleThinking}
              title={
                thinkingEnabled
                  ? t('深度思考已开启，点击关闭', 'Deep thinking ON — click to turn off')
                  : t('深度思考已关闭（默认），点击手动开启', 'Deep thinking OFF (default) — click to enable')
              }
              className="fm-pressable inline-flex items-center justify-center w-7 h-7 rounded-[7px] border hover:bg-[var(--bg-subtle)] cursor-pointer transition-colors"
              style={{
                color: thinkingEnabled ? 'var(--tool-think-fg)' : 'var(--text-muted)',
                backgroundColor: thinkingEnabled ? 'var(--tool-think-bg)' : 'transparent',
                borderColor: thinkingEnabled ? 'var(--tool-think-border)' : 'transparent',
              }}
            >
              <Brain strokeWidth={1.5} className="w-[15px] h-[15px]" />
            </button>

            {/* Intelligent UI quick toggle */}
            <button
              type="button"
              onClick={onToggleIntelligentUI}
              title={
                intelligentUIEnabled
                  ? t(
                      '智能视图已开启（按需生成卡片/图表/对比表），点击切回纯文本',
                      'Intelligent UI ON (cards, tables & charts) — click for plain text',
                    )
                  : t(
                      '智能视图已关闭（纯文本模式），点击开启',
                      'Intelligent UI OFF (plain Markdown) — click to enable',
                    )
              }
              className="fm-pressable inline-flex items-center justify-center w-7 h-7 rounded-[7px] border hover:bg-[var(--bg-subtle)] cursor-pointer transition-colors"
              style={{
                color: intelligentUIEnabled ? 'var(--tool-iui-fg)' : 'var(--text-muted)',
                backgroundColor: intelligentUIEnabled ? 'var(--tool-iui-bg)' : 'transparent',
                borderColor: intelligentUIEnabled ? 'var(--tool-iui-border)' : 'transparent',
              }}
            >
              <LayoutGrid strokeWidth={1.5} className="w-[15px] h-[15px]" />
            </button>

            {/* Fine-tune button */}
            <button
              type="button"
              onClick={() => setOpenMenu((m) => (m === 'finetune' ? 'none' : 'finetune'))}
              title={t('微调当前会话温度等参数', 'Fine-tune session parameters')}
              className="fm-pressable relative inline-flex items-center gap-1 px-2 h-7 rounded-[7px] border text-[12px] font-mono-tabular hover:bg-[var(--bg-subtle)] cursor-pointer transition-colors"
              style={{
                color:
                  openMenu === 'finetune' || hasParamOverride
                    ? 'var(--tool-tune-fg)'
                    : 'var(--text-secondary)',
                backgroundColor:
                  openMenu === 'finetune' || hasParamOverride
                    ? 'var(--tool-tune-bg)'
                    : 'transparent',
                borderColor:
                  openMenu === 'finetune' || hasParamOverride
                    ? 'var(--tool-tune-border)'
                    : 'transparent',
              }}
            >
              <SlidersHorizontal strokeWidth={1.5} className="w-[14px] h-[14px]" />
              <span>{effectiveTemp.toFixed(1)}</span>
              {hasParamOverride && (
                <span
                  className="w-1.5 h-1.5 rounded-full"
                  style={{ backgroundColor: 'var(--tool-tune-fg)' }}
                />
              )}
            </button>

            {/* Send / Abort button */}
            {isStreaming ? (
              <button
                type="button"
                onClick={onAbort}
                title={t('停止生成', 'Stop generating')}
                className="fm-pressable ml-1 inline-flex items-center justify-center w-[30px] h-[30px] rounded-[8px] cursor-pointer hover:opacity-90"
                style={{
                  backgroundColor: 'var(--btn-primary-bg)',
                  color: 'var(--btn-primary-fg)',
                }}
              >
                <Square className="w-3 h-3 fill-current" />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSend}
                disabled={!value.trim() || disabled}
                title={t('发送 (Enter)', 'Send (Enter)')}
                className="fm-pressable ml-1 inline-flex items-center justify-center w-[30px] h-[30px] rounded-[8px] cursor-pointer disabled:cursor-not-allowed hover:opacity-90 disabled:hover:opacity-100"
                style={
                  !value.trim() || disabled
                    ? {
                        backgroundColor: 'var(--bg-subtle)',
                        color: 'var(--text-muted)',
                      }
                    : {
                        backgroundColor: 'var(--btn-primary-bg)',
                        color: 'var(--btn-primary-fg)',
                      }
                }
              >
                <ArrowUp strokeWidth={2.2} className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </div>
      </div>
    </div>
  );
}
