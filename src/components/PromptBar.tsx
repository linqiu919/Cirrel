import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, m } from 'motion/react';
import {
  ArrowUp,
  AtSign,
  ChevronDown,
  Globe,
  Loader2,
  Square,
  SquareSlash,
  X,
} from 'lucide-react';
import type {
  BrowserTabSummary,
  ChatMessage,
  LLMProtocol,
  PageContext,
  PromptTemplate,
  ProviderProfile,
  SessionParamsOverride,
} from '../types';
import { PROTOCOL_META, isLocalEndpoint, isProfileConfigured } from '../lib/defaults';
import { isMagpieProfile } from '../lib/magpie';
import { computeContextUsage, type ContextUsageStats } from '../lib/contextUsage';
import { scoreFuzzyModelMatch } from '../lib/fuzzyMatch';
import { localizePromptDisplay, useI18n } from '../lib/i18n';
import { ModelIcon } from './ModelIcon';
import { FineTunePopover } from './FineTunePopover';
import { Favicon } from './Favicon';
import { SlashPromptPopover } from './prompt/SlashPromptPopover';
import { ModelPickerPopover } from './prompt/ModelPickerPopover';
import { TabMentionPopover } from './prompt/TabMentionPopover';
import { MAX_MULTI_TAB_PAGES } from '../lib/multiTab';
import { normalizeComparableUrl } from '../lib/storage';
import { EASE_FUNCTIONAL } from '../lib/motion';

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
  globalSystemPrompt: string;
  pageContext: PageContext | null;
  extraPages?: PageContext[];
  availableTabs?: BrowserTabSummary[];
  loadingTabs?: boolean;
  attachingTabIds?: Set<number>;
  multiTabEnabled?: boolean;
  onRequestTabs?: () => void;
  onToggleAttachTab?: (tab: BrowserTabSummary) => void;
  onRemoveExtraPage?: (tabId: number, url: string) => void;
  onPreviewSource?: (sourceIdx: number) => void;
  onOpenSourceUrl?: (url: string) => void;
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
  /** Written here, read by the top bar's menu */
  usageRef: React.RefObject<ContextUsageStats | null>;
  onShowUsage: () => void;
  onSelectModel: (profileId: string, modelId: string) => void;
  onConfirmProtocolSwitch: () => void;
  onCancelProtocolSwitch: () => void;
  onRefreshModels: (profileId: string, silent?: boolean) => Promise<void>;
  onToggleIntelligentUI: () => void;
  onToggleThinking: () => void;
  onToggleWebSearch: () => void;
  onChangeParamsOverride: (next: SessionParamsOverride) => void;
  onSaveOverrideToProfile: () => void;
  /** Text selected on the page that the next question is about */
  quote: string;
  onClearQuote: () => void;
  /** Set when the selection is too long to quote: it can only be summarized or asked about as a part */
  longQuoteChars?: number;
  onSummarizeQuote?: () => void;
  /** Returns false when nothing was sent, so the text stays in the box */
  onSubmitText: (text: string) => boolean;
  onTriggerPromptTemplate: (template: PromptTemplate) => void;
  onManagePrompts?: () => void;
  onManageModels?: () => void;
  onAbort: () => void;
}

export function PromptBar({
  profiles,
  activeProfile,
  allPrompts,
  globalSystemPrompt,
  pageContext,
  extraPages = [],
  availableTabs = [],
  loadingTabs = false,
  attachingTabIds,
  multiTabEnabled = true,
  onRequestTabs,
  onToggleAttachTab,
  onRemoveExtraPage,
  onPreviewSource,
  onOpenSourceUrl,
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
  usageRef,
  onShowUsage,
  onSelectModel,
  onConfirmProtocolSwitch,
  onCancelProtocolSwitch,
  onRefreshModels,
  onToggleIntelligentUI,
  onToggleThinking,
  onToggleWebSearch,
  onChangeParamsOverride,
  onSaveOverrideToProfile,
  quote,
  onClearQuote,
  longQuoteChars,
  onSummarizeQuote,
  onSubmitText,
  onTriggerPromptTemplate,
  onManagePrompts,
  onManageModels,
  onAbort,
}: PromptBarProps) {
  const { locale, t } = useI18n();
  const effectivePlaceholder =
    placeholder ?? t('继续提问', 'Ask a follow-up');
  const [value, setValue] = useState('');
  const [cursorPos, setCursorPos] = useState(0);
  const [openMenu, setOpenMenu] = useState<'none' | 'prompts' | 'model' | 'finetune' | 'tabs'>('none');
  const [slashIndex, setSlashIndex] = useState(0);
  const [mentionIndex, setMentionIndex] = useState(0);
  const [tabMenuSearch, setTabMenuSearch] = useState('');
  const [dismissedMentionAt, setDismissedMentionAt] = useState<number | null>(null);
  const [modelSearch, setModelSearch] = useState('');
  const onRequestTabsRef = useRef(onRequestTabs);
  onRequestTabsRef.current = onRequestTabs;
  const autoFetchedRef = useRef<Set<string>>(new Set());
  const lastMagpieSyncAtRef = useRef<number>(0);
  const internalRef = useRef<HTMLTextAreaElement | null>(null);
  const textareaRef = inputRef ?? internalRef;
  const barRef = useRef<HTMLDivElement | null>(null);
  const chipsScrollRef = useRef<HTMLDivElement | null>(null);
  const prevChipCountRef = useRef(0);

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

  // Detect `@query` at start of input or after whitespace for quick multi-tab attaching
  const mentionState = useMemo(() => {
    if (!multiTabEnabled || !onToggleAttachTab) return null;
    if (slashQuery !== null) return null;
    const pos = Math.min(cursorPos, value.length);
    const beforeCursor = value.slice(0, pos);
    const match = beforeCursor.match(/(?:^|\s)@([^\s@]*)$/);
    if (!match) return null;
    const query = match[1];
    const start = pos - query.length - 1; // index of '@'
    if (dismissedMentionAt !== null && dismissedMentionAt === start) return null;
    return { start, end: pos, query: query.toLowerCase() };
  }, [multiTabEnabled, onToggleAttachTab, slashQuery, value, cursorPos, dismissedMentionAt]);

  const showMentionPopover = mentionState !== null;
  const showTabsPopover = showMentionPopover || (openMenu === 'tabs' && multiTabEnabled && Boolean(onToggleAttachTab));
  const showSlashPopover = !showTabsPopover && (slashQuery !== null || openMenu === 'prompts');

  // Refresh open window tabs once on rising edge when `@` mention or bottom tabs popover opens
  const tabsPopoverActiveRef = useRef(false);
  useEffect(() => {
    if (showTabsPopover && !tabsPopoverActiveRef.current) {
      tabsPopoverActiveRef.current = true;
      onRequestTabsRef.current?.();
    } else if (!showTabsPopover) {
      tabsPopoverActiveRef.current = false;
      setTabMenuSearch('');
    }
  }, [showTabsPopover]);

  const filteredTabs = useMemo(() => {
    if (!showTabsPopover) return [];
    const q = (mentionState ? mentionState.query : tabMenuSearch).trim().toLowerCase();
    if (!q) return availableTabs;
    return availableTabs.filter((tab) => {
      const hay = `${tab.title} ${tab.url}`.toLowerCase();
      return hay.includes(q);
    });
  }, [availableTabs, showTabsPopover, mentionState, tabMenuSearch]);

  const attachedTabIds = useMemo(() => new Set(extraPages.map((p) => p.tabId)), [extraPages]);
  const attachedComparableUrls = useMemo(
    () => new Set(extraPages.map((p) => normalizeComparableUrl(p.url))),
    [extraPages],
  );
  const primaryComparableUrl = useMemo(
    () => (pageContext?.url ? normalizeComparableUrl(pageContext.url) : undefined),
    [pageContext?.url],
  );
  const activeSources = useMemo(() => {
    const list: Array<{ page: PageContext; isPrimary: boolean }> = [];
    if (pageContext && !pageContext.restricted) {
      list.push({ page: pageContext, isPrimary: true });
    }
    for (const extra of extraPages) {
      if (extra && !extra.restricted) {
        list.push({ page: extra, isPrimary: false });
      }
    }
    return list;
  }, [pageContext, extraPages]);
  const totalSourceCount = activeSources.length;
  const attachingCount = attachingTabIds?.size ?? 0;
  const showAttachedStrip = extraPages.length > 0 || attachingCount > 0;

  // Auto-scroll horizontal chip strip to the newly added tab or loading indicator
  useEffect(() => {
    const el = chipsScrollRef.current;
    const nextCount = activeSources.length + attachingCount;
    if (el && nextCount > prevChipCountRef.current) {
      el.scrollTo({ left: el.scrollWidth, behavior: 'smooth' });
    }
    prevChipCountRef.current = nextCount;
  }, [activeSources.length, attachingCount]);

  useEffect(() => {
    setMentionIndex(0);
  }, [mentionState?.query, filteredTabs.length]);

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
    const q = modelSearch.trim();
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
        ? fullList
            .map((m) => ({
              item: m,
              score: scoreFuzzyModelMatch(q, {
                id: m.id,
                label: m.label,
                group: profile.name,
              }),
            }))
            .filter((entry) => entry.score > 0)
            .sort((a, b) => b.score - a.score)
            .map((entry) => entry.item)
        : fullList;
      return { profile, models: filtered, totalCount: fullList.length };
    });
  }, [configuredProfiles, modelSearch]);

  const totalAvailableModels = useMemo(
    () => modelGroups.reduce((sum, g) => sum + g.totalCount, 0),
    [modelGroups],
  );

  // Lazily fetch models the first time the user opens the model popover if active profile has none cached;
  // also silently sync the local Magpie profile (throttled to 30s) so newly enabled Magpie models appear automatically.
  useEffect(() => {
    if (openMenu !== 'model') {
      setModelSearch('');
      return;
    }
    const magpieProfile = profiles.find((p) => isMagpieProfile(p));
    const now = Date.now();
    if (magpieProfile && now - lastMagpieSyncAtRef.current > 30_000) {
      lastMagpieSyncAtRef.current = now;
      autoFetchedRef.current.add(magpieProfile.id);
      onRefreshModels(magpieProfile.id, true);
      if (activeProfile.id === magpieProfile.id) return;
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
  }, [openMenu, activeProfile, profiles, onRefreshModels]);

  const effectiveTemp = paramsOverride.temperature ?? activeProfile.temperature;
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
        availableModels: activeProfile.availableModels,
        globalSystemPrompt,
        intelligentUIEnabled,
        pageContext,
        extraPages,
        messages,
        draftText: quote + value,
      }),
    [
      activeProfile.model,
      activeProfile.protocol,
      activeProfile.contextWindow,
      activeProfile.availableModels,
      globalSystemPrompt,
      intelligentUIEnabled,
      pageContext,
      extraPages,
      messages,
      quote,
      value,
    ],
  );

  useEffect(() => {
    usageRef.current = contextUsage;
  }, [contextUsage, usageRef]);

  const handleSelectSlashPrompt = (tpl: PromptTemplate) => {
    // A new prompt would cut off the answer that is still being written
    if (disabled || isStreaming) return;
    // Opened from the button, the draft is the user's own text: keep it
    if (slashQuery !== null) {
      setValue('');
      setCursorPos(0);
    }
    setOpenMenu('none');
    onTriggerPromptTemplate(tpl);
  };

  const handleSelectMentionTab = (tab: BrowserTabSummary) => {
    const normUrl = normalizeComparableUrl(tab.url);
    const isPrimary =
      (pageContext && !pageContext.restricted && tab.tabId === pageContext.tabId) ||
      Boolean(pageContext && !pageContext.restricted && primaryComparableUrl && normUrl === primaryComparableUrl);
    const isAttached =
      !isPrimary &&
      (attachedTabIds.has(tab.tabId) || attachedComparableUrls.has(normUrl));
    const isBusy = Boolean(attachingTabIds?.has(tab.tabId));
    const limitReached = totalSourceCount >= MAX_MULTI_TAB_PAGES;
    if (isPrimary || isBusy || (!isAttached && limitReached)) {
      return;
    }

    if (mentionState) {
      const nextVal = `${value.slice(0, mentionState.start)}${value.slice(mentionState.end)}`.replace(
        /^\s+/,
        '',
      );
      setValue(nextVal);
      const nextCursor = Math.min(mentionState.start, nextVal.length);
      setCursorPos(nextCursor);
      setDismissedMentionAt(null);
      window.requestAnimationFrame(() => {
        const el = textareaRef.current;
        if (el) {
          el.focus();
          el.setSelectionRange(nextCursor, nextCursor);
        }
      });
    }
    onToggleAttachTab?.(tab);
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

    setOpenMenu('none');
    if (!onSubmitText(trimmed)) return;
    setValue('');
    setCursorPos(0);
    setDismissedMentionAt(null);
  };

  useEffect(() => {
    if (openMenu === 'none') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.isComposing) {
        e.preventDefault();
        e.stopPropagation();
        setOpenMenu('none');
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [openMenu]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return;

    if (showMentionPopover && filteredTabs.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setMentionIndex((i) => (i + 1) % filteredTabs.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setMentionIndex((i) => (i - 1 + filteredTabs.length) % filteredTabs.length);
        return;
      }
      if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') {
        e.preventDefault();
        const chosen = filteredTabs[mentionIndex];
        if (chosen) handleSelectMentionTab(chosen);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (mentionState) setDismissedMentionAt(mentionState.start);
        return;
      }
    } else if (showMentionPopover && e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (mentionState) setDismissedMentionAt(mentionState.start);
      return;
    }

    if (showSlashPopover && slashQuery !== null && filteredPrompts.length > 0) {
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
        e.stopPropagation();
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

  const attaching = attachingCount > 0;
  const canSend = Boolean(value.trim()) && !disabled;
  const modelMenuOpen = openMenu === 'model' || openMenu === 'finetune';
  const toggleMenu = (menu: typeof openMenu) => setOpenMenu((cur) => (cur === menu ? 'none' : menu));

  return (
    <div ref={barRef} className="relative shrink-0 px-3 pt-2 pb-3">
      <div className="ui-col !max-w-[704px]">
        {/* Cross-protocol switch guard */}
        <AnimatePresence initial={false}>
          {pendingProtocolSwitch && (
            <m.div
              key="protocol-switch-guard"
              initial={{ height: 0, opacity: 0 }}
              animate={{
                height: 'auto',
                opacity: 1,
                transition: {
                  height: { duration: 0.2, ease: EASE_FUNCTIONAL },
                  opacity: { duration: 0.16, delay: 0.04 },
                },
              }}
              exit={{
                height: 0,
                opacity: 0,
                transition: {
                  opacity: { duration: 0.11 },
                  height: { duration: 0.18, delay: 0.04, ease: EASE_FUNCTIONAL },
                },
              }}
              className="overflow-hidden"
            >
              <div className="ui-note !block !py-3 mb-2">
                <div>
                  {t(
                    `${pendingProtocolSwitch.modelId} 用的是 ${PROTOCOL_META[pendingProtocolSwitch.toProtocol].shortLabel} 接口，和这段对话的 ${PROTOCOL_META[pendingProtocolSwitch.fromProtocol].shortLabel} 不同，需要开始新对话。`,
                    `${pendingProtocolSwitch.modelId} uses the ${PROTOCOL_META[pendingProtocolSwitch.toProtocol].shortLabel} API while this chat uses ${PROTOCOL_META[pendingProtocolSwitch.fromProtocol].shortLabel}, so it needs a new chat.`,
                  )}
                </div>
                <div className="flex gap-2 mt-2.5">
                  <button
                    type="button"
                    onClick={onConfirmProtocolSwitch}
                    className="ui-btn ui-btn-pri ui-btn-sm fm-pressable"
                  >
                    {t('开始新对话', 'Start a new chat')}
                  </button>
                  <button
                    type="button"
                    onClick={onCancelProtocolSwitch}
                    className="ui-btn ui-btn-sm fm-pressable !bg-[var(--bg-hover)]"
                  >
                    {t('不换了', 'Keep this one')}
                  </button>
                </div>
              </div>
            </m.div>
          )}
        </AnimatePresence>

        {contextUsage.ratio >= 0.85 && !pendingProtocolSwitch && (
          <div className="ui-note mb-2">
            <span className="flex-1">
              {t(
                `上下文已用 ${Math.round(contextUsage.percent)}%，回答质量可能下降`,
                `Context is ${Math.round(contextUsage.percent)}% full; answers may get worse`,
              )}
            </span>
            <button type="button" onClick={onShowUsage} className="ui-link">
              {t('查看用量', 'View usage')}
            </button>
          </div>
        )}

        <div className="relative">
          <AnimatePresence>
            {showTabsPopover && (
              <TabMentionPopover
                tabs={filteredTabs}
                loading={loadingTabs}
                selectedIndex={mentionIndex}
                primaryTabId={
                  pageContext && !pageContext.restricted ? pageContext.tabId : undefined
                }
                primaryComparableUrl={
                  pageContext && !pageContext.restricted ? primaryComparableUrl : undefined
                }
                attachedTabIds={attachedTabIds}
                attachedComparableUrls={attachedComparableUrls}
                attachingTabIds={attachingTabIds ?? new Set<number>()}
                totalSourceCount={totalSourceCount}
                normalizeUrl={normalizeComparableUrl}
                showSearch={!showMentionPopover}
                searchQuery={tabMenuSearch}
                onChangeSearch={setTabMenuSearch}
                onRefresh={() => onRequestTabsRef.current?.()}
                onClose={() => setOpenMenu('none')}
                onHoverIndex={setMentionIndex}
                onSelect={handleSelectMentionTab}
              />
            )}
          </AnimatePresence>

          <AnimatePresence>
            {showSlashPopover && (
              <SlashPromptPopover
                prompts={filteredPrompts}
                selectedIndex={slashIndex}
                onHoverIndex={setSlashIndex}
                onSelect={handleSelectSlashPrompt}
                onManagePrompts={
                  onManagePrompts
                    ? () => {
                        if (slashQuery !== null) setValue('');
                        setOpenMenu('none');
                        onManagePrompts();
                      }
                    : undefined
                }
              />
            )}
          </AnimatePresence>

          <div
            className="ui-field rounded-[18px] px-2 pb-2"
            style={{ backgroundColor: 'var(--bg-subtle)' }}
          >
            {/* Attached tabs */}
            <AnimatePresence initial={false}>
              {showAttachedStrip && (
                <m.div
                  key="composer-multi-tab-strip"
                  initial={{ height: 0, opacity: 0 }}
                  animate={{
                    height: 'auto',
                    opacity: 1,
                    transition: {
                      height: { duration: 0.16, ease: EASE_FUNCTIONAL },
                      opacity: { duration: 0.12, delay: 0.02 },
                    },
                  }}
                  exit={{
                    height: 0,
                    opacity: 0,
                    transition: {
                      opacity: { duration: 0.09 },
                      height: { duration: 0.14, delay: 0.02, ease: EASE_FUNCTIONAL },
                    },
                  }}
                  className="overflow-hidden"
                >
                  <div
                    ref={chipsScrollRef}
                    onWheel={(e) => {
                      const el = e.currentTarget;
                      if (
                        el.scrollWidth > el.clientWidth &&
                        Math.abs(e.deltaY) > Math.abs(e.deltaX)
                      ) {
                        e.preventDefault();
                        el.scrollLeft += e.deltaY;
                      }
                    }}
                    className="flex gap-1.5 pt-2 overflow-x-auto no-scrollbar"
                  >
                    {activeSources.map(({ page: srcPage, isPrimary }, idx) => {
                      const title = srcPage.title || srcPage.url;
                      return (
                        <div
                          key={`${srcPage.tabId}-${srcPage.url}-${idx}`}
                          className="flex-1 min-w-[92px] max-w-[180px] flex items-center h-[30px] rounded-[9px] pr-1 bg-[var(--bg-canvas)] text-[12.5px]"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              if (srcPage.paragraphs.length > 0 && onPreviewSource) {
                                onPreviewSource(idx);
                              } else if (!multiTabEnabled && onOpenSourceUrl) {
                                onOpenSourceUrl(srcPage.url);
                              }
                            }}
                            title={t(
                              `${title}（点击查看正文）`,
                              `${title} (click to view the text)`,
                            )}
                            className="flex-1 min-w-0 h-full flex items-center gap-1.5 pl-2 pr-1 cursor-pointer"
                          >
                            <Favicon
                              url={srcPage.url}
                              favIconUrl={srcPage.favIconUrl}
                              className="w-4 h-4"
                            />
                            <span className="truncate">{title}</span>
                          </button>
                          {multiTabEnabled && !isPrimary && onRemoveExtraPage && (
                            <button
                              type="button"
                              onClick={() => onRemoveExtraPage(srcPage.tabId, srcPage.url)}
                              title={t('移出对话', 'Remove')}
                              aria-label={t('移出对话', 'Remove')}
                              className="ui-ib ui-ib-xs !w-5 !h-5"
                            >
                              <X strokeWidth={1.8} className="w-[13px] h-[13px]" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                    {attaching && (
                      <span className="ui-sub shrink-0 flex items-center gap-1.5 px-2">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        {t('读取中', 'Loading')}
                      </span>
                    )}
                  </div>
                </m.div>
              )}
            </AnimatePresence>

            {/* Text selected on the page */}
            <AnimatePresence initial={false}>
              {quote && (
                <m.div
                  key="composer-quote"
                  initial={{ height: 0, opacity: 0 }}
                  animate={{
                    height: 'auto',
                    opacity: 1,
                    transition: { duration: 0.16, ease: EASE_FUNCTIONAL },
                  }}
                  exit={{
                    height: 0,
                    opacity: 0,
                    transition: { duration: 0.12, ease: EASE_FUNCTIONAL },
                  }}
                  className="overflow-hidden"
                >
                  <div className="mt-2 rounded-[10px] bg-[var(--bg-canvas)] pl-3 pr-1 pt-1.5 pb-1">
                    <div className="flex items-start gap-1">
                      <div
                        className="line-clamp-2 flex-1 min-w-0 pt-[3px] text-[13px] leading-[1.6] break-words"
                        title={quote}
                      >
                        {quote}
                      </div>
                      <button
                        type="button"
                        onClick={onClearQuote}
                        title={t('不引用这段', 'Remove the quote')}
                        aria-label={t('不引用这段', 'Remove the quote')}
                        className="ui-ib ui-ib-xs"
                      >
                        <X strokeWidth={1.6} className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="flex gap-4 pt-0.5 pb-1">
                      {(longQuoteChars
                        ? []
                        : [
                            [t('解释', 'Explain'), t('解释这段话', 'Explain this passage')],
                            [t('翻译', 'Translate'), t('翻译这段话', 'Translate this passage')],
                          ]
                      ).map(([label, question]) => (
                        <button
                          key={label}
                          type="button"
                          disabled={disabled || isStreaming}
                          onClick={() => onSubmitText(question)}
                          className="ui-link disabled:opacity-50"
                        >
                          {label}
                        </button>
                      ))}
                      {onSummarizeQuote && (
                        <button
                          type="button"
                          disabled={disabled || isStreaming}
                          onClick={onSummarizeQuote}
                          className="ui-link disabled:opacity-50"
                        >
                          {longQuoteChars
                            ? t(
                                `总结选中的 ${longQuoteChars.toLocaleString()} 字`,
                                `Summarize ${longQuoteChars.toLocaleString()} selected characters`,
                              )
                            : t('总结', 'Summarize')}
                        </button>
                      )}
                    </div>
                  </div>
                </m.div>
              )}
            </AnimatePresence>

            <textarea
              ref={textareaRef}
              rows={1}
              value={value}
              disabled={disabled}
              onChange={(e) => {
                setValue(e.target.value);
                setCursorPos(e.target.selectionStart ?? e.target.value.length);
                setDismissedMentionAt(null);
                if (openMenu === 'prompts') setOpenMenu('none');
              }}
              onSelect={(e) => {
                setCursorPos(e.currentTarget.selectionStart ?? e.currentTarget.value.length);
              }}
              onKeyDown={handleKeyDown}
              placeholder={effectivePlaceholder}
              aria-label={effectivePlaceholder}
              className="block w-full min-h-[64px] max-h-[184px] overflow-y-auto resize-none bg-transparent px-2 pt-3 pb-2.5 text-[14px] leading-[22px] outline-none placeholder:text-[var(--text-muted)] placeholder:whitespace-nowrap"
            />

            <div className="relative flex items-center gap-0.5">
              <AnimatePresence>
                {openMenu === 'finetune' && (
                  <FineTunePopover
                    key="finetune-popover"
                    profile={activeProfile}
                    override={paramsOverride}
                    onChangeOverride={onChangeParamsOverride}
                    onBack={() => setOpenMenu('model')}
                    onSaveToProfile={() => {
                      onSaveOverrideToProfile();
                      setOpenMenu('none');
                    }}
                  />
                )}
              </AnimatePresence>

              <AnimatePresence>
                {openMenu === 'model' && (
                  <ModelPickerPopover
                    modelGroups={modelGroups}
                    totalAvailableModels={totalAvailableModels}
                    modelSearch={modelSearch}
                    activeProfile={activeProfile}
                    conversationProtocol={conversationProtocol}
                    refreshingProfileId={refreshingProfileId}
                    onChangeSearch={setModelSearch}
                    onRefreshModels={onRefreshModels}
                    thinkingEnabled={thinkingEnabled}
                    onToggleThinking={onToggleThinking}
                    intelligentUIEnabled={intelligentUIEnabled}
                    onToggleIntelligentUI={onToggleIntelligentUI}
                    temperature={effectiveTemp}
                    hasParamOverride={hasParamOverride}
                    onOpenParams={() => setOpenMenu('finetune')}
                    onManageModels={
                      onManageModels
                        ? () => {
                            setOpenMenu('none');
                            onManageModels();
                          }
                        : undefined
                    }
                    onClose={() => setOpenMenu('none')}
                    onSelectModel={(profileId, modelId) => {
                      onSelectModel(profileId, modelId);
                      setOpenMenu('none');
                    }}
                  />
                )}
              </AnimatePresence>

              {multiTabEnabled && onToggleAttachTab && (
                <button
                  type="button"
                  onClick={() => toggleMenu('tabs')}
                  title={t('引用标签页 (@)', 'Add tabs (@)')}
                  aria-label={t('引用标签页', 'Add tabs')}
                  aria-haspopup="menu"
                  aria-expanded={showTabsPopover}
                  className="ui-ib fm-pressable"
                >
                  <AtSign strokeWidth={1.6} className="w-[18px] h-[18px]" />
                </button>
              )}

              <button
                type="button"
                onClick={() => toggleMenu('prompts')}
                disabled={disabled || isStreaming}
                title={t('提示词 (/)', 'Prompts (/)')}
                aria-label={t('提示词', 'Prompts')}
                aria-haspopup="menu"
                aria-expanded={showSlashPopover}
                className="ui-ib fm-pressable"
              >
                <SquareSlash strokeWidth={1.6} className="w-[18px] h-[18px]" />
              </button>

              <button
                type="button"
                onClick={onToggleWebSearch}
                aria-label={t('联网搜索', 'Web search')}
                aria-pressed={webSearchEnabled}
                title={
                  webSearchEnabled
                    ? webSearchReady
                      ? t(`联网搜索：开（${webSearchRouteLabel}）`, `Web search: on (${webSearchRouteLabel})`)
                      : t(
                          '联网搜索：开，但还没有可用的搜索引擎，去「设置 › 功能」配置',
                          'Web search: on, but no search engine is set up. See Settings › Features',
                        )
                    : t('联网搜索：关', 'Web search: off')
                }
                className="ui-ib fm-pressable"
              >
                <Globe strokeWidth={1.6} className="w-[18px] h-[18px]" />
                {webSearchEnabled && !webSearchReady && (
                  <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-[var(--warning)]" />
                )}
              </button>

              <span className="flex-1 min-w-1" />

              <button
                type="button"
                onClick={() => setOpenMenu(modelMenuOpen ? 'none' : 'model')}
                aria-label={t('模型与回答参数', 'Model and answer settings')}
                aria-haspopup="menu"
                aria-expanded={modelMenuOpen}
                title={`${activeProfile.name} · ${activeProfile.model.trim() || t('未配置', 'not set')}`}
                className="fm-pressable relative inline-flex items-center gap-[3px] min-w-0 h-[34px] px-1 mr-1 rounded-[10px] text-[13px] text-[var(--text-muted)] hover:text-[var(--text-primary)] aria-expanded:text-[var(--text-primary)] cursor-pointer"
              >
                {activeProfile.model.trim() && (
                  <ModelIcon
                    model={activeProfile.model}
                    protocol={activeProfile.protocol}
                    profileName={activeProfile.name}
                    className="w-[15px] h-[15px] shrink-0 mr-0.5"
                  />
                )}
                <span className="truncate">
                  {activeProfile.model.trim() || t('未配置', 'No model')}
                </span>
                {hasParamOverride && (
                  <span className="absolute top-1 right-0.5 w-1.5 h-1.5 rounded-full bg-[var(--ac)]" />
                )}
                <ChevronDown strokeWidth={1.6} className="w-3.5 h-3.5 shrink-0" />
              </button>

              {isStreaming ? (
                <button
                  type="button"
                  onClick={onAbort}
                  title={t('停止', 'Stop')}
                  aria-label={t('停止', 'Stop')}
                  className="fm-pressable shrink-0 inline-flex items-center justify-center w-[34px] h-[34px] rounded-full cursor-pointer bg-[var(--text-primary)] text-[var(--bg-canvas)]"
                >
                  <Square className="w-[11px] h-[11px] fill-current" strokeWidth={3.4} />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleSend}
                  disabled={!canSend}
                  title={t('发送 (Enter)', 'Send (Enter)')}
                  aria-label={t('发送', 'Send')}
                  className="fm-pressable shrink-0 inline-flex items-center justify-center w-[34px] h-[34px] rounded-full enabled:cursor-pointer bg-[var(--fill)] text-[var(--on-fill)] enabled:hover:bg-[var(--btn-primary-hover)] disabled:bg-[var(--bg-hover)] disabled:text-[var(--text-muted)]"
                >
                  <ArrowUp strokeWidth={2} className="w-[18px] h-[18px]" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
