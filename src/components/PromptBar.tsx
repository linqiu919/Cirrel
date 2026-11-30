import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowUp,
  Brain,
  ChevronDown,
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
  isStreaming,
  disabled = false,
  placeholder = '针对当前网页继续提问，或输入 / 选择提示词...',
  refreshingProfileId = null,
  inputRef,
  onSelectModel,
  onConfirmProtocolSwitch,
  onCancelProtocolSwitch,
  onRefreshModels,
  onToggleIntelligentUI,
  onToggleThinking,
  onChangeParamsOverride,
  onSaveOverrideToProfile,
  onSubmitText,
  onTriggerPromptTemplate,
  onAbort,
}: PromptBarProps) {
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
      const hay = `${p.name} ${p.slashCommand || ''} ${p.description}`.toLowerCase();
      return hay.includes(q);
    });
  }, [allPrompts, slashQuery]);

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
        : 'var(--text-primary)';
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
      {/* Slash Command Search Popover (Beautiful UI Command Search + Spross auto max-height) */}
      <AnimatePresence>
        {showSlashPopover && (
          <motion.div
            key="slash-popover"
            variants={POPOVER_VARIANTS}
            initial="initial"
            animate="animate"
            exit="exit"
            className="absolute bottom-full left-3 right-3 mb-2 rounded-[12px] border overflow-hidden z-30"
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
              <span>选择提示词模板</span>
              <span className="font-mono-tabular">↑↓ 选择 · ⏎ 触发</span>
            </div>

            <div className="max-h-[220px] overflow-y-auto p-1">
              {filteredPrompts.length === 0 ? (
                <div
                  className="px-3 py-4 text-center text-[12px]"
                  style={{ color: 'var(--text-muted)' }}
                >
                  未找到匹配的提示词模板
                </div>
              ) : (
                filteredPrompts.map((tpl, idx) => {
                  const selected = idx === slashIndex;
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
                            {tpl.name}
                          </span>
                          {!tpl.isBuiltin && (
                            <span
                              className="text-[10px] px-1.5 py-[0.5px] rounded font-medium"
                              style={{
                                backgroundColor: 'var(--accent-soft)',
                                color: 'var(--text-secondary)',
                              }}
                            >
                              自定义
                            </span>
                          )}
                        </div>
                        {tpl.description && (
                          <div
                            className="text-[11.5px] truncate mt-0.5 pl-[25px]"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            {tpl.description}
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
            className="absolute bottom-full left-3 mb-2 w-[280px] rounded-[12px] border overflow-hidden z-30"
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
                  placeholder={`搜索 ${totalAvailableModels} 个模型...`}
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

            <div className="max-h-[260px] overflow-y-auto p-1.5 space-y-1.5">
              {modelGroups.length === 0 ? (
                <div
                  className="px-3 py-4 text-center text-[12px]"
                  style={{ color: 'var(--text-muted)' }}
                >
                  暂未配置模型，请前往右上角设置完成配置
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
                            需新对话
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
                          title="刷新该渠道模型列表"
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
                        无匹配模型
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

      {/* Context Usage Popover */}
      <AnimatePresence>
        {openMenu === 'context' && (
          <motion.div
            key="context-popover"
            variants={POPOVER_VARIANTS}
            initial="initial"
            animate="animate"
            exit="exit"
            className="absolute bottom-full right-3 mb-2 w-[264px] rounded-[12px] border p-3 z-30 space-y-2.5"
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
                  上下文占用
                </span>
                <span
                  className="text-[10px] px-1.5 py-[0.5px] rounded font-medium"
                  style={{
                    backgroundColor: 'var(--bg-subtle)',
                    color: 'var(--text-muted)',
                  }}
                >
                  {contextUsage.source === 'api' ? '接口统计' : '实时估算'}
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
                <span style={{ color: 'var(--text-secondary)' }}>已用 / 窗口上限</span>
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
                  <span style={{ color: 'var(--text-muted)' }}>网页正文（估算）</span>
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
                    对话历史（{contextUsage.messageCount} 条）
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
                  <span style={{ color: 'var(--text-muted)' }}>当前输入草稿</span>
                  <span
                    className="font-mono-tabular"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    +{formatCompactTokens(contextUsage.draftTokens)} tok
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between">
                <span style={{ color: 'var(--text-muted)' }}>单次最大输出</span>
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
                  窗口上限已手动设为{' '}
                  <span className="font-mono-tabular">
                    {formatWindowLabel(contextUsage.contextWindow)}
                  </span>
                </>
              ) : (
                <>
                  窗口上限按{' '}
                  <span className="font-mono-tabular">
                    {activeProfile.model.trim() || PROTOCOL_META[activeProfile.protocol].shortLabel}
                  </span>{' '}
                  自动推断为{' '}
                  <span className="font-mono-tabular">
                    {formatWindowLabel(contextUsage.contextWindow)}
                  </span>
                  （可在模型设置中自定义）
                </>
              )}
              {contextUsage.ratio >= 0.75
                ? '；当前占用较高，建议清空对话以保持回答质量。'
                : '。'}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Cross-protocol switch guard banner */}
      <AnimatePresence>
        {pendingProtocolSwitch && (
          <motion.div
            key="protocol-switch-guard"
            variants={POPOVER_VARIANTS}
            initial="initial"
            animate="animate"
            exit="exit"
            className="mb-2 rounded-[11px] border px-3 py-2.5 space-y-2"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-strong)',
              boxShadow: 'var(--shadow-popover)',
            }}
          >
            <div className="text-[12px] leading-relaxed" style={{ color: 'var(--text-primary)' }}>
              当前对话使用{' '}
              <span className="font-semibold font-mono-tabular">
                {PROTOCOL_META[pendingProtocolSwitch.fromProtocol].shortLabel}
              </span>
              ，暂不支持中途切换为{' '}
              <span className="font-semibold font-mono-tabular">
                {PROTOCOL_META[pendingProtocolSwitch.toProtocol].shortLabel}
              </span>
              （<span className="font-mono-tabular">{pendingProtocolSwitch.modelId}</span>）。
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
                保持当前对话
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
                从头开始并切换
              </button>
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
          placeholder={placeholder}
          className="block w-full min-h-[64px] max-h-[184px] overflow-y-auto resize-none bg-transparent px-3.5 pt-3 pb-2 text-[13.5px] leading-relaxed outline-none placeholder:text-[var(--text-muted)]"
          style={{ color: 'var(--text-primary)' }}
        />

        <div className="flex items-center justify-between gap-1.5 px-2.5 pb-2.5 pt-1">
          <div className="flex items-center gap-1 min-w-0">
            {/* Active prompt template trigger (shows active template icon) */}
            <button
              type="button"
              onClick={() => setOpenMenu((m) => (m === 'slash' ? 'none' : 'slash'))}
              title={`当前提示词：${activePrompt.name}（点击切换或输入 / 调用）`}
              className="fm-pressable inline-flex items-center justify-center w-8 h-8 rounded-[8px] border hover:bg-[var(--bg-subtle)] cursor-pointer"
              style={{
                backgroundColor: openMenu === 'slash' ? 'var(--accent-soft)' : 'transparent',
                borderColor: openMenu === 'slash' ? 'var(--accent-border)' : 'transparent',
              }}
            >
              <PromptIcon template={activePrompt} className="w-[18px] h-[18px] shrink-0" />
            </button>

            {/* Model selector */}
            <button
              type="button"
              onClick={() => setOpenMenu((m) => (m === 'model' ? 'none' : 'model'))}
              className="fm-pressable inline-flex items-center gap-2 px-2.5 h-8 rounded-[8px] border text-[12.5px] hover:bg-[var(--bg-subtle)] min-w-0 max-w-[205px] cursor-pointer"
              style={{
                color: openMenu === 'model' ? 'var(--text-primary)' : 'var(--text-secondary)',
                backgroundColor: openMenu === 'model' ? 'var(--accent-soft)' : 'transparent',
                borderColor: openMenu === 'model' ? 'var(--accent-border)' : 'transparent',
              }}
              title={
                activeProfile.model.trim()
                  ? `${activeProfile.name} (${activeProfile.model})`
                  : `${activeProfile.name}（未配置模型）`
              }
            >
              <ModelIcon
                model={activeProfile.model}
                protocol={activeProfile.protocol}
                profileName={activeProfile.name}
                className="w-[18px] h-[18px] shrink-0"
              />
              <span className="truncate font-medium">
                {activeProfile.model.trim() || '未配置模型'}
              </span>
              <ChevronDown strokeWidth={1.85} className="w-4 h-4 shrink-0 opacity-65" />
            </button>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {/* Context usage ring indicator */}
            <button
              type="button"
              onClick={() => setOpenMenu((m) => (m === 'context' ? 'none' : 'context'))}
              title={`上下文占用 ${percentLabel}（${formatCompactTokens(contextUsage.usedTokens)} / ${formatWindowLabel(contextUsage.contextWindow)} tok），点击查看明细`}
              className="fm-pressable inline-flex items-center justify-center w-8 h-8 rounded-[8px] border hover:bg-[var(--bg-subtle)] cursor-pointer"
              style={{
                backgroundColor: openMenu === 'context' ? 'var(--accent-soft)' : 'transparent',
                borderColor: openMenu === 'context' ? 'var(--accent-border)' : 'transparent',
              }}
              aria-label={`上下文占用 ${percentLabel}`}
            >
              <svg
                viewBox="0 0 20 20"
                className="w-[18px] h-[18px] -rotate-90"
                aria-hidden="true"
              >
                <circle
                  cx="10"
                  cy="10"
                  r={ringRadius}
                  fill="none"
                  stroke="var(--border-strong)"
                  strokeWidth="2.1"
                />
                {visualRatio > 0 && (
                  <circle
                    cx="10"
                    cy="10"
                    r={ringRadius}
                    fill="none"
                    stroke={ringStrokeColor}
                    strokeWidth="2.2"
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

            {/* Thinking quick toggle (default OFF, user can opt in) */}
            <button
              type="button"
              onClick={onToggleThinking}
              title={
                thinkingEnabled
                  ? '深度思考已开启，点击关闭'
                  : '深度思考已关闭（默认），点击手动开启'
              }
              className="fm-pressable inline-flex items-center justify-center w-8 h-8 rounded-[8px] border hover:bg-[var(--bg-subtle)] cursor-pointer"
              style={{
                color: thinkingEnabled ? 'var(--text-primary)' : 'var(--text-muted)',
                backgroundColor: thinkingEnabled ? 'var(--accent-soft)' : 'transparent',
                borderColor: thinkingEnabled ? 'var(--accent-border)' : 'transparent',
              }}
            >
              <Brain strokeWidth={1.85} className="w-[18px] h-[18px]" />
            </button>

            {/* Intelligent UI quick toggle */}
            <button
              type="button"
              onClick={onToggleIntelligentUI}
              title={
                intelligentUIEnabled
                  ? '智能视图已开启（按需生成卡片/图表/对比表），点击切回纯文本'
                  : '智能视图已关闭（纯文本模式），点击开启'
              }
              className="fm-pressable inline-flex items-center justify-center w-8 h-8 rounded-[8px] border hover:bg-[var(--bg-subtle)] cursor-pointer"
              style={{
                color: intelligentUIEnabled ? 'var(--text-primary)' : 'var(--text-muted)',
                backgroundColor: intelligentUIEnabled ? 'var(--accent-soft)' : 'transparent',
                borderColor: intelligentUIEnabled ? 'var(--accent-border)' : 'transparent',
              }}
            >
              <LayoutGrid strokeWidth={1.85} className="w-[18px] h-[18px]" />
            </button>

            {/* Fine-tune button */}
            <button
              type="button"
              onClick={() => setOpenMenu((m) => (m === 'finetune' ? 'none' : 'finetune'))}
              title="微调当前会话温度等参数"
              className="fm-pressable relative inline-flex items-center gap-1.5 px-2.5 h-8 rounded-[8px] border text-[12.5px] font-mono-tabular hover:bg-[var(--bg-subtle)] cursor-pointer"
              style={{
                color:
                  openMenu === 'finetune' || hasParamOverride
                    ? 'var(--text-primary)'
                    : 'var(--text-secondary)',
                backgroundColor: openMenu === 'finetune' ? 'var(--accent-soft)' : 'transparent',
                borderColor: openMenu === 'finetune' ? 'var(--accent-border)' : 'transparent',
              }}
            >
              <SlidersHorizontal strokeWidth={1.85} className="w-4 h-4" />
              <span>{effectiveTemp.toFixed(1)}</span>
              {hasParamOverride && (
                <span
                  className="w-1.5 h-1.5 rounded-full"
                  style={{ backgroundColor: 'var(--text-primary)' }}
                />
              )}
            </button>

            {/* Send / Abort button */}
            {isStreaming ? (
              <button
                type="button"
                onClick={onAbort}
                title="停止生成"
                className="fm-pressable inline-flex items-center justify-center w-8 h-8 rounded-[9px] cursor-pointer hover:opacity-90"
                style={{
                  backgroundColor: 'var(--btn-primary-bg)',
                  color: 'var(--btn-primary-fg)',
                }}
              >
                <Square className="w-3.5 h-3.5 fill-current" />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSend}
                disabled={!value.trim() || disabled}
                title="发送 (Enter)"
                className="fm-pressable inline-flex items-center justify-center w-8 h-8 rounded-[9px] cursor-pointer disabled:cursor-not-allowed hover:opacity-90 disabled:hover:opacity-100"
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
                <ArrowUp strokeWidth={2.2} className="w-[18px] h-[18px]" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
