import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, m } from 'motion/react';
import { ArrowDown, ArrowUp, ChevronRight } from 'lucide-react';
import type {
  AppSettings,
  BrowserTabSummary,
  ChatMessage,
  DisplayMode,
  FetchModelsResult,
  HistorySessionItem,
  IUIViewStateEntry,
  LLMImageAttachment,
  LLMProtocol,
  MagpieProbeResult,
  PageContext,
  PageFingerprint,
  PageParagraph,
  PromptTemplate,
  ProviderProfile,
  SessionParamsOverride,
  TabSession,
  TelegraphPublishInfo,
  TelegraphPublishRequest,
  TelegraphPublishResult,
  ToastItem,
  ToastType,
  VideoFrameCaptureResult,
} from '../../src/types';
import {
  BUILTIN_PROMPTS,
  DEFAULT_SETTINGS,
  PROTOCOL_META,
  formatTokenPreset,
  isProfileConfigured,
} from '../../src/lib/defaults';
import {
  MAGPIE_DEFAULT_ORIGIN,
  buildMagpieProfile,
  discoverLocalMagpie,
  isMagpieProfile,
  normalizeMagpieOriginInput,
  probeLocalMagpie,
} from '../../src/lib/magpie';
import {
  estimateTokens,
  formatWindowLabel,
  inferModelContextWindow,
  type ContextUsageStats,
} from '../../src/lib/contextUsage';
import { resolveModelSwitchPatch } from '../../src/lib/modelSpecs';
import {
  I18nProvider,
  localizePromptDisplay,
  resolveUILocale,
} from '../../src/lib/i18n';
import {
  buildSystemPromptWithContext,
  getAllPrompts,
  renderPromptTemplate,
} from '../../src/lib/prompts';
import {
  MAX_MULTI_TAB_PAGES,
  buildSessionSourcePages,
  getSourceNumber,
  nextSourceNumber,
  numberExtraPages,
  computeExtraTabExtractMaxChars,
  isMultiTabSessionKey,
  makeMultiTabSessionKey,
} from '../../src/lib/multiTab';
import {
  addNewText,
  fingerprintPage,
  isLeftoverText,
  isPageOutdated,
  isStillLoading,
  reconcilePage,
  type PageRead,
} from '../../src/lib/pageChange';
import {
  archiveSession,
  clearAllSessions,
  deleteSession,
  hasPersistableMessages,
  hasSessionForUrl,
  loadSession,
  loadSettings,
  makePartSessionKey,
  makeSessionKey,
  pageSessionKey,
  normalizeComparableUrl,
  saveSession,
  saveSettings,
  subscribeSessionIndex,
  subscribeSettings,
} from '../../src/lib/storage';
import {
  getExtensionsManageAddress,
  isFirefox,
  isRestrictedUrl,
} from '../../src/lib/browserEnv';
import {
  closeNativeSidePanelSync,
  openNativeSidePanelSync,
  syncSidePanelActionBehavior,
  writeDisplayModeMirrorSync,
} from '../../src/lib/sidePanel';
import {
  hasAllUrlsHostPermission,
  requestAllUrlsHostPermission,
  shouldCheckHostPermission,
} from '../../src/lib/hostPermissions';
import { SPRING_SNAPPY } from '../../src/lib/motion';
import { joinQuote, splitQuote } from '../../src/lib/quote';
import { MAX_SELECTION_CHARS, MIN_SUMMARY_CHARS } from '../../src/lib/selectionPrompts';
import { formatTimestamp } from '../../src/lib/extractors/common';
import {
  getWebSearchRouteLabel,
  resolveWebSearchRoute,
  sanitizeHttpUrl,
} from '../../src/lib/webSearchRouting';
import {
  ContextCard,
  describePage,
  type HistoryViewBanner,
} from '../../src/components/ContextCard';
import { ErrorBoundary } from '../../src/components/ErrorBoundary';
import { FeatherMark } from '../../src/components/FeatherMark';
import { StreamingMessage } from '../../src/components/StreamingMessage';
import { PromptBar, type PendingProtocolSwitch } from '../../src/components/PromptBar';
import { ToastStack } from '../../src/components/ToastStack';
import {
  TelegraphPublishModal,
  type TelegraphPublishScope,
} from '../../src/components/TelegraphPublishModal';
import { useThemeAndFont } from './hooks/useThemeAndFont';
import { useChatStream } from './hooks/useChatStream';
import {
  cleanHistoryForRequest,
  findPageCarrier,
  markCitationsStale,
  markStreamAborted,
  toLLMMessages,
  trimHistoryToBudget,
} from './chatState';
import { useFloatingWindow } from './hooks/useFloatingWindow';
import { useScrollNav } from './hooks/useScrollNav';

const loadSettingsDrawerModule = () => import('../../src/components/SettingsDrawer');
const loadHistoryDrawerModule = () => import('../../src/components/HistoryDrawer');

const SettingsDrawer = lazy(() =>
  loadSettingsDrawerModule().then((mod) => ({ default: mod.SettingsDrawer })),
);
const HistoryDrawer = lazy(() =>
  loadHistoryDrawerModule().then((mod) => ({ default: mod.HistoryDrawer })),
);

const STREAM_SAVE_INTERVAL_MS = 4000;
/** Pauses between reads while a page's text is still arriving */
const PAGE_SETTLE_DELAYS_MS = [300, 400, 500, 800, 1000, 1500];
/** A follow-up does not wait longer than this for the page */
const REREAD_TIMEOUT_MS = 1500;
const NO_PARAGRAPHS: PageParagraph[] = [];

interface PendingTabNotice {
  tabId: number;
  url: string;
  title: string;
  favIconUrl?: string;
  hasSavedHistory?: boolean;
}

interface AskSelectionCommand {
  tabId: number;
  windowId: number;
  url: string;
  text: string;
  timestamp: number;
}

/** Text selected on the page. Of a long selection only the start is here; the page keeps the rest. */
interface PageQuote {
  text: string;
  chars: number;
  tabId: number;
  url: string;
}

interface ViewingHistoryState extends HistoryViewBanner {
  key: string;
}

function mapSummaryLanguageToCode(lang: string): string {
  const lower = lang.toLowerCase();
  if (lower.includes('中') || lower.includes('zh')) return 'zh';
  if (lower.includes('en')) return 'en';
  if (lower.includes('日') || lower.includes('ja')) return 'ja';
  if (lower.includes('한') || lower.includes('ko')) return 'ko';
  return 'en';
}

export default function App() {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsMounted, setSettingsMounted] = useState(false);
  const [settingsTab, setSettingsTab] = useState<'providers' | 'prompts' | 'features' | 'general'>('providers');
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyMounted, setHistoryMounted] = useState(false);
  const [viewingHistory, setViewingHistory] = useState<ViewingHistoryState | null>(null);
  const viewingHistoryRef = useRef<ViewingHistoryState | null>(null);
  viewingHistoryRef.current = viewingHistory;
  const [telegraphTargetId, setTelegraphTargetId] = useState<string | null>(null);
  const [sessionTelegraph, setSessionTelegraph] = useState<TelegraphPublishInfo | undefined>(
    undefined,
  );
  const sessionTelegraphRef = useRef<TelegraphPublishInfo | undefined>(undefined);
  sessionTelegraphRef.current = sessionTelegraph;

  const {
    isFloatingMode,
    pinnedTabId,
    currentWindowIdRef,
    embedBlocked,
    floatingExpanded,
    verifyFloatingLaunchToken,
    handleCloseFloating,
    handleToggleFloatingExpanded,
  } = useFloatingWindow(
    settingsOpen || historyOpen || Boolean(telegraphTargetId),
    settingsLoaded ? settings.themeMode : undefined,
  );

  const warmHistoryDrawer = useCallback(() => {
    void loadHistoryDrawerModule().then(() => setHistoryMounted(true));
  }, []);

  const warmSettingsDrawer = useCallback(() => {
    void loadSettingsDrawerModule().then(() => setSettingsMounted(true));
  }, []);

  useEffect(() => {
    if (settingsOpen && !settingsMounted) {
      setSettingsMounted(true);
    }
  }, [settingsOpen, settingsMounted]);

  useEffect(() => {
    if (historyOpen && !historyMounted) {
      setHistoryMounted(true);
    }
  }, [historyOpen, historyMounted]);

  // Preload & pre-mount lazy drawers during browser idle time after initial load
  // so the very first click never stalls the slide-in spring with JS parse / Suspense mount.
  useEffect(() => {
    if (!settingsLoaded) return;
    let cancelled = false;
    const warm = () => {
      if (cancelled) return;
      void loadHistoryDrawerModule().then(() => {
        if (!cancelled) setHistoryMounted(true);
      });
      void loadSettingsDrawerModule().then(() => {
        if (!cancelled) setSettingsMounted(true);
      });
    };
    const w = window as unknown as {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof w.requestIdleCallback === 'function') {
      const id = w.requestIdleCallback(warm, { timeout: 1200 });
      return () => {
        cancelled = true;
        w.cancelIdleCallback?.(id);
      };
    }
    const timer = window.setTimeout(warm, 450);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [settingsLoaded]);

  const [pageContext, setPageContext] = useState<PageContext | null>(null);
  const [extraPages, setExtraPages] = useState<PageContext[]>([]);
  const [availableTabs, setAvailableTabs] = useState<BrowserTabSummary[]>([]);
  const [loadingTabs, setLoadingTabs] = useState(false);
  const [attachingTabIds, setAttachingTabIds] = useState<Set<number>>(() => new Set());
  const [previewSourceRequest, setPreviewSourceRequest] = useState<{
    sourceIdx: number;
    nonce: number;
  } | null>(null);
  const [extracting, setExtracting] = useState(false);
  const [pendingTab, setPendingTab] = useState<PendingTabNotice | null>(null);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [paramsOverride, setParamsOverride] = useState<SessionParamsOverride>({});
  const [sessionProtocol, setSessionProtocol] = useState<LLMProtocol | null>(null);
  const [pendingProtocolSwitch, setPendingProtocolSwitch] =
    useState<PendingProtocolSwitch | null>(null);
  const [refreshingProfileId, setRefreshingProfileId] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [emptyMagpieProbe, setEmptyMagpieProbe] = useState<MagpieProbeResult | null>(null);
  const [connectingEmptyMagpie, setConnectingEmptyMagpie] = useState(false);
  const [showEmptyMagpiePort, setShowEmptyMagpiePort] = useState(false);
  const [emptyMagpiePortInput, setEmptyMagpiePortInput] = useState('');

  const activeSessionKeyRef = useRef<string>('');
  const multiTabSessionKeyRef = useRef<string | null>(null);
  const [liveTabUrl, setLiveTabUrl] = useState<string>('');
  const liveTabRef = useRef<{ tabId?: number; url?: string } | null>(null);
  const pendingOpenHistoryRef = useRef<{ key: string; tabId?: number; expiresAt: number } | null>(
    null,
  );
  const extractSeqRef = useRef<number>(0);
  /** While a tab or record is loading, the page and the messages can belong to different chats */
  const switchingRef = useRef(false);
  const isClosingRef = useRef(false);
  /** Tab with a requested summary that has not started yet, so a reload event cannot cancel it */
  const forcedTabRef = useRef<number | null>(null);
  /** Last read of each tab, to notice text left over from the previous address and page reloads */
  const tabReadsRef = useRef<Map<number, PageRead>>(new Map());
  /** The page as it is now, when the chat keeps using an earlier version of it */
  const latestPageRef = useRef<PageContext | null>(null);
  /** Set while the page differs from what the chat is based on */
  const [pageUpdate, setPageUpdate] = useState<PageFingerprint | null>(null);
  const sessionOverrideSystemRef = useRef<string | undefined>(undefined);
  const sessionEmbeddedContentRef = useRef<boolean>(false);
  const pageImagesCacheRef = useRef<Map<string, LLMImageAttachment[]>>(new Map());
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  /** Text selected on the page, quoted by the next question */
  const [quote, setQuote] = useState<PageQuote | null>(null);
  const lastAskRef = useRef(0);
  /** Tab in which the user is picking a part of the page */
  const [pickingTabId, setPickingTabId] = useState<number | null>(null);
  const contextUsageRef = useRef<ContextUsageStats | null>(null);
  const [usageRequest, setUsageRequest] = useState(0);
  const { scrollContainerRef, scrollNavDirection, handleScrollNavClick } = useScrollNav(messages);

  // Refs synced to latest state for async callbacks / port handlers
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const pageRef = useRef(pageContext);
  pageRef.current = pageContext;
  const extraPagesRef = useRef(extraPages);
  extraPagesRef.current = extraPages;
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const paramsOverrideRef = useRef(paramsOverride);
  paramsOverrideRef.current = paramsOverride;
  const sessionProtocolRef = useRef(sessionProtocol);
  sessionProtocolRef.current = sessionProtocol;
  // Tracks user-modified interactive view state (e.g. selected compare option / tab / checklist items)
  // and feeds only changed state into the next follow-up turn without polluting system prompt caching.
  const iuiViewStateRef = useRef<Map<string, IUIViewStateEntry>>(new Map());
  const handleViewStateChange = useCallback((entry: IUIViewStateEntry) => {
    iuiViewStateRef.current.set(entry.widgetKey, entry);
  }, []);

  useEffect(() => {
    iuiViewStateRef.current.clear();
  }, [pageContext?.url]);

  useEffect(() => {
    if (messages.length === 0) {
      iuiViewStateRef.current.clear();
    }
  }, [messages.length]);

  const activeProfile = useMemo(
    () =>
      settings.profiles.find((p) => p.id === settings.activeProfileId) ||
      settings.profiles[0],
    [settings.profiles, settings.activeProfileId],
  );

  const allPrompts = useMemo(
    () => getAllPrompts(settings.customPrompts),
    [settings.customPrompts],
  );

  const defaultSummaryPrompt = useMemo(
    () =>
      allPrompts.find((p) => p.id === settings.defaultSummaryPromptId) ||
      BUILTIN_PROMPTS[0],
    [allPrompts, settings.defaultSummaryPromptId],
  );

  const [missingHostPermission, setMissingHostPermission] = useState(false);

  useEffect(() => {
    if (!shouldCheckHostPermission()) return;
    let active = true;
    const check = () => {
      hasAllUrlsHostPermission().then((granted) => {
        if (active) setMissingHostPermission(!granted);
      });
    };
    check();
    window.addEventListener('focus', check);
    return () => {
      active = false;
      window.removeEventListener('focus', check);
    };
  }, []);

  const isStreaming = useMemo(
    () => messages.some((m) => m.status === 'streaming'),
    [messages],
  );

  const conversationProtocol: LLMProtocol | null = useMemo(
    () => (messages.length > 0 ? sessionProtocol ?? activeProfile.protocol : null),
    [messages.length, sessionProtocol, activeProfile.protocol],
  );

  const pushToast = useCallback((type: ToastType, title: string, description?: string) => {
    const now = Date.now();
    setToasts((prev) => {
      // Collapse duplicate consecutive notifications (wxad Spross Message same-category dedupe)
      const deduped = prev.filter((item) => !(item.type === type && item.title === title));
      const item: ToastItem = {
        id: `toast-${now}-${Math.random().toString(36).slice(2, 6)}`,
        type,
        title,
        description,
        createdAt: now,
      };
      return [...deduped.slice(-4), item];
    });
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const persistCurrentSession = useCallback(
    (
      nextMessages: ChatMessage[],
      nextPage?: PageContext | null,
      nextOverride?: SessionParamsOverride,
      nextProtocol?: LLMProtocol | null,
      nextTelegraph?: TelegraphPublishInfo | null,
      nextExtraPages?: PageContext[],
    ) => {
      if (switchingRef.current) return;
      const page = nextPage !== undefined ? nextPage : pageRef.current;
      const extras = nextExtraPages !== undefined ? nextExtraPages : extraPagesRef.current;
      const historyView = viewingHistoryRef.current;
      const fallbackExtra = extras[0];
      const targetUrl = page?.url || fallbackExtra?.url || historyView?.url || '';
      if (!targetUrl && extras.length === 0) return;

      let key: string;
      if (historyView?.key) {
        key = historyView.key;
      } else if (extras.length > 0 || multiTabSessionKeyRef.current) {
        if (!multiTabSessionKeyRef.current) {
          multiTabSessionKeyRef.current = makeMultiTabSessionKey();
        }
        key = multiTabSessionKeyRef.current;
      } else {
        key = page ? pageSessionKey(page) : makeSessionKey(targetUrl);
      }

      activeSessionKeyRef.current = key;
      if (!hasPersistableMessages(nextMessages)) return;

      const resolvedProtocol =
        nextProtocol !== undefined ? nextProtocol : sessionProtocolRef.current;
      const resolvedTelegraph =
        nextTelegraph !== undefined ? nextTelegraph ?? undefined : sessionTelegraphRef.current;
      const now = Date.now();
      if (historyView) {
        setViewingHistory((prev) => (prev && prev.key === key ? { ...prev, savedAt: now } : prev));
      }
      const primaryReadable = page && !page.restricted ? page : null;
      const resolvedTitle =
        primaryReadable?.title || fallbackExtra?.title || page?.title || targetUrl;
      const resolvedFavicon =
        primaryReadable?.favIconUrl || fallbackExtra?.favIconUrl || page?.favIconUrl;
      const session: TabSession = {
        key,
        tabId: page?.tabId ?? fallbackExtra?.tabId ?? -1,
        url: primaryReadable?.url || fallbackExtra?.url || targetUrl,
        title: resolvedTitle,
        favIconUrl: resolvedFavicon,
        pageContext: page,
        extraContexts: extras.length > 0 ? extras : undefined,
        messages: nextMessages,
        paramsOverride: nextOverride ?? paramsOverrideRef.current,
        sessionProtocol: resolvedProtocol ?? undefined,
        overrideSystem: sessionOverrideSystemRef.current,
        embeddedContent: sessionEmbeddedContentRef.current || undefined,
        contextStripped: historyView?.contextStripped || undefined,
        telegraph: resolvedTelegraph,
        updatedAt: now,
      };
      if (isClosingRef.current) {
        // This document is about to go away, so the background has to finish the write
        chrome.runtime.sendMessage({ type: 'ZEPHYR_SAVE_SESSION', session }).catch(() => {});
        return;
      }
      saveSession(session).catch(() => {});
    },
    [],
  );

  const resolvedLocale = useMemo(
    () => resolveUILocale(settings.uiLanguage),
    [settings.uiLanguage],
  );
  const isZh = resolvedLocale === 'zh-CN';
  const localeRef = useRef(resolvedLocale);
  localeRef.current = resolvedLocale;
  const t = useCallback(
    (zh: string, en: string) => (localeRef.current === 'zh-CN' ? zh : en),
    [],
  );

  useThemeAndFont(settings.fontSize, settings.themeMode, settings.accentTheme, resolvedLocale);

  const isZhRef = useRef(isZh);
  isZhRef.current = isZh;

  // Session persistence is requested from stream reducers and flushed after commit (never inside a
  // state updater, which React may invoke twice). Snapshot the target session key so switching
  // tabs/history before commit can never write stale messages under the new session's key.
  const persistPendingKeyRef = useRef<string | null>(null);
  const requestPersist = useCallback(() => {
    persistPendingKeyRef.current =
      viewingHistoryRef.current?.key || activeSessionKeyRef.current || null;
  }, []);
  const cancelPendingPersist = useCallback(() => {
    persistPendingKeyRef.current = null;
  }, []);

  const {
    abortActiveStream,
    beginRequest,
    isRequestActive,
    hasActiveRequest,
    sendStreamRequest,
  } = useChatStream({ setMessages, requestPersist, isZhRef });

  useEffect(() => {
    const targetKey = persistPendingKeyRef.current;
    if (!targetKey) return;
    // The answer has just ended, but this effect belongs to an earlier commit: wait for the final one
    if (!hasActiveRequest() && messages.some((m) => m.status === 'streaming')) return;
    persistPendingKeyRef.current = null;
    const currentKey = viewingHistoryRef.current?.key || activeSessionKeyRef.current;
    if (!currentKey || targetKey !== currentKey) return;
    persistCurrentSession(messages);
  }, [hasActiveRequest, messages, persistCurrentSession]);

  // Closing the panel ends the answer without notice, so keep what has arrived so far
  useEffect(() => {
    if (!isStreaming) return;
    const save = () => {
      if (!hasActiveRequest()) return;
      const current = messagesRef.current.map(markStreamAborted);
      if (hasPersistableMessages(current)) persistCurrentSession(current);
    };
    const saveOnClose = () => {
      isClosingRef.current = true;
      save();
    };
    save();
    const timer = window.setInterval(save, STREAM_SAVE_INTERVAL_MS);
    window.addEventListener('pagehide', saveOnClose);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('pagehide', saveOnClose);
    };
  }, [hasActiveRequest, isStreaming, persistCurrentSession]);

  /**
   * When switching away from an active stream (tab switch / history switch / return to live page),
   * flush any partial streamed output into the *original* session synchronously before mutating
   * viewingHistory/pageContext, then abort silently so the deferred effect cannot cross-write.
   */
  const flushAbortedSessionBeforeSwitch = useCallback(() => {
    if (hasActiveRequest()) {
      const abortedMessages = messagesRef.current.map((m) =>
        m.status === 'streaming' ? markStreamAborted(m) : m,
      );
      if (hasPersistableMessages(abortedMessages)) {
        persistCurrentSession(abortedMessages);
      }
      abortActiveStream({ skipPersist: true });
    }
    cancelPendingPersist();
  }, [abortActiveStream, cancelPendingPersist, hasActiveRequest, persistCurrentSession]);

  const handleUpdateSettings = useCallback(
    (next: AppSettings) => {
      settingsRef.current = next;
      setSettings(next);
      saveSettings(next).catch((err) => {
        // In-memory state is ahead of storage now; tell the user instead of silently losing config on reopen
        pushToast(
          'error',
          t('设置保存失败', 'Failed to save settings'),
          err instanceof Error ? err.message : String(err),
        );
      });
    },
    [pushToast, t],
  );

  const readTabPage = useCallback(async (tabId?: number): Promise<PageContext | undefined> => {
    const curSettings = settingsRef.current;
    const page = (await chrome.runtime.sendMessage({
      type: 'ZEPHYR_EXTRACT_ACTIVE_TAB',
      tabId,
      windowId: currentWindowIdRef.current,
      maxChars: curSettings.contextMaxChars,
      preferredLang: mapSummaryLanguageToCode(curSettings.summaryLanguage),
    })) as PageContext | undefined;
    if (!page || typeof page.tabId !== 'number') return undefined;
    return { ...page, fingerprint: fingerprintPage(page) };
  }, [currentWindowIdRef]);

  /** Sections opened since the last read can hold text that was not on the page before */
  const readNewText = useCallback(
    async (page: PageContext): Promise<PageContext> => {
      if (
        viewingHistoryRef.current ||
        page.restricted ||
        page.partKey ||
        page.tabId < 0 ||
        page.contentType === 'video' ||
        page.contentType === 'discussion'
      ) {
        return page;
      }
      const lastRead = latestPageRef.current ?? page;
      const reread = readTabPage(page.tabId)
        .then((fresh) => {
          if (
            !fresh ||
            fresh.restricted ||
            fresh.contentType !== page.contentType ||
            pageRef.current !== page ||
            normalizeComparableUrl(fresh.url) !== normalizeComparableUrl(page.url)
          ) {
            return undefined;
          }
          // Reading numbers the paragraphs on the page again
          latestPageRef.current = fresh;
          return fresh;
        })
        .catch(() => undefined);
      const fresh = await Promise.race([
        reread,
        new Promise<undefined>((resolve) => window.setTimeout(resolve, REREAD_TIMEOUT_MS)),
      ]);
      if (!fresh || pageRef.current !== page) return page;
      const next = addNewText(page, lastRead, fresh, settingsRef.current.contextMaxChars);
      if (next !== page) {
        setPageContext(next);
        pageRef.current = next;
      }
      return next;
    },
    [readTabPage],
  );

  const runChatTurn = useCallback(
    async (opts: {
      userContent: string;
      hiddenUser?: boolean;
      displayPromptId?: string;
      displayPromptName?: string;
      displayPromptBuiltin?: boolean;
      overrideSystem?: string;
      embeddedContent?: boolean;
      /** The page text is part of `userContent` */
      embedsPage?: boolean;
      baseHistory?: ChatMessage[];
      explicitPage?: PageContext | null;
    }) => {
      const curSettings = settingsRef.current;
      const profileBase =
        curSettings.profiles.find((p) => p.id === curSettings.activeProfileId) ||
        curSettings.profiles[0];

      if (!isProfileConfigured(profileBase)) {
        setSettingsTab('providers');
        setSettingsOpen(true);
        pushToast(
          'info',
          t('请先配置模型与 API Key', 'Configure a model & API Key first'),
          t(
            '支持 OpenAI、Anthropic 与 Gemini 协议',
            'Supports OpenAI, Anthropic & Gemini protocols',
          ),
        );
        return;
      }

      abortActiveStream();

      const page = opts.explicitPage !== undefined ? opts.explicitPage : pageRef.current;
      const curExtraPages = extraPagesRef.current;
      const activeSources = buildSessionSourcePages(page, curExtraPages);
      const isMultiTabMode = curExtraPages.length > 0 && activeSources.length > 1;
      const effectiveSinglePage =
        !isMultiTabMode && curExtraPages.length > 0 && (!page || page.restricted)
          ? activeSources[0] ?? page
          : page;
      const override = paramsOverrideRef.current;
      const effectiveProfile: ProviderProfile = {
        ...profileBase,
        temperature: override.temperature ?? profileBase.temperature,
        maxTokens: override.maxTokens ?? profileBase.maxTokens,
        thinkingEnabled: override.thinkingEnabled ?? profileBase.thinkingEnabled,
      };

      const history = opts.baseHistory ?? messagesRef.current;
      setPendingProtocolSwitch(null);
      if (history.length === 0 || !sessionProtocolRef.current) {
        setSessionProtocol(effectiveProfile.protocol);
        sessionProtocolRef.current = effectiveProfile.protocol;
      }
      if (history.length === 0) {
        sessionOverrideSystemRef.current = opts.overrideSystem;
        sessionEmbeddedContentRef.current = Boolean(opts.embeddedContent);
      } else {
        if (opts.overrideSystem !== undefined) {
          sessionOverrideSystemRef.current = opts.overrideSystem;
        }
        if (opts.embeddedContent !== undefined) {
          sessionEmbeddedContentRef.current = opts.embeddedContent;
        }
      }
      const effectiveOverrideSystem = opts.overrideSystem ?? sessionOverrideSystemRef.current;
      const cleanHistory = cleanHistoryForRequest(history);
      // The turn that carries the page text is not sent when its answer was stopped or failed;
      // the page then has to go into the system prompt
      const pageCarrierId = opts.embedsPage
        ? undefined
        : findPageCarrier(history, cleanHistory, sessionEmbeddedContentRef.current)?.id;
      const isPageInMessages = Boolean(opts.embedsPage || pageCarrierId);

      // Multi-tab mode defaults to text-only extraction to keep multimodal payload size under control
      const pageImageList =
        !isMultiTabMode && effectiveSinglePage && !effectiveSinglePage.restricted
          ? effectiveSinglePage.images || []
          : [];
      const isImageHeavyPage =
        pageImageList.length > 0 && (effectiveSinglePage?.charCount || 0) < 1500;
      const asksAboutVisual =
        /(图|截|画|照片|海报|表格|图表|看下|上面|image|img|pic|picture|screenshot|chart|photo|diagram|visual)/i.test(
          splitQuote(opts.userContent).question,
        );
      // Anchor page images to the first user message that carried them so multi-turn
      // requests keep a byte-identical multimodal prefix and hit provider prompt caches.
      const anchoredHistoryMsg = cleanHistory.find((m) => m.role === 'user' && m.hasPageImages);
      const shouldAnchorImagesOnCurrentTurn =
        !anchoredHistoryMsg &&
        pageImageList.length > 0 &&
        (history.length === 0 || Boolean(opts.hiddenUser) || isImageHeavyPage || asksAboutVisual);
      const shouldLoadPageImages =
        pageImageList.length > 0 &&
        (Boolean(anchoredHistoryMsg) || shouldAnchorImagesOnCurrentTurn);
      const maxImagesToAttach = isImageHeavyPage ? 6 : 4;

      const now = Date.now();
      const userMsg: ChatMessage = {
        id: `user-${now}`,
        role: 'user',
        content: opts.userContent,
        hidden: opts.hiddenUser,
        embedsPage: opts.embedsPage || undefined,
        hasPageImages: shouldAnchorImagesOnCurrentTurn ? true : undefined,
        displayPromptId: opts.displayPromptId,
        displayPromptName: opts.displayPromptName,
        displayPromptBuiltin: opts.displayPromptBuiltin,
        status: 'done',
        createdAt: now,
      };

      const assistantId = `assistant-${now + 1}`;
      const requestId = `req-${now}-${Math.random().toString(36).slice(2, 7)}`;

      const effectiveIntelligentUI =
        override.intelligentUIEnabled ?? curSettings.intelligentUIEnabled;
      const effectiveWebSearchEnabled =
        override.webSearchEnabled ?? curSettings.webSearch.enabled;
      const searchRoute = resolveWebSearchRoute(curSettings.webSearch, effectiveProfile);
      const llmWebSearchConfig = (() => {
        if (!effectiveWebSearchEnabled || searchRoute.mode === 'unconfigured') {
          return undefined;
        }
        const exaKey = curSettings.webSearch.exaApiKey.trim();
        const tavilyKey = curSettings.webSearch.tavilyApiKey.trim();
        if (searchRoute.mode === 'native') {
          const nativeFallbacks: Array<{ engine: 'exa' | 'tavily' | 'bing'; apiKey?: string }> = [];
          if (exaKey) nativeFallbacks.push({ engine: 'exa', apiKey: exaKey });
          if (tavilyKey) nativeFallbacks.push({ engine: 'tavily', apiKey: tavilyKey });
          if (!exaKey) nativeFallbacks.push({ engine: 'exa', apiKey: '' });
          nativeFallbacks.push({ engine: 'bing', apiKey: '' });
          return {
            enabled: true,
            native: true,
            fallbackEngines: nativeFallbacks,
            maxResults: curSettings.webSearch.maxResults || 5,
          };
        }
        const fallbackEngines: Array<{ engine: 'exa' | 'tavily' | 'bing'; apiKey?: string }> = [];
        if (curSettings.webSearch.provider === 'auto') {
          if (searchRoute.mode === 'exa') {
            if (tavilyKey) fallbackEngines.push({ engine: 'tavily', apiKey: tavilyKey });
            if (exaKey) fallbackEngines.push({ engine: 'exa', apiKey: '' });
          } else if (searchRoute.mode === 'tavily') {
            fallbackEngines.push({ engine: 'exa', apiKey: exaKey });
          }
          fallbackEngines.push({ engine: 'bing', apiKey: '' });
        }
        return {
          enabled: true,
          native: false,
          toolEngine: searchRoute.mode,
          toolApiKey: searchRoute.mode === 'exa' ? exaKey : tavilyKey,
          ...(fallbackEngines.length > 0 ? { fallbackEngines } : {}),
          maxResults: curSettings.webSearch.maxResults || 5,
        };
      })();

      const hasPageBodyText = activeSources.some((s) => s.content.trim().length > 0);
      const hasPageContext = isMultiTabMode
        ? hasPageBodyText
        : Boolean(hasPageBodyText || pageImageList.length > 0);
      const contextDetailParts: string[] = [];
      if (isMultiTabMode) {
        const totalChars = activeSources.reduce((acc, s) => acc + s.charCount, 0);
        const totalParas = activeSources.reduce((acc, s) => acc + s.paragraphs.length, 0);
        contextDetailParts.push(
          localeRef.current === 'zh-CN'
            ? `${activeSources.length} 个标签 · ${totalParas} 段 · ${totalChars} 字`
            : `${activeSources.length} tabs · ${totalParas} ¶ · ${totalChars} chars`,
        );
      } else if (effectiveSinglePage && hasPageBodyText) {
        contextDetailParts.push(
          localeRef.current === 'zh-CN'
            ? `${effectiveSinglePage.paragraphs.length} 段 · ${effectiveSinglePage.charCount} 字`
            : `${effectiveSinglePage.paragraphs.length} ¶ · ${effectiveSinglePage.charCount} chars`,
        );
      }
      if (pageImageList.length > 0) {
        contextDetailParts.push(
          localeRef.current === 'zh-CN'
            ? `${pageImageList.length} 图`
            : `${pageImageList.length} imgs`,
        );
      }

      const steps = [
        ...(hasPageContext && (effectiveSinglePage || isMultiTabMode)
          ? [
              {
                id: 'step-context',
                label: isMultiTabMode
                  ? t('已加载多标签页正文', 'Multi-tab context loaded')
                  : effectiveSinglePage?.contentType === 'video'
                    ? t('已加载视频字幕', 'Video transcript loaded')
                    : t('已加载网页正文', 'Page content loaded'),
                detail: contextDetailParts.join(' · '),
                status: 'done' as const,
              },
            ]
          : []),
        ...(shouldAnchorImagesOnCurrentTurn
          ? [
              {
                id: 'step-images',
                label: t('加载正文图片', 'Loading page images'),
                detail:
                  localeRef.current === 'zh-CN'
                    ? `准备 ${Math.min(pageImageList.length, maxImagesToAttach)} 张图片用于多模态理解`
                    : `Preparing ${Math.min(pageImageList.length, maxImagesToAttach)} images for vision`,
                status: 'running' as const,
              },
            ]
          : []),
        {
          id: 'step-llm',
          label:
            localeRef.current === 'zh-CN'
              ? `请求 ${PROTOCOL_META[effectiveProfile.protocol].shortLabel}`
              : `Calling ${PROTOCOL_META[effectiveProfile.protocol].shortLabel}`,
          detail: effectiveProfile.model,
          status: 'running' as const,
        },
      ];

      const assistantMsg: ChatMessage = {
        id: assistantId,
        role: 'assistant',
        content: '',
        thinking: '',
        steps,
        status: 'streaming',
        createdAt: Date.now(),
        modelLabel: effectiveProfile.model,
      };

      const nextMessages = [...history, userMsg, assistantMsg];
      setMessages(nextMessages);
      beginRequest(requestId, assistantId);

      // Load & compress page images (cached per page URL + count) when multimodal context is needed
      let attachedImages: LLMImageAttachment[] = [];
      if (shouldLoadPageImages && page) {
        // Key on the actual image URLs: same page URL with a changed image set must not reuse stale attachments
        const imgCacheKey = `${normalizeComparableUrl(page.url)}::${maxImagesToAttach}::${pageImageList
          .slice(0, maxImagesToAttach)
          .map((img) => img.url)
          .join('|')}`;
        const cachedImgs = pageImagesCacheRef.current.get(imgCacheKey);
        if (cachedImgs) {
          attachedImages = cachedImgs;
        } else {
          let imgRes: { ok?: boolean; attachments?: LLMImageAttachment[] } | undefined;
          let pageOrigin: string | undefined;
          try {
            pageOrigin = new URL(page.url).origin;
          } catch {
            pageOrigin = undefined;
          }
          try {
            imgRes = (await chrome.runtime.sendMessage({
              type: 'ZEPHYR_FETCH_PAGE_IMAGES',
              images: pageImageList,
              maxCount: maxImagesToAttach,
              pageOrigin,
            })) as { ok?: boolean; attachments?: LLMImageAttachment[] } | undefined;
          } catch {
            imgRes = undefined;
          }
          if (imgRes?.ok && Array.isArray(imgRes.attachments)) {
            attachedImages = imgRes.attachments;
          } else {
            const { preparePageImageAttachments } = await import('../../src/lib/imageFetch');
            attachedImages = await preparePageImageAttachments(
              pageImageList,
              maxImagesToAttach,
              pageOrigin,
            );
          }
          if (attachedImages.length > 0) {
            if (pageImagesCacheRef.current.size >= 8) {
              const oldestKey = pageImagesCacheRef.current.keys().next().value;
              if (oldestKey) pageImagesCacheRef.current.delete(oldestKey);
            }
            pageImagesCacheRef.current.set(imgCacheKey, attachedImages);
          }
        }

        if (!isRequestActive(requestId)) {
          return;
        }

        if (shouldAnchorImagesOnCurrentTurn) {
          setMessages((prev) =>
            prev.map((m) => {
              if (m.id === userMsg.id && attachedImages.length === 0) {
                return { ...m, hasPageImages: undefined };
              }
              if (m.id !== assistantId) return m;
              return {
                ...m,
                steps: m.steps?.map((s) =>
                  s.id === 'step-images'
                    ? {
                        ...s,
                        status: 'done' as const,
                        detail:
                          attachedImages.length > 0
                            ? localeRef.current === 'zh-CN'
                              ? `已载入 ${attachedImages.length} 张图片`
                              : `Loaded ${attachedImages.length} images`
                            : t(
                                '未能读取到可用图片，仅按文本继续',
                                'No readable images; continuing with text',
                              ),
                      }
                    : s,
                ),
              };
            }),
          );
        }
      }

      let requestPage = page;
      if (page && opts.explicitPage === undefined && !opts.embedsPage && history.length > 0) {
        requestPage = await readNewText(page);
        if (!isRequestActive(requestId)) return;
      }

      const imageAnchorId = anchoredHistoryMsg?.id ?? (shouldAnchorImagesOnCurrentTurn ? userMsg.id : undefined);

      // Keep systemPrompt & tool schema byte-identical across turns
      // so OpenAI / DeepSeek / Gemini / Claude prompt prefix caching hits reliably.
      const systemPrompt = buildSystemPromptWithContext(
        effectiveOverrideSystem || curSettings.globalSystemPrompt,
        requestPage,
        curSettings.summaryLanguage,
        !isPageInMessages || Boolean(requestPage?.paragraphs.some((p) => p.added)),
        effectiveIntelligentUI,
        Boolean(llmWebSearchConfig),
        curSettings.videoKeyframesEnabled,
        curExtraPages,
        curSettings.contextMaxChars,
      );

      const contextWindow =
        effectiveProfile.contextWindow && effectiveProfile.contextWindow >= 4096
          ? effectiveProfile.contextWindow
          : inferModelContextWindow(
              effectiveProfile.model,
              effectiveProfile.protocol,
              effectiveProfile.availableModels,
            );
      const historyBudget =
        Math.floor(contextWindow * 0.9) -
        effectiveProfile.maxTokens -
        estimateTokens(systemPrompt) -
        estimateTokens(userMsg.content) -
        attachedImages.length * 1500;
      const droppedTurns = trimHistoryToBudget(cleanHistory, historyBudget, [
        imageAnchorId,
        // Templates with embedded page content carry the page in the first user turn — never drop it
        pageCarrierId,
      ]);
      if (droppedTurns > 0) {
        const notice =
          localeRef.current === 'zh-CN'
            ? `对话已超出上下文窗口，本轮省略了最早的 ${droppedTurns} 轮问答`
            : `Conversation exceeded the context window; omitted the ${droppedTurns} oldest turn(s)`;
        setMessages((prev) =>
          prev.map((m) => (m.id === assistantId ? { ...m, notices: [...(m.notices || []), notice] } : m)),
        );
      }

      // Attach only user-modified interactive view state belonging to active history messages
      // (ignores regenerated/replaced turns, keeps user bubble clean & preserves prompt prefix caching).
      let requestUserMsg = userMsg;
      if (!opts.hiddenUser && iuiViewStateRef.current.size > 0) {
        const activeMessageIds = new Set(cleanHistory.map((m) => m.id));
        const recentEntries = Array.from(iuiViewStateRef.current.values())
          .filter((e) => activeMessageIds.has(e.messageId))
          .sort((a, b) => b.updatedAt - a.updatedAt)
          .slice(0, 5);
        if (recentEntries.length > 0) {
          const stateHeader =
            localeRef.current === 'zh-CN'
              ? '[用户当前在交互视图中的选择状态]'
              : '[User current interactive view state]';
          const stateLines = recentEntries.map((e) => `- ${e.widgetTitle}：${e.summary}`);
          requestUserMsg = {
            ...userMsg,
            content: `${stateHeader}\n${stateLines.join('\n')}\n\n${userMsg.content}`,
          };
        }
      }

      sendStreamRequest(
        {
          requestId,
          profile: effectiveProfile,
          systemPrompt,
          messages: toLLMMessages([...cleanHistory, requestUserMsg], imageAnchorId, attachedImages),
          webSearch: llmWebSearchConfig,
        },
        assistantId,
      );
    },
    [abortActiveStream, beginRequest, isRequestActive, pushToast, readNewText, sendStreamRequest],
  );

  const runPromptTemplate = useCallback(
    (template: PromptTemplate, explicitPage?: PageContext | null, replaceHistory = false) => {
      const page = explicitPage !== undefined ? explicitPage : pageRef.current;
      const curSettings = settingsRef.current;
      const { prompt, embeddedContent } = renderPromptTemplate(
        template,
        page,
        curSettings.summaryLanguage,
        extraPagesRef.current,
        curSettings.contextMaxChars,
      );
      runChatTurn({
        userContent: prompt,
        hiddenUser: true,
        displayPromptId: template.id,
        displayPromptName: template.name,
        displayPromptBuiltin: template.isBuiltin,
        overrideSystem: template.overrideSystem,
        embeddedContent,
        embedsPage: embeddedContent,
        baseHistory: replaceHistory ? [] : messagesRef.current,
        explicitPage: page,
      });
    },
    [runChatTurn],
  );

  /** Read again until two reads in a row agree; gives up after about 4.5 s. Null when superseded. */
  const waitForSettledPage = useCallback(
    async (
      first: PageContext,
      isUnfinished: (page: PageContext) => boolean,
      isCurrent: () => boolean,
    ): Promise<PageContext | null> => {
      let page = first;
      for (const delay of PAGE_SETTLE_DELAYS_MS) {
        await new Promise((resolve) => window.setTimeout(resolve, delay));
        if (!isCurrent()) return null;
        const next = await readTabPage(first.tabId);
        if (!isCurrent()) return null;
        if (!next || next.restricted) return page;
        const agrees =
          !isUnfinished(page) &&
          !isUnfinished(next) &&
          page.fingerprint?.marks === next.fingerprint?.marks;
        page = next;
        if (agrees) break;
      }
      return page;
    },
    [readTabPage],
  );

  const rememberTabRead = useCallback((page: PageContext) => {
    tabReadsRef.current.set(page.tabId, {
      urlKey: normalizeComparableUrl(page.url),
      documentTime: page.documentTime,
      documentLoaded: page.documentLoaded,
      fingerprint: page.fingerprint,
    });
  }, []);

  /** Use `page` for the chat; `latest` is the page as it was just read. */
  const applyChatPage = useCallback((page: PageContext, latest: PageContext, outdated: boolean) => {
    setPageContext(page);
    pageRef.current = page;
    latestPageRef.current = page === latest ? null : latest;
    setPageUpdate(outdated ? (latest.fingerprint ?? null) : null);
  }, []);

  // A new chat starts from the page as it is now, not from the version the cleared chat was using
  useEffect(() => {
    const latest = latestPageRef.current;
    if (messages.length > 0 || !latest || viewingHistoryRef.current) return;
    applyChatPage(latest, latest, false);
  }, [applyChatPage, messages.length]);

  const resetChat = useCallback(() => {
    setMessages([]);
    setParamsOverride({});
    paramsOverrideRef.current = {};
    setSessionProtocol(null);
    sessionProtocolRef.current = null;
    sessionOverrideSystemRef.current = undefined;
    sessionEmbeddedContentRef.current = false;
    setSessionTelegraph(undefined);
    sessionTelegraphRef.current = undefined;
    setPendingProtocolSwitch(null);
  }, []);

  const runDefaultSummary = useCallback(
    (page: PageContext) => {
      const { customPrompts, defaultSummaryPromptId } = settingsRef.current;
      const template =
        getAllPrompts(customPrompts).find((p) => p.id === defaultSummaryPromptId) ||
        BUILTIN_PROMPTS[0];
      runPromptTemplate(template, page, true);
    },
    [runPromptTemplate],
  );

  const extractAndSyncTab = useCallback(
    async (request?: {
      tabId?: number;
      forceSummarize?: boolean;
      ignoreCache?: boolean;
      preserveExtraPages?: boolean;
      /** The panel was opened to ask something else */
      skipAutoSummary?: boolean;
    }) => {
      const seq = ++extractSeqRef.current;
      const isCurrent = () => seq === extractSeqRef.current;
      const opts =
        request?.tabId !== undefined && request.tabId === forcedTabRef.current
          ? { ...request, forceSummarize: true }
          : request;
      forcedTabRef.current = (opts?.forceSummarize && opts.tabId) || null;
      flushAbortedSessionBeforeSwitch();
      switchingRef.current = true;
      const shouldPreserveExtras =
        Boolean(opts?.preserveExtraPages) &&
        !viewingHistoryRef.current &&
        extraPagesRef.current.length > 0;
      const prevExtraPages = shouldPreserveExtras ? extraPagesRef.current : [];
      // A refreshed multi-tab chat gets a new key, so the old one stays in history
      const prevMultiKey =
        shouldPreserveExtras && messagesRef.current.length === 0
          ? multiTabSessionKeyRef.current
          : null;
      const prevPageNormUrl =
        shouldPreserveExtras && pageRef.current?.url
          ? normalizeComparableUrl(pageRef.current.url)
          : '';
      setExtracting(true);
      setPendingTab(null);
      setPageUpdate(null);
      setViewingHistory(null);
      viewingHistoryRef.current = null;
      if (!shouldPreserveExtras) {
        setExtraPages([]);
        extraPagesRef.current = [];
        multiTabSessionKeyRef.current = null;
      }
      try {
        const firstRead = await readTabPage(opts?.tabId);
        if (!isCurrent()) return;

        if (!firstRead) {
          const manageAddr = getExtensionsManageAddress();
          throw new Error(
            t(
              `后台服务暂未响应，请在扩展管理页（${manageAddr}）刷新 Cirrel 后重试`,
              `Background service did not respond. Reload Cirrel in ${manageAddr} and retry.`,
            ),
          );
        }

        let extracted: PageContext = firstRead;
        const previousRead = tabReadsRef.current.get(extracted.tabId);
        const isLeftover = (page: PageContext) =>
          isLeftoverText(previousRead, page, normalizeComparableUrl(page.url));
        if (isLeftover(extracted)) {
          const settled = await waitForSettledPage(extracted, isLeftover, isCurrent);
          if (!settled) return;
          extracted = settled;
        }
        const isTextReliable = !isLeftover(extracted);
        rememberTabRead(extracted);

        liveTabRef.current = { tabId: extracted.tabId, url: extracted.url };
        setLiveTabUrl(extracted.url);
        applyChatPage(extracted, extracted, false);

        const extractedNormUrl = normalizeComparableUrl(extracted.url);
        const keepExtrasOnSamePage =
          shouldPreserveExtras && (!prevPageNormUrl || extractedNormUrl === prevPageNormUrl);
        if (keepExtrasOnSamePage) {
          const dedupedExtras = prevExtraPages.filter(
            (p) => p.tabId !== extracted.tabId && normalizeComparableUrl(p.url) !== extractedNormUrl,
          );
          setExtraPages(dedupedExtras);
          extraPagesRef.current = dedupedExtras;
          const nextMultiKey =
            dedupedExtras.length > 0 ? prevMultiKey || makeMultiTabSessionKey() : null;
          multiTabSessionKeyRef.current = nextMultiKey;
          activeSessionKeyRef.current = nextMultiKey || makeSessionKey(extracted.url);
        } else {
          if (shouldPreserveExtras) {
            setExtraPages([]);
            extraPagesRef.current = [];
            multiTabSessionKeyRef.current = null;
          }
          activeSessionKeyRef.current = makeSessionKey(extracted.url);
        }

        const key = makeSessionKey(extracted.url);

        if (!opts?.ignoreCache) {
          const cached = await loadSession(key).catch(() => undefined);
          if (seq !== extractSeqRef.current) return;
          if (cached && hasPersistableMessages(cached.messages) && !opts?.forceSummarize) {
            const savedPage = cached.pageContext;
            if (savedPage && isTextReliable && isPageOutdated(savedPage, extracted)) {
              // Text that is still arriving also looks like a change
              const settled = await waitForSettledPage(
                extracted,
                (page) => isStillLoading(savedPage, page),
                isCurrent,
              );
              if (!settled) return;
              if (makeSessionKey(settled.url) === key) {
                extracted = settled;
                rememberTabRead(extracted);
              }
            }
            const restored = savedPage
              ? reconcilePage(savedPage, extracted, isTextReliable)
              : { page: extracted, outdated: false, citationsStale: false };
            const restoredMessages = restored.citationsStale
              ? markCitationsStale(cached.messages)
              : cached.messages;
            applyChatPage(restored.page, extracted, restored.outdated);
            setMessages(restoredMessages);
            const cachedOverride = cached.paramsOverride || {};
            setParamsOverride(cachedOverride);
            paramsOverrideRef.current = cachedOverride;
            const cachedProto = cached.sessionProtocol ?? null;
            setSessionProtocol(cachedProto);
            sessionProtocolRef.current = cachedProto;
            sessionOverrideSystemRef.current = cached.overrideSystem;
            sessionEmbeddedContentRef.current = Boolean(cached.embeddedContent);
            setSessionTelegraph(cached.telegraph);
            sessionTelegraphRef.current = cached.telegraph;
            setPendingProtocolSwitch(null);

            const isRestoredAcrossSession =
              (typeof cached.tabId === 'number' && cached.tabId !== extracted.tabId) ||
              Boolean(cached.contextStripped) ||
              Date.now() - (cached.updatedAt || 0) > 5 * 60 * 1000;

            // Refresh the stored record with the page text now in use while preserving original updatedAt
            // so simply revisiting an older page does not bump it to "Today / Just now".
            if (
              !extracted.restricted &&
              (cached.contextStripped ||
                cached.tabId !== extracted.tabId ||
                restored.citationsStale)
            ) {
              saveSession(
                {
                  ...cached,
                  key,
                  tabId: extracted.tabId,
                  url: extracted.url,
                  title: extracted.title || cached.title,
                  favIconUrl: extracted.favIconUrl || cached.favIconUrl,
                  pageContext: restored.page,
                  messages: restoredMessages,
                  contextStripped: undefined,
                  updatedAt: cached.updatedAt || Date.now(),
                },
                { preserveUpdatedAt: true },
              ).catch(() => {});
            }

            if (isRestoredAcrossSession && !restored.outdated) {
              pushToast(
                'info',
                t('已恢复该网页的历史对话', 'Restored previous chat for this page'),
                t('重新总结：在「…」里清空，或按快捷键', 'To redo it, clear the chat in the … menu'),
              );
            }
            return;
          }
        }

        // Summarizing again keeps the old chat as a history record of its own
        if (activeSessionKeyRef.current === key && (opts?.ignoreCache || opts?.forceSummarize)) {
          await archiveSession(key).catch(() => {});
        }
        if (!isCurrent()) return;
        resetChat();
        switchingRef.current = false;

        const latestSettings = settingsRef.current;
        const profile =
          latestSettings.profiles.find((p) => p.id === latestSettings.activeProfileId) ||
          latestSettings.profiles[0];

        const isVideoWithoutCaptions =
          extracted.contentType === 'video' &&
          (extracted.video?.subtitleSource === 'description' ||
            extracted.video?.subtitleSource === 'none');

        const hasReadablePayload =
          extracted.charCount > 0 || (extracted.images && extracted.images.length > 0);
        const shouldAutoSummarize =
          !extracted.restricted &&
          hasReadablePayload &&
          isProfileConfigured(profile) &&
          (opts?.forceSummarize ||
            (latestSettings.autoSummarizeOnOpen &&
              !opts?.skipAutoSummary &&
              !isVideoWithoutCaptions &&
              isTextReliable));

        if (shouldAutoSummarize) {
          runDefaultSummary(extracted);
        }
      } catch (err) {
        if (seq !== extractSeqRef.current) return;
        pushToast(
          'error',
          t('提取网页失败', 'Failed to extract page'),
          err instanceof Error ? err.message : String(err),
        );
      } finally {
        if (seq === extractSeqRef.current) {
          setExtracting(false);
          switchingRef.current = false;
          forcedTabRef.current = null;
        }
      }
    },
    [
      applyChatPage,
      flushAbortedSessionBeforeSwitch,
      pushToast,
      readTabPage,
      rememberTabRead,
      resetChat,
      runDefaultSummary,
      waitForSettledPage,
    ],
  );

  /** Start a chat about the part picked on the page: summarize it, or answer `question` */
  const openPart = useCallback(
    async (tabId: number, question?: string) => {
      const seq = ++extractSeqRef.current;
      forcedTabRef.current = null;
      setPickingTabId(null);
      setExtracting(true);
      const part = (await chrome.runtime
        .sendMessage({
          type: 'ZEPHYR_EXTRACT_PART',
          tabId,
          maxChars: settingsRef.current.contextMaxChars,
        })
        .catch(() => undefined)) as PageContext | undefined;
      if (seq !== extractSeqRef.current) return;
      setExtracting(false);
      if (!part?.charCount) {
        pushToast(
          'info',
          t('没有读到选中的内容', 'Could not read the selected part'),
          t('网页可能已经更新，请重新选择', 'The page may have changed. Select it again.'),
        );
        // The panel was still reading the page when this was asked for
        if (switchingRef.current || !pageRef.current) {
          await extractAndSyncTab({ tabId, skipAutoSummary: true });
        }
        return;
      }
      flushAbortedSessionBeforeSwitch();
      const page: PageContext = { ...part, partKey: makePartSessionKey() };
      setPendingTab(null);
      setQuote(null);
      setViewingHistory(null);
      viewingHistoryRef.current = null;
      setExtraPages([]);
      extraPagesRef.current = [];
      multiTabSessionKeyRef.current = null;
      liveTabRef.current = { tabId, url: page.url };
      setLiveTabUrl(page.url);
      resetChat();
      messagesRef.current = [];
      applyChatPage(page, page, false);
      activeSessionKeyRef.current = pageSessionKey(page);
      switchingRef.current = false;
      if (question) {
        void runChatTurn({ userContent: question, baseHistory: [], explicitPage: page });
      } else {
        runDefaultSummary(page);
      }
    },
    [
      applyChatPage,
      extractAndSyncTab,
      flushAbortedSessionBeforeSwitch,
      pushToast,
      resetChat,
      runChatTurn,
      runDefaultSummary,
      t,
    ],
  );

  const summarizePart = useCallback(
    async (command: AskSelectionCommand) => {
      // A panel that has just opened can get the same command twice
      if (lastAskRef.current === command.timestamp) return;
      lastAskRef.current = command.timestamp;
      await openPart(command.tabId);
    },
    [openPart],
  );

  /** The tab finished loading the page the chat is about: if it was reloaded, read it again. */
  const syncReloadedPage = useCallback(
    async (tabId: number) => {
      const page = pageRef.current;
      const read = tabReadsRef.current.get(tabId);
      if (
        !page ||
        !read ||
        page.partKey ||
        page.contentType === 'video' ||
        extraPagesRef.current.length > 0 ||
        isRestrictedUrl(page.url)
      ) {
        return;
      }
      const seq = extractSeqRef.current;
      const isCurrent = () =>
        seq === extractSeqRef.current &&
        pageRef.current === page &&
        !viewingHistoryRef.current &&
        extraPagesRef.current.length === 0;

      // Scrolling a forum thread changes its address too, so make sure this is a new document
      const doc = (await chrome.tabs
        .sendMessage(tabId, { type: 'ZEPHYR_DOCUMENT_TIME' })
        .catch(() => undefined)) as { documentTime?: number } | undefined;
      if (!isCurrent() || typeof doc?.documentTime !== 'number') return;
      if (doc.documentTime === read.documentTime && read.documentLoaded !== false) return;

      if (messagesRef.current.length === 0 && (page.restricted || page.charCount === 0)) {
        extractAndSyncTab({ tabId });
        return;
      }

      let fresh = (await readTabPage(tabId)) ?? null;
      if (!isCurrent() || !fresh) return;
      if (isStillLoading(page, fresh) || isPageOutdated(page, fresh)) {
        fresh = await waitForSettledPage(fresh, (p) => isStillLoading(page, p), isCurrent);
      }
      if (
        !fresh ||
        fresh.restricted ||
        isStillLoading(page, fresh) ||
        normalizeComparableUrl(fresh.url) !== normalizeComparableUrl(page.url)
      ) {
        return;
      }
      rememberTabRead(fresh);
      if (messagesRef.current.length === 0) {
        applyChatPage(fresh, fresh, false);
        return;
      }
      const reconciled = reconcilePage(page, fresh);
      applyChatPage(reconciled.page, fresh, reconciled.outdated);
      if (reconciled.citationsStale) setMessages((prev) => markCitationsStale(prev));
    },
    [applyChatPage, extractAndSyncTab, readTabPage, rememberTabRead, waitForSettledPage],
  );

  const isPageInChat = useCallback(
    (tabId: number, url: string) =>
      !viewingHistoryRef.current &&
      [pageRef.current, ...extraPagesRef.current].some(
        (p) => p?.tabId === tabId && normalizeComparableUrl(p.url) === normalizeComparableUrl(url),
      ),
    [],
  );

  /** "Ask more" on the page: show the chat of that page with the selected text quoted */
  const askAboutSelection = useCallback(
    async (command: AskSelectionCommand) => {
      // A panel that has just opened can get the same command twice
      if (lastAskRef.current === command.timestamp) return;
      lastAskRef.current = command.timestamp;
      const { text, tabId, url } = command;
      setQuote({ text, chars: text.length, tabId, url });
      if (!isPageInChat(command.tabId, command.url)) {
        await extractAndSyncTab({ tabId: command.tabId, skipAutoSummary: true });
      }
      // The input is disabled until the page has been read
      window.setTimeout(() => inputRef.current?.focus(), 60);
    },
    [extractAndSyncTab, isPageInChat],
  );

  // Initial load: verify floating launch token (prevent third-party iframe abuse), load settings & tab context
  useEffect(() => {
    let mounted = true;
    let unsub: (() => void) | null = null;

    (async () => {
      const allowed = await verifyFloatingLaunchToken();
      if (!mounted || !allowed) return;

      const loaded = await loadSettings();
      if (!mounted) return;
      setSettings(loaded);
      settingsRef.current = loaded;
      setSettingsLoaded(true);

      let forceSummarize = false;
      let command: (AskSelectionCommand & { type?: string }) | undefined;
      let targetTabId: number | undefined = pinnedTabId;
      try {
        let pending: ({ type?: string } & Partial<AskSelectionCommand>) | undefined;
        if (chrome.storage?.session?.get) {
          const sessionData = await chrome.storage.session.get('zephyr:pendingCommand');
          pending = sessionData?.['zephyr:pendingCommand'] as typeof pending;
          if (
            !pending ||
            !['SUMMARIZE', 'ASK_SELECTION', 'SUMMARIZE_PART'].includes(pending.type ?? '') ||
            Date.now() - (pending.timestamp || 0) >= 6000 ||
            (pinnedTabId && pending.tabId && pending.tabId !== pinnedTabId)
          ) {
            pending = undefined;
          } else {
            await chrome.storage.session.remove('zephyr:pendingCommand');
          }
        } else {
          const res = (await chrome.runtime.sendMessage({
            type: 'ZEPHYR_CONSUME_PENDING_COMMAND',
            tabId: pinnedTabId,
          })) as { ok?: boolean; pending?: typeof pending | null } | undefined;
          pending = res?.pending ?? undefined;
        }
        if (pending) {
          targetTabId = pinnedTabId ?? pending.tabId;
          if (pending.type === 'SUMMARIZE') forceSummarize = true;
          else command = pending as AskSelectionCommand;
        }
      } catch {
        // ignore
      }

      unsub = subscribeSettings((next) => {
        setSettings(next);
      });

      if (command) {
        await (command.type === 'SUMMARIZE_PART' ? summarizePart : askAboutSelection)(command);
        return;
      }
      await extractAndSyncTab({ tabId: targetTabId, forceSummarize });
    })();

    return () => {
      mounted = false;
      unsub?.();
    };
  }, [askAboutSelection, extractAndSyncTab, pinnedTabId, summarizePart, verifyFloatingLaunchToken]);

  /** Each browser window has a side panel of its own, but all of them receive every tab event */
  const isOwnWindow = useCallback(
    (windowId?: number) =>
      windowId === undefined ||
      currentWindowIdRef.current === undefined ||
      windowId === currentWindowIdRef.current,
    [currentWindowIdRef],
  );

  // Listen to shortcut command while side panel or floating window is already open
  useEffect(() => {
    const onMessage = (
      message: {
        type?: string;
        tabId?: number;
        windowId?: number;
        text?: string;
        chars?: number;
      },
      sender: chrome.runtime.MessageSender,
      sendResponse: (response: unknown) => void,
    ) => {
      if (message?.type === 'ZEPHYR_SELECTION') {
        // No answer means this panel shows another page; the selection then gets a button on the page
        const { id, url } = sender.tab ?? {};
        if (isFloatingMode || !id || !url || !isPageInChat(id, url)) return;
        const { text } = message;
        if (text) setQuote({ text, chars: message.chars ?? text.length, tabId: id, url });
        // Deselecting takes the quote away unless a question about it is being written
        else if (!inputRef.current?.value.trim()) setQuote(null);
        sendResponse({ ok: true });
        return;
      }
      if (message?.type === 'ZEPHYR_PICK_ENDED') {
        setPickingTabId((tabId) => (tabId === sender.tab?.id ? null : tabId));
        return;
      }
      if (
        message?.type === 'ZEPHYR_COMMAND_ASK_SELECTION' ||
        message?.type === 'ZEPHYR_COMMAND_SUMMARIZE_PART'
      ) {
        if (pinnedTabId ? message.tabId !== pinnedTabId : !isOwnWindow(message.windowId)) return;
        chrome.storage.session?.remove('zephyr:pendingCommand').catch(() => {});
        const isPart = message.type === 'ZEPHYR_COMMAND_SUMMARIZE_PART';
        void (isPart ? summarizePart : askAboutSelection)(message as AskSelectionCommand);
        return;
      }
      if (message?.type === 'ZEPHYR_COMMAND_SUMMARIZE') {
        if (pinnedTabId && message.tabId && message.tabId !== pinnedTabId) return;
        if (!pinnedTabId && !isOwnWindow(message.windowId)) return;
        chrome.storage.session?.remove('zephyr:pendingCommand').catch(() => {});
        extractAndSyncTab({
          tabId: pinnedTabId ?? message.tabId,
          forceSummarize: true,
          ignoreCache: true,
        });
      }
    };
    chrome.runtime.onMessage.addListener(onMessage);
    return () => chrome.runtime.onMessage.removeListener(onMessage);
  }, [
    askAboutSelection,
    extractAndSyncTab,
    isFloatingMode,
    isOwnWindow,
    isPageInChat,
    pinnedTabId,
    summarizePart,
  ]);

  const sendPickStep = useCallback(
    (tabId: number, step: 'start' | 'larger' | 'smaller' | 'stop') =>
      chrome.runtime
        .sendMessage({ type: 'ZEPHYR_PICK_PART', tabId, step })
        .then((res?: { ok?: boolean }) => Boolean(res?.ok))
        .catch(() => false),
    [],
  );

  const handlePickPart = useCallback(async () => {
    const tabId = pinnedTabId ?? liveTabRef.current?.tabId;
    if (tabId === undefined) return;
    setPickingTabId(tabId);
    if (await sendPickStep(tabId, 'start')) return;
    setPickingTabId(null);
    pushToast('info', t('这个网页不能选择区域', 'Parts of this page cannot be picked'));
  }, [pinnedTabId, pushToast, sendPickStep, t]);

  // The keys go to the panel until the page is clicked
  useEffect(() => {
    if (pickingTabId === null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const step = ({ ArrowUp: 'larger', ArrowDown: 'smaller', Escape: 'stop' } as const)[
        e.key as 'Escape'
      ];
      if (!step || e.isComposing) return;
      e.preventDefault();
      e.stopPropagation();
      if (step === 'stop') setPickingTabId(null);
      void sendPickStep(pickingTabId, step);
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [pickingTabId, sendPickStep]);

  // Tab switch / navigation awareness (including SPA URL changes on Bilibili & YouTube)
  useEffect(() => {
    // Firefox web-embedded floating iframes lack chrome.tabs (Bug 1443253); they are pinned to pinnedTabId anyway.
    if (!chrome.tabs?.onActivated || !chrome.tabs?.onUpdated) return;
    let debounceTimer: number | undefined;
    let loadedTabId: number | undefined;

    const handleTabChange = async (tabId: number, hasLoaded = false) => {
      if (isFloatingMode && pinnedTabId && tabId !== pinnedTabId) return;
      const tab = await chrome.tabs.get(tabId).catch(() => undefined);
      if (!tab?.url) return;
      if (!isFloatingMode && !tab.active) return;

      // Leaving the page or loading it again ends the picking
      setPickingTabId(null);
      liveTabRef.current = { tabId: tab.id, url: tab.url };
      setLiveTabUrl(tab.url);
      const tabKey = makeSessionKey(tab.url);

      // If the user explicitly clicked "Open original page" from history, bind automatically once that tab loads
      const pendingOpen = pendingOpenHistoryRef.current;
      if (pendingOpen) {
        if (Date.now() > pendingOpen.expiresAt) {
          pendingOpenHistoryRef.current = null;
        } else if (
          (!pendingOpen.tabId || pendingOpen.tabId === tab.id) &&
          pendingOpen.key === tabKey
        ) {
          pendingOpenHistoryRef.current = null;
          flushAbortedSessionBeforeSwitch();
          extractAndSyncTab({ tabId: tab.id, forceSummarize: false });
          return;
        }
      }

      // While browsing an archived history record, do not interrupt with live tab switches
      if (viewingHistoryRef.current) {
        return;
      }

      const curPage = pageRef.current;
      if (
        curPage &&
        curPage.tabId === tab.id &&
        normalizeComparableUrl(curPage.url) === normalizeComparableUrl(tab.url)
      ) {
        setPendingTab(null);
        if (hasLoaded) syncReloadedPage(tab.id!);
        return;
      }

      if (messagesRef.current.length === 0 && extraPagesRef.current.length === 0) {
        extractAndSyncTab({ tabId: tab.id });
      } else {
        const saved = await hasSessionForUrl(tab.url).catch(() => undefined);
        // Re-check after async lookup in case the user switched to history or cleared chat & attached tabs
        if (
          viewingHistoryRef.current ||
          (messagesRef.current.length === 0 && extraPagesRef.current.length === 0)
        ) {
          return;
        }
        setPendingTab({
          tabId: tab.id!,
          url: tab.url,
          title: tab.title || tab.url,
          favIconUrl: tab.favIconUrl,
          hasSavedHistory: Boolean(saved),
        });
      }
    };

    const scheduleTabChange = (tabId: number, delayMs: number) => {
      if (debounceTimer !== undefined) {
        window.clearTimeout(debounceTimer);
      }
      if (delayMs <= 0) {
        // The tab may have been reloaded while it was in the background
        handleTabChange(tabId, true);
      } else {
        debounceTimer = window.setTimeout(() => {
          debounceTimer = undefined;
          const hasLoaded = loadedTabId === tabId;
          loadedTabId = undefined;
          handleTabChange(tabId, hasLoaded);
        }, delayMs);
      }
    };

    const onActivated = (info: chrome.tabs.OnActivatedInfo) => {
      if (isFloatingMode || !isOwnWindow(info.windowId)) return;
      scheduleTabChange(info.tabId, 0);
    };

    const onUpdated = (tabId: number, changeInfo: chrome.tabs.OnUpdatedInfo, tab: chrome.tabs.Tab) => {
      if (isFloatingMode && pinnedTabId && tabId !== pinnedTabId) return;
      if (!isFloatingMode && (!tab.active || !isOwnWindow(tab.windowId))) return;
      if (!tab.url) return;
      if (changeInfo.status === 'complete') {
        loadedTabId = tabId;
        scheduleTabChange(tabId, 120);
      } else if (changeInfo.url) {
        // SPA navigation (e.g., switching Bilibili part/video or YouTube video without full reload)
        scheduleTabChange(tabId, 320);
      }
    };

    chrome.tabs.onActivated.addListener(onActivated);
    chrome.tabs.onUpdated.addListener(onUpdated);
    return () => {
      if (debounceTimer !== undefined) {
        window.clearTimeout(debounceTimer);
      }
      chrome.tabs.onActivated.removeListener(onActivated);
      chrome.tabs.onUpdated.removeListener(onUpdated);
    };
  }, [
    extractAndSyncTab,
    flushAbortedSessionBeforeSwitch,
    isFloatingMode,
    isOwnWindow,
    pinnedTabId,
    syncReloadedPage,
  ]);

  const handleSeekVideo = useCallback(
    async (seconds: number) => {
      const page = pageRef.current;
      if (viewingHistoryRef.current || !page || page.tabId < 0) {
        pushToast(
          'info',
          t('历史模式无法直接控制播放进度', 'Cannot seek video in history view'),
          t('点击顶部「打开原网页」即可跳转播放', 'Click "Open page" above to seek in the video'),
        );
        return;
      }
      const res = (await chrome.runtime
        .sendMessage({
          type: 'ZEPHYR_SEEK_VIDEO',
          tabId: page.tabId,
          pageUrl: page.url,
          seconds,
        })
        .catch(() => ({ ok: false }))) as { ok?: boolean };
      if (!res?.ok) {
        pushToast(
          'info',
          localeRef.current === 'zh-CN'
            ? `未能跳转至 ${formatTimestamp(seconds)}`
            : `Could not seek to ${formatTimestamp(seconds)}`,
          t('原视频标签页可能已切换或刷新', 'The original video tab may have navigated or reloaded'),
        );
      }
    },
    [pushToast, t],
  );

  const handleSeekVideoCapture = useCallback(
    async (seconds: number): Promise<VideoFrameCaptureResult | null> => {
      const page = pageRef.current;
      if (viewingHistoryRef.current || !page || page.tabId < 0) {
        pushToast(
          'info',
          t('历史模式无法直接控制播放进度', 'Cannot seek video in history view'),
          t('点击顶部「打开原网页」即可跳转播放', 'Click "Open page" above to seek in the video'),
        );
        return null;
      }
      const res = (await chrome.runtime
        .sendMessage({
          type: 'ZEPHYR_SEEK_VIDEO',
          tabId: page.tabId,
          pageUrl: page.url,
          seconds,
          captureHd: true,
        })
        .catch(() => ({ ok: false }))) as { ok?: boolean; frame?: VideoFrameCaptureResult };
      if (!res?.ok) {
        pushToast(
          'info',
          localeRef.current === 'zh-CN'
            ? `未能跳转至 ${formatTimestamp(seconds)}`
            : `Could not seek to ${formatTimestamp(seconds)}`,
          t('原视频标签页可能已切换或刷新', 'The original video tab may have navigated or reloaded'),
        );
        return null;
      }
      return res.frame?.ok && res.frame.dataUrl ? res.frame : null;
    },
    [pushToast, t],
  );

  const handleRequestWindowTabs = useCallback(async () => {
    setLoadingTabs(true);
    try {
      const res = (await chrome.runtime.sendMessage({
        type: 'ZEPHYR_LIST_WINDOW_TABS',
        windowId: currentWindowIdRef.current,
      })) as { ok?: boolean; tabs?: BrowserTabSummary[] } | undefined;
      if (res?.ok && Array.isArray(res.tabs)) {
        setAvailableTabs(res.tabs);
      }
    } catch {
      // ignore transient background error
    } finally {
      setLoadingTabs(false);
    }
  }, [currentWindowIdRef]);

  const handleRemoveExtraPage = useCallback(
    (tabId: number, url: string) => {
      const targetNorm = normalizeComparableUrl(url);
      // Existing answers cite the tabs by number
      const numbered =
        messagesRef.current.length > 0
          ? numberExtraPages(pageRef.current, extraPagesRef.current)
          : extraPagesRef.current.map((p) => ({ ...p, sourceNumber: undefined }));
      const nextExtras = numbered.filter(
        (p) => p.tabId !== tabId && normalizeComparableUrl(p.url) !== targetNorm,
      );
      setExtraPages(nextExtras);
      extraPagesRef.current = nextExtras;
      if (nextExtras.length === 0 && messagesRef.current.length === 0) {
        multiTabSessionKeyRef.current = null;
      }
      if (messagesRef.current.length > 0) {
        persistCurrentSession(
          messagesRef.current,
          undefined,
          undefined,
          undefined,
          undefined,
          nextExtras,
        );
      }
    },
    [persistCurrentSession],
  );

  const handleToggleAttachTab = useCallback(
    async (tab: BrowserTabSummary) => {
      if (viewingHistoryRef.current) return;
      const targetNorm = normalizeComparableUrl(tab.url);
      const primary = pageRef.current;
      if (
        primary &&
        !primary.restricted &&
        (primary.tabId === tab.tabId || normalizeComparableUrl(primary.url) === targetNorm)
      ) {
        return;
      }

      const alreadyIdx = extraPagesRef.current.findIndex(
        (p) => p.tabId === tab.tabId || normalizeComparableUrl(p.url) === targetNorm,
      );
      if (alreadyIdx >= 0) {
        handleRemoveExtraPage(tab.tabId, tab.url);
        return;
      }

      const currentTotal =
        (primary && !primary.restricted ? 1 : 0) + extraPagesRef.current.length;
      if (currentTotal >= MAX_MULTI_TAB_PAGES) {
        pushToast(
          'info',
          localeRef.current === 'zh-CN'
            ? `最多同时挂载 ${MAX_MULTI_TAB_PAGES} 个标签页`
            : `Up to ${MAX_MULTI_TAB_PAGES} tabs per chat`,
          t('移出部分标签后可继续添加', 'Remove a tab to attach another'),
        );
        return;
      }

      const startSeq = extractSeqRef.current;
      setAttachingTabIds((prev) => {
        const next = new Set(prev);
        next.add(tab.tabId);
        return next;
      });
      if (tab.discarded) {
        pushToast(
          'info',
          t('正在唤醒休眠标签页...', 'Waking sleeping tab...'),
          tab.title || tab.url,
        );
      }

      try {
        const curSettings = settingsRef.current;
        const maxChars = computeExtraTabExtractMaxChars(
          curSettings.contextMaxChars,
          currentTotal + 1,
        );
        const res = (await chrome.runtime.sendMessage({
          type: 'ZEPHYR_EXTRACT_TAB',
          tabId: tab.tabId,
          maxChars,
          preferredLang: mapSummaryLanguageToCode(curSettings.summaryLanguage),
          wakeIfDiscarded: true,
        })) as
          | {
              ok?: boolean;
              page?: PageContext;
              wokeDiscarded?: boolean;
              error?: string;
            }
          | undefined;

        if (startSeq !== extractSeqRef.current || viewingHistoryRef.current) return;

        if (!res?.ok || !res.page || res.page.restricted) {
          pushToast(
            'error',
            t('未能读取该标签页内容', 'Could not read tab content'),
            res?.error || res?.page?.error || tab.title,
          );
          return;
        }

        const extracted = res.page;
        const extractedNorm = normalizeComparableUrl(extracted.url);
        const latestExtras = extraPagesRef.current;
        const latestPrimary = pageRef.current;
        const latestTotal =
          (latestPrimary && !latestPrimary.restricted ? 1 : 0) + latestExtras.length;
        if (latestTotal >= MAX_MULTI_TAB_PAGES) return;
        if (
          latestExtras.some(
            (p) => p.tabId === extracted.tabId || normalizeComparableUrl(p.url) === extractedNorm,
          )
        ) {
          return;
        }

        if (!multiTabSessionKeyRef.current) {
          multiTabSessionKeyRef.current = makeMultiTabSessionKey();
          activeSessionKeyRef.current = multiTabSessionKeyRef.current;
        }
        const nextExtras = [
          ...latestExtras,
          {
            ...extracted,
            sourceNumber: nextSourceNumber(
              buildSessionSourcePages(latestPrimary, latestExtras),
              messagesRef.current,
            ),
          },
        ];
        setExtraPages(nextExtras);
        extraPagesRef.current = nextExtras;

        // Refresh cached tab summary's discarded flag after waking
        if (res.wokeDiscarded) {
          setAvailableTabs((prev) =>
            prev.map((item) =>
              item.tabId === tab.tabId
                ? { ...item, discarded: false, title: extracted.title || item.title }
                : item,
            ),
          );
        }

        if (messagesRef.current.length > 0) {
          persistCurrentSession(
            messagesRef.current,
            undefined,
            undefined,
            undefined,
            undefined,
            nextExtras,
          );
        }

        pushToast(
          'success',
          res.wokeDiscarded
            ? t('已唤醒并加入标签页', 'Woke & attached tab')
            : t('已加入多标签对话', 'Tab attached to chat'),
          extracted.title || extracted.url,
        );
      } catch (err) {
        if (startSeq !== extractSeqRef.current) return;
        pushToast(
          'error',
          t('读取标签页失败', 'Failed to read tab'),
          err instanceof Error ? err.message : String(err),
        );
      } finally {
        setAttachingTabIds((prev) => {
          if (!prev.has(tab.tabId)) return prev;
          const next = new Set(prev);
          next.delete(tab.tabId);
          return next;
        });
      }
    },
    [handleRemoveExtraPage, persistCurrentSession, pushToast, t],
  );

  const handleAddPendingTabToChat = useCallback(() => {
    if (!pendingTab) return;
    const summary: BrowserTabSummary = {
      tabId: pendingTab.tabId,
      url: pendingTab.url,
      title: pendingTab.title,
      favIconUrl: pendingTab.favIconUrl,
      active: true,
      discarded: false,
    };
    setPendingTab(null);
    void handleToggleAttachTab(summary);
  }, [handleToggleAttachTab, pendingTab]);

  const handleCiteClick = useCallback(
    async (index: number, snippet?: string, sourceIndex?: number) => {
      const sources = buildSessionSourcePages(pageRef.current, extraPagesRef.current);
      const isCrossSource = typeof sourceIndex === 'number' && sourceIndex > 0 && sources.length > 1;
      const targetPage = isCrossSource
        ? sources.find((source, i) => getSourceNumber(source, i) === sourceIndex)
        : pageRef.current && !pageRef.current.restricted
          ? pageRef.current
          : sources[0] ?? pageRef.current;

      if (viewingHistoryRef.current || !targetPage || targetPage.tabId < 0) {
        pushToast(
          'info',
          t('历史模式无法高亮原文段落', 'Cannot highlight paragraph in history view'),
          isCrossSource || extraPagesRef.current.length > 0
            ? t('点击顶部对应标签芯片上的外链图标可打开原网页', 'Click the link icon on the tab chip above to open the page')
            : t('点击顶部「打开原网页」可回到页面定位', 'Click "Open page" above to jump to the source'),
        );
        return;
      }

      const matchedPara = targetPage.paragraphs.find((p) => p.index === index);
      const seekTime = typeof matchedPara?.startTime === 'number' ? matchedPara.startTime : undefined;
      const needSwitchTab =
        (isCrossSource || extraPagesRef.current.length > 0) &&
        (liveTabRef.current?.tabId !== targetPage.tabId || targetPage.tabId !== pageRef.current?.tabId);

      const res = (await chrome.runtime
        .sendMessage({
          type: needSwitchTab ? 'ZEPHYR_SWITCH_AND_HIGHLIGHT' : 'ZEPHYR_HIGHLIGHT_PARAGRAPH',
          tabId: targetPage.tabId,
          index,
          snippet,
          // The numbers on the page belong to its new version or to the whole page, so the text has to match as well
          matchText:
            Boolean(targetPage.partKey) ||
            (targetPage === pageRef.current &&
              latestPageRef.current !== null &&
              latestPageRef.current.paragraphs !== targetPage.paragraphs),
          seekTime,
          postNumber: matchedPara?.postNumber,
          postId: matchedPara?.postId,
          pageUrl: targetPage.url,
        })
        .catch(() => ({ ok: false }))) as {
        ok?: boolean;
        superseded?: boolean;
        tabClosed?: boolean;
      };
      if (!res?.ok && !res?.superseded) {
        if (res?.tabClosed) {
          pushToast(
            'info',
            t('来源标签页已关闭', 'Source tab is closed'),
            targetPage.title || targetPage.url,
          );
          return;
        }
        pushToast(
          'info',
          seekTime !== undefined
            ? localeRef.current === 'zh-CN'
              ? `未能跳转至 ${formatTimestamp(seekTime)}`
              : `Could not seek to ${formatTimestamp(seekTime)}`
            : isCrossSource
              ? localeRef.current === 'zh-CN'
                ? `未能定位到 [${sourceIndex}-${index}]`
                : `Could not locate [${sourceIndex}-${index}]`
              : localeRef.current === 'zh-CN'
                ? `未能定位到第 [${index}] 段`
                : `Could not locate paragraph [${index}]`,
          t('原网页标签可能已切换或刷新', 'The original tab may have navigated or reloaded'),
        );
      }
    },
    [pushToast, t],
  );

  /** Keep the current summary: remember this version of the page so it is not reported again. */
  const handleDismissPageUpdate = useCallback(() => {
    const page = pageRef.current;
    if (!page || !pageUpdate) return;
    const nextPage = { ...page, seenFingerprint: pageUpdate };
    setPageUpdate(null);
    setPageContext(nextPage);
    pageRef.current = nextPage;
    const key = activeSessionKeyRef.current;
    loadSession(key)
      .then((saved) =>
        saved?.pageContext
          ? saveSession(
              { ...saved, pageContext: { ...saved.pageContext, seenFingerprint: pageUpdate } },
              { preserveUpdatedAt: true },
            )
          : undefined,
      )
      .catch(() => {});
  }, [pageUpdate]);

  const handleRegenerate = useCallback(
    (assistantMessageId: string) => {
      const idx = messagesRef.current.findIndex((m) => m.id === assistantMessageId);
      if (idx <= 0) return;
      const prevUser = messagesRef.current[idx - 1];
      if (!prevUser || prevUser.role !== 'user') return;
      if (viewingHistoryRef.current?.contextStripped && prevUser.hidden) {
        pushToast(
          'info',
          t('此归档记录不含原网页正文', 'Archived record has no original page text'),
          t(
            '点击顶部「打开原网页」重新载入正文后再重新生成总结',
            'Click "Open page" above to reload the page before regenerating',
          ),
        );
        return;
      }
      const baseHistory = messagesRef.current.slice(0, idx - 1);
      const cur = settingsRef.current;
      const profile = cur.profiles.find((p) => p.id === cur.activeProfileId) || cur.profiles[0];
      if (idx < messagesRef.current.length - 1 && isProfileConfigured(profile)) {
        // The answers after this one go away, so the history keeps the chat as it was
        archiveSession(activeSessionKeyRef.current, true).catch(() => {});
        pushToast(
          'info',
          t('原来的对话已存入历史记录', 'The previous version is in your history'),
        );
      }
      runChatTurn({
        userContent: prevUser.content,
        hiddenUser: prevUser.hidden,
        displayPromptId: prevUser.displayPromptId,
        displayPromptName: prevUser.displayPromptName,
        displayPromptBuiltin: prevUser.displayPromptBuiltin,
        overrideSystem: sessionOverrideSystemRef.current,
        embeddedContent: sessionEmbeddedContentRef.current,
        embedsPage:
          prevUser.embedsPage ??
          (sessionEmbeddedContentRef.current &&
            prevUser === messagesRef.current.find((m) => m.role === 'user')),
        baseHistory,
      });
    },
    [pushToast, runChatTurn, t],
  );

  const handleReturnToCurrentPage = useCallback(() => {
    flushAbortedSessionBeforeSwitch();
    pendingOpenHistoryRef.current = null;
    setViewingHistory(null);
    viewingHistoryRef.current = null;
    extractAndSyncTab({ tabId: pinnedTabId, forceSummarize: false });
  }, [extractAndSyncTab, flushAbortedSessionBeforeSwitch, pinnedTabId]);

  const handleOpenOriginalUrl = useCallback(
    async (rawUrl: string) => {
      const safeUrl = sanitizeHttpUrl(rawUrl);
      if (!safeUrl) {
        pushToast('error', t('无法打开此链接', 'Cannot open this URL'));
        return;
      }
      const targetKey = makeSessionKey(safeUrl);
      setHistoryOpen(false);

      // Firefox web-embedded floating iframes lack chrome.tabs; delegate tab focus/create to background
      if (!chrome.tabs?.query || !chrome.tabs?.create) {
        try {
          const res = (await chrome.runtime.sendMessage({
            type: 'ZEPHYR_OPEN_URL_TAB',
            url: safeUrl,
          })) as { ok?: boolean } | undefined;
          if (!res?.ok) {
            pushToast('error', t('打开原网页失败', 'Failed to open original page'));
          }
        } catch {
          pushToast('error', t('打开原网页失败', 'Failed to open original page'));
        }
        return;
      }

      // Prefer switching to an existing open tab with the same normalized URL
      try {
        const currentWinTabs = await chrome.tabs.query({ currentWindow: true });
        let match = currentWinTabs.find((tab) => tab.url && makeSessionKey(tab.url) === targetKey);
        if (!match) {
          const allTabs = await chrome.tabs.query({});
          match = allTabs.find((tab) => tab.url && makeSessionKey(tab.url) === targetKey);
        }
        if (match?.id !== undefined) {
          await chrome.tabs.update(match.id, { active: true });
          if (match.windowId !== undefined) {
            await chrome.windows.update(match.windowId, { focused: true }).catch(() => {});
          }
          if (!isFloatingMode) {
            pendingOpenHistoryRef.current = null;
            flushAbortedSessionBeforeSwitch();
            extractAndSyncTab({ tabId: match.id, forceSummarize: false });
          }
          return;
        }
      } catch {
        // Fallback to creating a new tab below
      }

      if (!isFloatingMode) {
        pendingOpenHistoryRef.current = {
          key: targetKey,
          expiresAt: Date.now() + 15_000,
        };
      }
      try {
        const created = await chrome.tabs.create({ url: safeUrl, active: true });
        if (!isFloatingMode && pendingOpenHistoryRef.current?.key === targetKey && created?.id !== undefined) {
          pendingOpenHistoryRef.current.tabId = created.id;
        }
      } catch {
        pendingOpenHistoryRef.current = null;
        pushToast('error', t('打开原网页失败', 'Failed to open original page'));
      }
    },
    [extractAndSyncTab, flushAbortedSessionBeforeSwitch, isFloatingMode, pushToast, t],
  );

  const handleSelectHistorySession = useCallback(
    async (item: HistorySessionItem) => {
      setHistoryOpen(false);
      pendingOpenHistoryRef.current = null;
      // Already displaying this exact live session
      if (!viewingHistoryRef.current && activeSessionKeyRef.current === item.key && messagesRef.current.length > 0) {
        return;
      }
      // If the selected record matches the current live browser tab (and is not a multi-tab record), switch back to live mode seamlessly
      if (
        !item.isMultiTab &&
        !isMultiTabSessionKey(item.key) &&
        liveTabRef.current?.url &&
        makeSessionKey(liveTabRef.current.url) === item.key
      ) {
        flushAbortedSessionBeforeSwitch();
        extractAndSyncTab({ tabId: liveTabRef.current.tabId ?? pinnedTabId, forceSummarize: false });
        return;
      }

      const seq = ++extractSeqRef.current;
      setExtracting(false);
      forcedTabRef.current = null;
      flushAbortedSessionBeforeSwitch();
      switchingRef.current = true;
      const session = await loadSession(item.key).catch(() => undefined);
      if (seq !== extractSeqRef.current) return;
      switchingRef.current = false;
      if (!session || !hasPersistableMessages(session.messages)) {
        pushToast(
          'info',
          t('该历史记录已不存在或为空', 'History record is empty or no longer exists'),
        );
        return;
      }

      const archivedPage: PageContext = session.pageContext
        ? { ...session.pageContext, tabId: -1 }
        : {
            tabId: -1,
            url: session.url,
            title: session.title || item.title,
            favIconUrl: session.favIconUrl || item.favIconUrl,
            content: '',
            paragraphs: [],
            charCount: 0,
            truncated: false,
            extractedAt: session.updatedAt,
            contentType: item.contentType,
          };

      const archivedExtras: PageContext[] = Array.isArray(session.extraContexts)
        ? session.extraContexts.map((ex) => ({ ...ex, tabId: -1 }))
        : [];

      const nextHistoryState: ViewingHistoryState = {
        key: session.key,
        url: session.url || item.url,
        savedAt: session.updatedAt || item.updatedAt,
        contextStripped: session.contextStripped,
      };
      activeSessionKeyRef.current = session.key;
      multiTabSessionKeyRef.current = isMultiTabSessionKey(session.key) ? session.key : null;
      setViewingHistory(nextHistoryState);
      viewingHistoryRef.current = nextHistoryState;
      setPendingTab(null);
      setPendingProtocolSwitch(null);
      applyChatPage(archivedPage, archivedPage, false);
      setExtraPages(archivedExtras);
      extraPagesRef.current = archivedExtras;
      setMessages(session.messages);
      const nextOverride = session.paramsOverride || {};
      setParamsOverride(nextOverride);
      paramsOverrideRef.current = nextOverride;
      const cachedProto = session.sessionProtocol ?? null;
      setSessionProtocol(cachedProto);
      sessionProtocolRef.current = cachedProto;
      sessionOverrideSystemRef.current = session.overrideSystem;
      sessionEmbeddedContentRef.current = Boolean(session.embeddedContent);
      setSessionTelegraph(session.telegraph);
      sessionTelegraphRef.current = session.telegraph;
    },
    [
      applyChatPage,
      extractAndSyncTab,
      flushAbortedSessionBeforeSwitch,
      pinnedTabId,
      pushToast,
      t,
    ],
  );

  const handleDeleteHistorySession = useCallback(
    async (key: string) => {
      await deleteSession(key).catch(() => {});
      if (viewingHistoryRef.current?.key === key) {
        abortActiveStream({ skipPersist: true });
        cancelPendingPersist();
        pendingOpenHistoryRef.current = null;
        setViewingHistory(null);
        viewingHistoryRef.current = null;
        extractAndSyncTab({ tabId: pinnedTabId, forceSummarize: false });
      } else if (!viewingHistoryRef.current && activeSessionKeyRef.current === key) {
        abortActiveStream({ skipPersist: true });
        cancelPendingPersist();
        setMessages([]);
        setExtraPages([]);
        extraPagesRef.current = [];
        multiTabSessionKeyRef.current = null;
        setSessionProtocol(null);
        sessionProtocolRef.current = null;
        sessionOverrideSystemRef.current = undefined;
        sessionEmbeddedContentRef.current = false;
        setSessionTelegraph(undefined);
        sessionTelegraphRef.current = undefined;
        setPendingProtocolSwitch(null);
      }
      pushToast('info', t('已删除该历史记录', 'History record deleted'));
    },
    [abortActiveStream, cancelPendingPersist, extractAndSyncTab, pinnedTabId, pushToast, t],
  );

  const handleClearAllHistory = useCallback(async () => {
    await clearAllSessions().catch(() => {});
    abortActiveStream({ skipPersist: true });
    cancelPendingPersist();
    setMessages([]);
    setExtraPages([]);
    extraPagesRef.current = [];
    multiTabSessionKeyRef.current = null;
    setSessionProtocol(null);
    sessionProtocolRef.current = null;
    sessionOverrideSystemRef.current = undefined;
    sessionEmbeddedContentRef.current = false;
    setSessionTelegraph(undefined);
    sessionTelegraphRef.current = undefined;
    setPendingProtocolSwitch(null);
    if (viewingHistoryRef.current) {
      setHistoryOpen(false);
      pendingOpenHistoryRef.current = null;
      setViewingHistory(null);
      viewingHistoryRef.current = null;
      extractAndSyncTab({ tabId: pinnedTabId, forceSummarize: false });
    }
    pushToast('success', t('已清空全部历史记录', 'All saved history cleared'));
  }, [abortActiveStream, cancelPendingPersist, extractAndSyncTab, pinnedTabId, pushToast, t]);

  // If the currently viewed history record is removed from Settings -> Clear All or another window, exit history view cleanly
  useEffect(() => {
    return subscribeSessionIndex((items) => {
      const currentHistory = viewingHistoryRef.current;
      if (!currentHistory) return;
      if (!items.some((it) => it.key === currentHistory.key)) {
        abortActiveStream({ skipPersist: true });
        cancelPendingPersist();
        pendingOpenHistoryRef.current = null;
        setViewingHistory(null);
        viewingHistoryRef.current = null;
        extractAndSyncTab({ tabId: pinnedTabId, forceSummarize: false });
      }
    });
  }, [abortActiveStream, cancelPendingPersist, extractAndSyncTab, pinnedTabId]);

  const handleClearChat = () => {
    if (viewingHistoryRef.current) {
      const keyToDelete = viewingHistoryRef.current.key;
      abortActiveStream({ skipPersist: true });
      cancelPendingPersist();
      deleteSession(keyToDelete).catch(() => {});
      pendingOpenHistoryRef.current = null;
      setViewingHistory(null);
      viewingHistoryRef.current = null;
      extractAndSyncTab({ tabId: pinnedTabId, forceSummarize: false });
      pushToast('info', t('已删除该历史记录', 'History record deleted'));
      return;
    }
    abortActiveStream({ skipPersist: true });
    cancelPendingPersist();
    setMessages([]);
    setExtraPages([]);
    extraPagesRef.current = [];
    multiTabSessionKeyRef.current = null;
    setSessionProtocol(null);
    sessionProtocolRef.current = null;
    sessionOverrideSystemRef.current = undefined;
    sessionEmbeddedContentRef.current = false;
    setSessionTelegraph(undefined);
    sessionTelegraphRef.current = undefined;
    setPendingProtocolSwitch(null);
    if (activeSessionKeyRef.current) {
      deleteSession(activeSessionKeyRef.current).catch(() => {});
    }
    if (pageRef.current?.url) {
      activeSessionKeyRef.current = pageSessionKey(pageRef.current);
    }
    pushToast('info', t('已开启新对话', 'Started a new chat'));
  };

  const resetModelScopedOverrides = useCallback((curOverride: SessionParamsOverride): SessionParamsOverride => {
    // Keep session UI preferences (intelligentUIEnabled, webSearchEnabled), clear model-specific params
    const preserved: SessionParamsOverride = {};
    if (curOverride.intelligentUIEnabled !== undefined) {
      preserved.intelligentUIEnabled = curOverride.intelligentUIEnabled;
    }
    if (curOverride.webSearchEnabled !== undefined) {
      preserved.webSearchEnabled = curOverride.webSearchEnabled;
    }
    return preserved;
  }, []);

  const handleSelectModel = useCallback(
    (profileId: string, modelId: string) => {
      const cur = settingsRef.current;
      const targetProfile = cur.profiles.find((p) => p.id === profileId);
      if (!targetProfile) return;

      const currentActive =
        cur.profiles.find((p) => p.id === cur.activeProfileId) || cur.profiles[0];
      const activeProto =
        messagesRef.current.length > 0
          ? sessionProtocolRef.current ?? currentActive.protocol
          : null;

      // Cross-protocol switching during an active conversation requires starting fresh
      if (activeProto && targetProfile.protocol !== activeProto) {
        setPendingProtocolSwitch({
          profileId,
          modelId,
          profileName: targetProfile.name,
          fromProtocol: activeProto,
          toProtocol: targetProfile.protocol,
        });
        return;
      }

      setPendingProtocolSwitch(null);
      const changed = profileId !== currentActive.id || modelId !== currentActive.model;
      const patch = resolveModelSwitchPatch(targetProfile, modelId);

      const nextProfiles = cur.profiles.map((p) =>
        p.id === profileId ? { ...p, ...patch } : p,
      );
      handleUpdateSettings({
        ...cur,
        activeProfileId: profileId,
        profiles: nextProfiles,
      });

      if (changed) {
        const cleanedOverride = resetModelScopedOverrides(paramsOverrideRef.current);
        setParamsOverride(cleanedOverride);
        if (messagesRef.current.length > 0) {
          persistCurrentSession(messagesRef.current, undefined, cleanedOverride);
          const win =
            patch.contextWindow ||
            inferModelContextWindow(modelId, targetProfile.protocol, targetProfile.availableModels);
          pushToast(
            'info',
            localeRef.current === 'zh-CN'
              ? `已切换至 ${modelId}`
              : `Switched to ${modelId}`,
            localeRef.current === 'zh-CN'
              ? `单次输出 ${formatTokenPreset(patch.maxTokens)} · 上下文窗口 ${formatWindowLabel(win)}`
              : `Max output ${formatTokenPreset(patch.maxTokens)} · Context ${formatWindowLabel(win)}`,
          );
        }
      }
    },
    [handleUpdateSettings, persistCurrentSession, pushToast, resetModelScopedOverrides],
  );

  const handleConfirmProtocolSwitch = useCallback(() => {
    if (!pendingProtocolSwitch) return;
    const { profileId, modelId } = pendingProtocolSwitch;
    const cur = settingsRef.current;
    const target = cur.profiles.find((p) => p.id === profileId);
    if (!target) {
      setPendingProtocolSwitch(null);
      return;
    }

    flushAbortedSessionBeforeSwitch();
    const previousKey = activeSessionKeyRef.current;
    if (viewingHistoryRef.current) {
      setViewingHistory(null);
      viewingHistoryRef.current = null;
      extractAndSyncTab({ tabId: pinnedTabId, forceSummarize: false });
    } else {
      setMessages([]);
      setExtraPages([]);
      extraPagesRef.current = [];
      multiTabSessionKeyRef.current = null;
      setSessionProtocol(null);
      sessionProtocolRef.current = null;
      sessionOverrideSystemRef.current = undefined;
      sessionEmbeddedContentRef.current = false;
      setSessionTelegraph(undefined);
      sessionTelegraphRef.current = undefined;
      // The old chat stays in the history; a multi-tab chat already has a key of its own
      if (previousKey && !isMultiTabSessionKey(previousKey)) {
        archiveSession(previousKey).catch(() => {});
      }
      if (pageRef.current?.url) {
        activeSessionKeyRef.current = pageSessionKey(pageRef.current);
      }
    }

    const cleanedOverride = resetModelScopedOverrides(paramsOverrideRef.current);
    setParamsOverride(cleanedOverride);

    const patch = resolveModelSwitchPatch(target, modelId);

    const nextProfiles = cur.profiles.map((p) =>
      p.id === profileId ? { ...p, ...patch } : p,
    );
    handleUpdateSettings({
      ...cur,
      activeProfileId: profileId,
      profiles: nextProfiles,
    });
    setPendingProtocolSwitch(null);
    pushToast(
      'success',
      localeRef.current === 'zh-CN'
        ? `已开启新对话并切换至 ${modelId}`
        : `Started new chat with ${modelId}`,
      previousKey ? t('原来的对话在历史记录里', 'The previous chat is in your history') : undefined,
    );
  }, [
    extractAndSyncTab,
    flushAbortedSessionBeforeSwitch,
    handleUpdateSettings,
    pendingProtocolSwitch,
    pinnedTabId,
    t,
    pushToast,
    resetModelScopedOverrides,
  ]);

  const handleSettingsDrawerUpdate = useCallback(
    (next: AppSettings) => {
      const cur = settingsRef.current;
      const prevActive =
        cur.profiles.find((p) => p.id === cur.activeProfileId) || cur.profiles[0];
      const nextActive =
        next.profiles.find((p) => p.id === next.activeProfileId) || next.profiles[0];

      const activeProto =
        messagesRef.current.length > 0
          ? sessionProtocolRef.current ?? prevActive.protocol
          : null;

      // Guard cross-protocol profile switch triggered from Settings Drawer during an active chat
      if (
        activeProto &&
        next.activeProfileId !== cur.activeProfileId &&
        nextActive.protocol !== activeProto
      ) {
        // Persist any other edits (keys, models, contextWindow, etc.), but keep activeProfileId until user confirms reset
        const safeSettings: AppSettings = {
          ...next,
          activeProfileId: cur.activeProfileId,
        };
        handleUpdateSettings(safeSettings);
        setSettingsOpen(false);
        setPendingProtocolSwitch({
          profileId: nextActive.id,
          modelId: nextActive.model || nextActive.name,
          profileName: nextActive.name,
          fromProtocol: activeProto,
          toProtocol: nextActive.protocol,
        });
        return;
      }

      handleUpdateSettings(next);

      // Same-protocol profile/model switch: clear stale model-scoped overrides
      if (
        nextActive.id !== prevActive.id ||
        nextActive.model !== prevActive.model
      ) {
        const cleanedOverride = resetModelScopedOverrides(paramsOverrideRef.current);
        setParamsOverride(cleanedOverride);
        if (messagesRef.current.length > 0) {
          persistCurrentSession(messagesRef.current, undefined, cleanedOverride);
        }
      }
    },
    [handleUpdateSettings, persistCurrentSession, resetModelScopedOverrides],
  );

  const handleRefreshProfileModels = useCallback(
    async (profileId: string, silent = false) => {
      const cur = settingsRef.current;
      const target = cur.profiles.find((p) => p.id === profileId);
      if (!target) return;
      if (!silent) setRefreshingProfileId(profileId);
      try {
        let result: FetchModelsResult | undefined;
        try {
          result = (await chrome.runtime.sendMessage({
            type: 'ZEPHYR_FETCH_MODELS',
            profile: target,
          })) as FetchModelsResult | undefined;
        } catch {
          result = undefined;
        }
        if (!result || typeof result.ok !== 'boolean') {
          const { fetchProviderModels } = await import('../../src/lib/llm');
          result = await fetchProviderModels(target);
        }
        if (result.ok) {
          const models = Array.isArray(result.models) ? result.models : [];
          const latest = settingsRef.current;
          const prevTarget = latest.profiles.find((p) => p.id === profileId);
          const changed =
            !prevTarget || JSON.stringify(prevTarget.availableModels || []) !== JSON.stringify(models);
          if (changed) {
            const nextProfiles = latest.profiles.map((p) =>
              p.id === profileId ? { ...p, availableModels: models } : p,
            );
            handleUpdateSettings({ ...latest, profiles: nextProfiles });
          }
          if (!silent && models.length > 0) {
            pushToast(
              'success',
              localeRef.current === 'zh-CN'
                ? `已更新 ${target.name} 模型列表 (${models.length})`
                : `Updated ${target.name} models (${models.length})`,
            );
          }
        } else if (!silent) {
          pushToast('error', t('获取模型列表失败', 'Failed to fetch models'), result.message);
        }
      } catch (err) {
        if (!silent) {
          pushToast(
            'error',
            t('获取模型列表失败', 'Failed to fetch models'),
            err instanceof Error ? err.message : String(err),
          );
        }
      } finally {
        if (!silent) setRefreshingProfileId(null);
      }
    },
    [handleUpdateSettings, pushToast, t],
  );

  // Silently auto-discover local Magpie when the user has no configured model yet (first-run onboarding)
  const anyProfileConfigured = useMemo(
    () => settings.profiles.some((p) => isProfileConfigured(p)),
    [settings.profiles],
  );
  const hasAnyMagpieProfile = useMemo(
    () => settings.profiles.some((p) => isMagpieProfile(p)),
    [settings.profiles],
  );
  useEffect(() => {
    if (!settingsLoaded || anyProfileConfigured || hasAnyMagpieProfile) return;
    let cancelled = false;
    let inFlight = false;
    const runProbe = async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        let res: MagpieProbeResult | undefined;
        try {
          res = (await chrome.runtime.sendMessage({
            type: 'ZEPHYR_PROBE_MAGPIE',
            includeModels: true,
          })) as MagpieProbeResult | undefined;
        } catch {
          res = undefined;
        }
        if (!res || typeof res.ok !== 'boolean') {
          res = await discoverLocalMagpie({ includeModels: true });
        }
        if (!cancelled && res.ok) {
          setEmptyMagpieProbe(res);
        }
      } finally {
        inFlight = false;
      }
    };
    runProbe();
    const onFocus = () => {
      if (!cancelled && !emptyMagpieProbe?.ok) {
        runProbe();
      }
    };
    window.addEventListener('focus', onFocus);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', onFocus);
    };
  }, [settingsLoaded, anyProfileConfigured, hasAnyMagpieProfile, emptyMagpieProbe?.ok]);

  // Silently re-sync local Magpie models when returning focus/visibility to the extension
  useEffect(() => {
    if (!settingsLoaded || !hasAnyMagpieProfile) return;
    let inFlight = false;
    let lastSyncAt = 0;

    const triggerSync = () => {
      if (inFlight) return;
      const now = Date.now();
      if (now - lastSyncAt < 5_000) return;
      const magpie = settingsRef.current.profiles.find((p) => isMagpieProfile(p));
      if (!magpie) return;
      inFlight = true;
      lastSyncAt = now;
      handleRefreshProfileModels(magpie.id, true).finally(() => {
        inFlight = false;
      });
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        triggerSync();
      }
    };

    window.addEventListener('focus', triggerSync);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('focus', triggerSync);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [settingsLoaded, hasAnyMagpieProfile, handleRefreshProfileModels]);

  const handleQuickConnectMagpie = useCallback(
    async (explicitInput?: string) => {
      if (connectingEmptyMagpie) return;
      const hasCustom = typeof explicitInput === 'string' && explicitInput.trim().length > 0;
      const origin = hasCustom
        ? normalizeMagpieOriginInput(explicitInput)
        : emptyMagpieProbe?.origin || MAGPIE_DEFAULT_ORIGIN;
      if (!origin) {
        pushToast(
          'error',
          t('端口或地址格式无效', 'Invalid port or address'),
          t('请输入有效端口号（如 3425）或完整地址', 'Enter a valid port (e.g. 3425) or URL'),
        );
        return;
      }
      setConnectingEmptyMagpie(true);
      try {
        let res: MagpieProbeResult | undefined =
          !hasCustom && emptyMagpieProbe?.ok && Array.isArray(emptyMagpieProbe.models)
            ? emptyMagpieProbe
            : undefined;
        if (!res) {
          try {
            res = (await chrome.runtime.sendMessage({
              type: 'ZEPHYR_PROBE_MAGPIE',
              origin,
              includeModels: true,
              explicitOnly: hasCustom,
            })) as MagpieProbeResult | undefined;
          } catch {
            res = undefined;
          }
          if (!res || typeof res.ok !== 'boolean') {
            res = hasCustom
              ? await probeLocalMagpie({ origin, includeModels: true })
              : await discoverLocalMagpie({ preferredOrigin: origin, includeModels: true });
          }
        }
        if (!res.ok) {
          pushToast(
            'error',
            t('未检测到本地 Magpie 网关', 'Local Magpie gateway not found'),
            isZh
              ? `未能连接到 ${origin}，请确认 Magpie 已启动且端口正确`
              : `Could not reach ${origin}. Check that Magpie is running on this port.`,
          );
          return;
        }
        setEmptyMagpieProbe(res);
        const latest = settingsRef.current;
        const existing = latest.profiles.find((p) => isMagpieProfile(p));
        const nextMagpie = buildMagpieProfile({
          origin: res.origin,
          models: res.models || [],
          existing,
        });
        const nextProfiles = existing
          ? latest.profiles.map((p) => (p.id === existing.id ? nextMagpie : p))
          : [nextMagpie, ...latest.profiles];
        handleUpdateSettings({
          ...latest,
          profiles: nextProfiles,
          activeProfileId: nextMagpie.id,
        });
        setShowEmptyMagpiePort(false);
        setEmptyMagpiePortInput('');
        const count = nextMagpie.availableModels?.length || 0;
        pushToast(
          'success',
          t('已连接本地 Magpie', 'Connected to local Magpie'),
          count > 0
            ? isZh
              ? `已同步 ${count} 个模型，当前使用 ${nextMagpie.model}`
              : `Synced ${count} models · using ${nextMagpie.model}`
            : t('连接成功，请在 Magpie 中启用模型', 'Connected; enable models in Magpie'),
        );
      } finally {
        setConnectingEmptyMagpie(false);
      }
    },
    [connectingEmptyMagpie, emptyMagpieProbe, handleUpdateSettings, isZh, pushToast, t],
  );

  const handleChangeDisplayMode = useCallback(
    (nextMode: DisplayMode) => {
      const cur = settingsRef.current;
      const openOptions: { windowId?: number; tabId?: number } | null =
        nextMode === 'sidepanel' && isFloatingMode
          ? currentWindowIdRef.current
            ? { windowId: currentWindowIdRef.current }
            : pinnedTabId
              ? { tabId: pinnedTabId }
              : isFirefox()
                ? {}
                : null
          : null;

      // IMPORTANT: Call openNativeSidePanelSync() synchronously BEFORE any await
      // so both Chrome sidePanel.open and Firefox sidebarAction.open preserve the user click gesture.
      const sidePanelOpenPromise = openOptions
        ? openNativeSidePanelSync(openOptions)
        : null;

      if (cur.displayMode !== nextMode) {
        writeDisplayModeMirrorSync(nextMode);
        handleUpdateSettings({ ...cur, displayMode: nextMode });
      }

      if (nextMode === 'sidepanel' && isFloatingMode) {
        syncSidePanelActionBehavior('sidepanel').catch(() => {});
        chrome.runtime
          .sendMessage({ type: 'ZEPHYR_SET_DISPLAY_MODE', mode: 'sidepanel' })
          .catch(() => {});
        if (sidePanelOpenPromise) {
          sidePanelOpenPromise
            .then((opened) => {
              if (opened) {
                handleCloseFloating();
              } else if (isFirefox()) {
                // Firefox blocks opening native sidebar from web-embedded iframes (Bug 1443253 / 1392624).
                // Notify clearly and close the floating modal so the user can open the sidebar via toolbar icon or Alt+Z.
                pushToast(
                  'info',
                  t('已切换为侧边栏模式', 'Switched to Side Panel'),
                  t(
                    'Firefox 不支持从悬浮窗直接拉起侧边栏，正在收起浮窗，请点工具栏图标或按快捷键打开',
                    'Firefox requires clicking the toolbar icon or shortcut to open the sidebar; closing modal...',
                  ),
                );
                window.setTimeout(() => {
                  handleCloseFloating();
                }, 1400);
              } else {
                pushToast(
                  'info',
                  t('已切换为侧边栏模式', 'Switched to Side Panel'),
                  t('点击扩展图标或按快捷键即可打开侧边栏', 'Click the icon or shortcut to open'),
                );
              }
            })
            .catch(() => {
              pushToast(
                'info',
                t('已切换为侧边栏模式', 'Switched to Side Panel'),
                t('点击扩展图标或按快捷键即可打开侧边栏', 'Click the icon or shortcut to open'),
              );
            });
        } else {
          handleCloseFloating();
        }
        return;
      }

      if (nextMode === 'floating' && !isFloatingMode) {
        if (isFirefox()) {
          const curPage = pageRef.current;
          const canFloatCurrent = Boolean(curPage && !curPage.restricted && !isRestrictedUrl(curPage.url));
          if (!canFloatCurrent) {
            pushToast(
              'info',
              t('已切换为居中悬浮模式', 'Switched to Centered Modal'),
              t(
                '当前为受限页面暂留侧边栏，切换到普通网页后点击图标即居中弹出',
                'Restricted page stays in side panel; opens centered on regular pages',
              ),
            );
            return;
          }
          chrome.runtime
            .sendMessage({
              type: 'ZEPHYR_OPEN_FLOATING_NOW',
              tabId: curPage?.tabId,
            })
            .catch(() => {});
          // Firefox sidebarAction.close() requires synchronous user gesture
          void closeNativeSidePanelSync();
          return;
        }

        chrome.runtime
          .sendMessage({
            type: 'ZEPHYR_OPEN_FLOATING_NOW',
            tabId: pageRef.current?.tabId,
          })
          .then((res: { ok?: boolean } | undefined) => {
            if (res?.ok) {
              void closeNativeSidePanelSync();
            } else {
              pushToast(
                'info',
                t('已切换为居中悬浮模式', 'Switched to Centered Modal'),
                t(
                  '当前为受限页面暂留侧边栏，切换到普通网页后点击图标即居中弹出',
                  'Restricted page stays in side panel; opens centered on regular pages',
                ),
              );
            }
          })
          .catch(() => {
            pushToast(
              'info',
              t('已切换为居中悬浮模式', 'Switched to Centered Modal'),
              t('下次点击图标或快捷键即生效', 'Takes effect on next open'),
            );
          });
      }
    },
    [handleCloseFloating, handleUpdateSettings, isFloatingMode, pinnedTabId, pushToast, t],
  );

  const handleSaveOverrideToProfile = () => {
    const nextProfiles = settings.profiles.map((p) => {
      if (p.id !== activeProfile.id) return p;
      return {
        ...p,
        temperature: paramsOverride.temperature ?? p.temperature,
        maxTokens: paramsOverride.maxTokens ?? p.maxTokens,
        thinkingEnabled: paramsOverride.thinkingEnabled ?? p.thinkingEnabled,
      };
    });
    handleUpdateSettings({ ...settings, profiles: nextProfiles });
    setParamsOverride({});
    pushToast('success', t('已保存为当前模型默认参数', 'Saved as model defaults'));
  };

  const handleCopyText = useCallback(
    (text: string) => {
      navigator.clipboard
        .writeText(text)
        .then(() => pushToast('success', t('已复制到剪贴板', 'Copied to clipboard')))
        .catch(() => pushToast('error', t('复制失败', 'Copy failed')));
    },
    [pushToast, t],
  );

  const publishableConversationCount = useMemo(
    () =>
      messages.filter(
        (m) =>
          (m.role === 'assistant' && m.status !== 'streaming' && m.status !== 'error' && m.content.trim()) ||
          (m.role === 'user' && !m.hidden && m.content.trim()),
      ).length,
    [messages],
  );

  const telegraphTargetMessage = useMemo(
    () => (telegraphTargetId ? messages.find((m) => m.id === telegraphTargetId) || null : null),
    [messages, telegraphTargetId],
  );

  const handlePublishTelegraph = useCallback(
    async (opts: {
      scope: TelegraphPublishScope;
      title: string;
      authorName: string;
      editPath?: string;
    }): Promise<TelegraphPublishResult> => {
      const targetMsg = telegraphTargetId
        ? messagesRef.current.find((m) => m.id === telegraphTargetId)
        : null;
      if (opts.scope === 'message' && !targetMsg) {
        return { ok: false, message: t('未找到要发布的消息', 'Target message not found') };
      }

      const {
        buildTelegraphNodesForConversation,
        buildTelegraphNodesForMessage,
        buildTelegraphSlugTitle,
        publishToTelegraph,
      } = await import('../../src/lib/telegraph');

      const curSettings = settingsRef.current;
      const nodes =
        opts.scope === 'conversation'
          ? buildTelegraphNodesForConversation({
              messages: messagesRef.current,
              pageContext: pageRef.current,
              isZh: isZhRef.current,
            })
          : buildTelegraphNodesForMessage({
              message: targetMsg!,
              pageContext: pageRef.current,
              isZh: isZhRef.current,
            });

      const request: TelegraphPublishRequest = {
        title: opts.title,
        slugTitle: buildTelegraphSlugTitle(pageRef.current),
        content: nodes,
        accessToken: curSettings.telegraph.accessToken || undefined,
        authorName: opts.authorName || undefined,
        authorUrl: curSettings.telegraph.authorUrl || undefined,
        editPath: opts.editPath,
      };

      let result: TelegraphPublishResult | undefined;
      try {
        result = (await chrome.runtime.sendMessage({
          type: 'ZEPHYR_PUBLISH_TELEGRAPH',
          request,
        })) as TelegraphPublishResult | undefined;
      } catch {
        result = undefined;
      }
      if (!result || typeof result.ok !== 'boolean') {
        result = await publishToTelegraph(request);
      }

      if (result.ok && result.url && result.path) {
        if (result.createdAccessToken) {
          const latest = settingsRef.current;
          if (!latest.telegraph.accessToken.trim()) {
            handleUpdateSettings({
              ...latest,
              telegraph: {
                ...latest.telegraph,
                accessToken: result.createdAccessToken,
                autoCreatedToken: true,
              },
            });
          }
        }

        const publishInfo: TelegraphPublishInfo = {
          url: result.url,
          path: result.path,
          title: opts.title,
          scope: opts.scope,
          publishedAt: Date.now(),
        };

        if (opts.scope === 'conversation') {
          setSessionTelegraph(publishInfo);
          sessionTelegraphRef.current = publishInfo;
          persistCurrentSession(messagesRef.current, undefined, undefined, undefined, publishInfo);
        } else if (targetMsg) {
          const nextMessages = messagesRef.current.map((m) =>
            m.id === targetMsg.id ? { ...m, telegraph: publishInfo } : m,
          );
          setMessages(nextMessages);
          persistCurrentSession(nextMessages);
        }

        navigator.clipboard.writeText(result.url).catch(() => {});
        pushToast(
          'success',
          opts.editPath
            ? t('已更新 Telegra.ph 页面并复制链接', 'Updated Telegra.ph page & copied link')
            : t('已发布到 Telegra.ph 并复制链接', 'Published to Telegra.ph & copied link'),
          result.url.replace(/^https?:\/\//, ''),
        );
      }

      return result;
    },
    [handleUpdateSettings, persistCurrentSession, pushToast, t, telegraphTargetId],
  );

  const handleFollowUpClick = useCallback(
    (q: string) => {
      // Follow-up chips / IUI "ask" buttons must not silently abort an in-flight generation
      if (hasActiveRequest()) return;
      runChatTurn({ userContent: q });
    },
    [hasActiveRequest, runChatTurn],
  );

  const sessionSources = useMemo(
    () => buildSessionSourcePages(pageContext, extraPages),
    [pageContext, extraPages],
  );
  const pageParagraphs = useMemo(
    () =>
      pageContext && !pageContext.restricted
        ? pageContext.paragraphs
        : sessionSources[0]?.paragraphs || [],
    [pageContext, sessionSources],
  );
  const isMultiTabSession = extraPages.length > 0 && sessionSources.length > 1;
  const hasAnyReadableContext = useMemo(
    () =>
      sessionSources.some(
        (s) => s.charCount > 0 || (s.images && s.images.length > 0),
      ),
    [sessionSources],
  );

  const profileConfigured = isProfileConfigured(activeProfile);
  // A quote belongs to its page: it is not shown in the chat of another one
  const activeQuote =
    quote &&
    !viewingHistory &&
    [pageContext, ...extraPages].some(
      (p) => p && normalizeComparableUrl(p.url) === normalizeComparableUrl(quote.url),
    )
      ? quote
      : null;
  const isLongQuote = activeQuote !== null && activeQuote.chars > MAX_SELECTION_CHARS;
  const defaultSummaryDisplay = localizePromptDisplay(defaultSummaryPrompt, resolvedLocale);
  const isVideoPage = pageContext?.contentType === 'video';
  const isVideoWithoutCaptions =
    isVideoPage &&
    (pageContext?.video?.subtitleSource === 'description' ||
      pageContext?.video?.subtitleSource === 'none');
  const activeWebSearchRoute = useMemo(
    () => resolveWebSearchRoute(settings.webSearch, activeProfile),
    [settings.webSearch, activeProfile],
  );
  const activeWebSearchEnabled =
    paramsOverride.webSearchEnabled ?? settings.webSearch.enabled;
  const showStartPage = settingsLoaded && messages.length === 0;
  const showPageIntro = showStartPage && profileConfigured && hasAnyReadableContext;
  const introExcerpt = useMemo(
    () =>
      pageParagraphs
        .slice(0, 4)
        .map((p) => p.text)
        .join(' ')
        .slice(0, 360),
    [pageParagraphs],
  );

  if (embedBlocked) {
    return null;
  }

  return (
    <I18nProvider locale={resolvedLocale}>
    <div
      className="h-full w-full flex flex-col relative select-text"
      style={{ backgroundColor: 'var(--bg-canvas)' }}
    >
      <ToastStack toasts={toasts} onDismiss={dismissToast} />

      {/* Unified Top Bar (Webpage Context + Utility Actions) */}
      <ContextCard
        page={pageContext}
        extraPages={extraPages}
        previewRequest={previewSourceRequest}
        usageRequest={usageRequest}
        usageRef={contextUsageRef}
        activeProfile={activeProfile}
        maxOutputTokens={paramsOverride.maxTokens ?? activeProfile.maxTokens}
        hideTitle={showPageIntro}
        extracting={extracting}
        hasMessages={messages.length > 0}
        pendingTab={pendingTab}
        pageUpdated={pageUpdate !== null}
        historyBanner={viewingHistory}
        onRefresh={() =>
          extractAndSyncTab({
            tabId: pinnedTabId,
            ignoreCache: true,
            forceSummarize: false,
            preserveExtraPages: true,
          })
        }
        onPickPart={
          !viewingHistory && pageContext && !pageContext.restricted
            ? () => void handlePickPart()
            : undefined
        }
        onLeavePart={() =>
          extractAndSyncTab({ tabId: pageContext?.tabId ?? pinnedTabId, skipAutoSummary: true })
        }
        onClearChat={handleClearChat}
        onOpenHistory={() => {
          setSettingsOpen(false);
          setHistoryOpen(true);
        }}
        onOpenSettings={() => {
          setHistoryOpen(false);
          setSettingsTab('providers');
          setSettingsOpen(true);
        }}
        onPreloadHistory={warmHistoryDrawer}
        onPreloadSettings={warmSettingsDrawer}
        onReturnToCurrentPage={viewingHistory ? handleReturnToCurrentPage : undefined}
        onOpenHistoryUrl={
          viewingHistory && sanitizeHttpUrl(viewingHistory.url)
            ? () => handleOpenOriginalUrl(viewingHistory.url)
            : undefined
        }
        onOpenSourceUrl={handleOpenOriginalUrl}
        onAddPendingTabToChat={handleAddPendingTabToChat}
        onSwitchToPendingTab={(autoSum) => {
          if (!pendingTab) return;
          flushAbortedSessionBeforeSwitch();
          extractAndSyncTab({
            tabId: pendingTab.tabId,
            forceSummarize: autoSum,
          });
        }}
        onDismissPendingTab={() => setPendingTab(null)}
        onUpdateSummary={() =>
          extractAndSyncTab({
            tabId: pageContext?.tabId ?? pinnedTabId,
            ignoreCache: true,
            forceSummarize: true,
            preserveExtraPages: true,
          })
        }
        onDismissPageUpdate={handleDismissPageUpdate}
        onSeekVideo={isVideoPage && !viewingHistory ? handleSeekVideo : undefined}
        floatingExpanded={isFloatingMode ? floatingExpanded : undefined}
        onToggleFloatingExpanded={isFloatingMode ? handleToggleFloatingExpanded : undefined}
        onCloseFloating={isFloatingMode ? handleCloseFloating : undefined}
      />

      {pickingTabId !== null && (
        <div className="shrink-0 px-3 pt-2">
          <div className="ui-note">
            <span className="flex-1">
              {t(
                '在网页上点选要总结的部分，↑↓ 调整范围',
                'Click the part of the page to summarize, ↑↓ to resize',
              )}
            </span>
            <button
              type="button"
              onClick={() => {
                void sendPickStep(pickingTabId, 'stop');
                setPickingTabId(null);
              }}
              className="ui-link"
            >
              {t('取消', 'Cancel')}
            </button>
          </div>
        </div>
      )}

      {missingHostPermission && (
        <div className="shrink-0 px-3 pb-2">
          <div className="ui-note">
            <span className="flex-1">
              {t(
                'Firefox 还没有允许访问网页，授权后才能读取正文和请求 AI 接口。',
                'Firefox has not granted site access yet. It is needed to read pages and call AI APIs.',
              )}
            </span>
            <button
              type="button"
              onClick={() => {
                requestAllUrlsHostPermission().then((granted) => {
                  if (granted) {
                    setMissingHostPermission(false);
                    extractAndSyncTab({ tabId: pinnedTabId, ignoreCache: true, forceSummarize: false });
                  }
                });
              }}
              className="ui-link"
            >
              {t('授权', 'Grant access')}
            </button>
          </div>
        </div>
      )}

      {/* Main Scrollable Area + Floating Scroll Jump Button */}
      <div className="relative flex-1 min-h-0 flex flex-col">
        <main
          ref={scrollContainerRef}
          className={`flex-1 overflow-y-auto px-5 pt-4 ${
            showStartPage ? 'pb-3 flex flex-col' : 'pb-14'
          }`}
        >
        <div className={`ui-col ${showStartPage ? 'flex-1 flex flex-col' : 'space-y-6'}`}>
        {showStartPage ? (
          <m.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0, transition: SPRING_SNAPPY }}
            className="flex-1 w-full flex flex-col"
          >
            {!profileConfigured ? (
              <div className="mt-auto pb-2">
                <FeatherMark className="w-[34px] h-[34px]" />
                <h2 className="mt-3.5 mb-1.5 text-[17px] font-semibold">
                  {t('先连接一个模型', 'Connect a model first')}
                </h2>
                <p className="leading-[1.7]" style={{ color: 'var(--text-muted)' }}>
                  {t(
                    '支持 OpenAI 及兼容接口、Anthropic 和 Gemini。API Key 只保存在这台电脑的浏览器里。',
                    'Works with OpenAI and compatible APIs, Anthropic and Gemini. API keys stay in this browser.',
                  )}
                </p>

                {emptyMagpieProbe?.ok && (
                  <>
                    <div className="ui-group mt-4 mb-3">
                      <div className="ui-row">
                        <div className="min-w-0 flex-1">
                          <div className="font-medium">
                            {t('发现本机的 Magpie', 'Magpie is running on this computer')}
                          </div>
                          <div className="ui-sub font-mono-tabular truncate">
                            {[
                              emptyMagpieProbe.origin.replace(/^https?:\/\//, ''),
                              emptyMagpieProbe.version && `v${emptyMagpieProbe.version}`,
                              emptyMagpieProbe.modelCount
                                ? t(
                                    `${emptyMagpieProbe.modelCount} 个模型`,
                                    `${emptyMagpieProbe.modelCount} models`,
                                  )
                                : '',
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </div>
                        </div>
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: 'var(--success)' }}
                        />
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={connectingEmptyMagpie}
                      onClick={() => handleQuickConnectMagpie()}
                      className="ui-btn ui-btn-pri ui-btn-lg fm-pressable w-full mb-2.5"
                    >
                      {connectingEmptyMagpie
                        ? t('连接中', 'Connecting')
                        : t('连接 Magpie，免填 Key', 'Connect Magpie, no key needed')}
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setSettingsTab('providers');
                    setSettingsOpen(true);
                  }}
                  className={`ui-btn ui-btn-lg fm-pressable w-full ${
                    emptyMagpieProbe?.ok ? '' : 'ui-btn-pri mt-4'
                  }`}
                >
                  {t('填写自己的 API Key', 'Use my own API key')}
                </button>

                {!emptyMagpieProbe?.ok && !hasAnyMagpieProfile && (
                  <div className="mt-3 space-y-2.5">
                    <button
                      type="button"
                      onClick={() => setShowEmptyMagpiePort((v) => !v)}
                      aria-expanded={showEmptyMagpiePort}
                      className="ui-link !whitespace-normal text-left"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {t('Magpie 用了别的端口？按端口连接', 'Magpie on another port? Connect by port')}
                    </button>
                    {showEmptyMagpiePort && (
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={emptyMagpiePortInput}
                          onChange={(e) => setEmptyMagpiePortInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleQuickConnectMagpie(emptyMagpiePortInput || '3425');
                            }
                          }}
                          placeholder={t('端口，如 8765', 'Port, e.g. 8765')}
                          aria-label={t('Magpie 端口', 'Magpie port')}
                          className="ui-input"
                        />
                        <button
                          type="button"
                          disabled={connectingEmptyMagpie}
                          onClick={() => handleQuickConnectMagpie(emptyMagpiePortInput || '3425')}
                          className="ui-btn fm-pressable shrink-0 !h-10"
                        >
                          {connectingEmptyMagpie ? t('连接中', 'Connecting') : t('连接', 'Connect')}
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : hasAnyReadableContext ? (
              <>
                <h1 className="text-[23px] leading-[1.42] font-semibold tracking-[-0.01em] break-words line-clamp-4">
                  {isMultiTabSession
                    ? t(`${sessionSources.length} 个标签页`, `${sessionSources.length} tabs`)
                    : pageContext?.title || sessionSources[0]?.title}
                </h1>
                {isMultiTabSession ? (
                  <ul className="mt-3 space-y-1.5" style={{ color: 'var(--text-muted)' }}>
                    {sessionSources.map((src, idx) => (
                      <li key={`${src.url}-${idx}`} className="flex gap-2.5">
                        <span className="font-mono-tabular shrink-0">{idx + 1}</span>
                        <span className="truncate">{src.title || src.url}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <>
                    {pageContext && !pageContext.restricted && (
                      <div
                        className="mt-2 text-[13px] font-mono-tabular"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {describePage(pageContext, isZh)}
                      </div>
                    )}
                    {introExcerpt && (
                      <p
                        className="mt-4 max-h-[150px] overflow-hidden leading-[1.75] break-words"
                        style={{
                          color: 'var(--text-muted)',
                          maskImage: 'linear-gradient(#000 20%, transparent)',
                        }}
                      >
                        {introExcerpt}
                      </p>
                    )}
                  </>
                )}

                <div className="mt-auto pt-6">
                  <div className="flex gap-2.5">
                    <button
                      type="button"
                      disabled={extracting}
                      onClick={() => runPromptTemplate(defaultSummaryPrompt)}
                      className="ui-btn ui-btn-pri ui-btn-lg fm-pressable flex-1 min-w-0"
                    >
                      <span className="truncate">
                        {isMultiTabSession
                          ? t(
                              `一起总结 ${sessionSources.length} 个标签页`,
                              `Summarize ${sessionSources.length} tabs`,
                            )
                          : isVideoWithoutCaptions
                            ? t('按视频简介总结', 'Summarize the description')
                            : defaultSummaryPrompt.id === BUILTIN_PROMPTS[0].id
                              ? t('总结此页', 'Summarize this page')
                              : defaultSummaryDisplay.name}
                      </span>
                    </button>
                    {isVideoWithoutCaptions && !isMultiTabSession && (
                      <button
                        type="button"
                        disabled={extracting}
                        onClick={() => extractAndSyncTab({ ignoreCache: true, forceSummarize: false })}
                        className="ui-btn ui-btn-lg fm-pressable"
                      >
                        {t('重试字幕', 'Retry captions')}
                      </button>
                    )}
                  </div>
                  <div className="mt-2.5">
                    {allPrompts
                      .filter((tpl) => tpl.id !== defaultSummaryPrompt.id)
                      .slice(0, 3)
                      .map((tpl) => {
                        const display = localizePromptDisplay(tpl, resolvedLocale);
                        return (
                          <button
                            key={tpl.id}
                            type="button"
                            disabled={extracting}
                            onClick={() => runPromptTemplate(tpl)}
                            className="w-full flex items-center gap-2.5 min-h-[42px] text-left cursor-pointer border-t first:border-t-0 disabled:opacity-50"
                            style={{ borderColor: 'var(--border-subtle)' }}
                          >
                            <span className="shrink-0">{display.name}</span>
                            <span className="ui-sub flex-1 min-w-0 truncate">{display.description}</span>
                            <ChevronRight
                              strokeWidth={1.6}
                              className="w-4 h-4 shrink-0"
                              style={{ color: 'var(--text-muted)' }}
                            />
                          </button>
                        );
                      })}
                  </div>
                </div>
              </>
            ) : extracting ? null : (
              <div className="mt-auto pb-2">
                <FeatherMark className="w-[34px] h-[34px]" />
                <h2 className="mt-3.5 mb-1.5 text-[17px] font-semibold">
                  {pageContext?.restricted
                    ? t('浏览器不允许读取这个页面', 'The browser does not allow reading this page')
                    : pageContext
                      ? t('没有读到正文', 'No text found on this page')
                      : t('还没有打开网页', 'No page is open')}
                </h2>
                <p className="leading-[1.7]" style={{ color: 'var(--text-muted)' }}>
                  {t(
                    '可以粘贴文字来提问，或输入 @ 引用其他标签页。',
                    'Paste text to ask about it, or type @ to add other tabs.',
                  )}
                </p>
                {pageContext && !pageContext.restricted && (
                  <button
                    type="button"
                    onClick={() => extractAndSyncTab({ ignoreCache: true, forceSummarize: false })}
                    className="ui-btn fm-pressable mt-4"
                  >
                    {isVideoWithoutCaptions
                      ? t('重试字幕', 'Retry captions')
                      : t('重新读取', 'Read again')}
                  </button>
                )}
              </div>
            )}
          </m.div>
        ) : (
          messages.map((msg, idx) => (
            <ErrorBoundary
              key={msg.id}
              resetKey={msg.content}
              fallback={
                <div className="ui-note !block">
                  <div>{t('这条回答无法显示，下面是原文。', 'This answer cannot be displayed. Its plain text:')}</div>
                  <div className="mt-2 whitespace-pre-wrap break-words">{msg.content}</div>
                </div>
              }
            >
              <StreamingMessage
                message={msg}
                isFirstMessage={idx === 0}
                isVideo={isVideoPage && !isMultiTabSession}
                videoKeyframesEnabled={settings.videoKeyframesEnabled}
                tabId={viewingHistory ? undefined : pageContext?.tabId}
                videoMeta={isMultiTabSession ? undefined : pageContext?.video}
                paragraphs={msg.citationsStale ? NO_PARAGRAPHS : pageParagraphs}
                sources={isMultiTabSession ? sessionSources : undefined}
                showThinkingTrace={settings.showThinkingTrace}
                onCiteClick={handleCiteClick}
                onSeekVideo={isVideoPage && !isMultiTabSession ? handleSeekVideo : undefined}
                onSeekVideoCapture={isVideoPage && !isMultiTabSession ? handleSeekVideoCapture : undefined}
                onFollowUpClick={handleFollowUpClick}
                onRegenerate={handleRegenerate}
                onCopy={handleCopyText}
                onShareTelegraph={setTelegraphTargetId}
                onViewStateChange={handleViewStateChange}
              />
            </ErrorBoundary>
          ))
        )}
        </div>
        </main>

        <div className="pointer-events-none absolute inset-x-0 bottom-2.5 z-20 flex justify-center">
          <AnimatePresence>
            {messages.length > 0 && scrollNavDirection !== 'none' && (
              <m.button
                key="scroll-nav-btn"
                type="button"
                initial={{ opacity: 0, scale: 0.86, y: 6 }}
                animate={{ opacity: 1, scale: 1, y: 0, transition: SPRING_SNAPPY }}
                exit={{ opacity: 0, scale: 0.88, y: 4, transition: { duration: 0.14 } }}
                onClick={handleScrollNavClick}
                title={
                  scrollNavDirection === 'bottom'
                    ? t('回到底部', 'Scroll to bottom')
                    : t('回到顶部', 'Scroll to top')
                }
                aria-label={
                  scrollNavDirection === 'bottom'
                    ? t('回到底部', 'Scroll to bottom')
                    : t('回到顶部', 'Scroll to top')
                }
                className="pointer-events-auto fm-pressable inline-flex items-center justify-center w-[34px] h-[34px] rounded-full cursor-pointer"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  color: 'var(--text-muted)',
                  boxShadow: 'var(--shadow-popover)',
                }}
              >
                {scrollNavDirection === 'bottom' ? (
                  <ArrowDown strokeWidth={1.6} className="w-[17px] h-[17px]" />
                ) : (
                  <ArrowUp strokeWidth={1.6} className="w-[17px] h-[17px]" />
                )}
              </m.button>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* Bottom Composite Prompt Bar */}
      <PromptBar
        profiles={settings.profiles}
        activeProfile={activeProfile}
        allPrompts={allPrompts}
        globalSystemPrompt={settings.globalSystemPrompt}
        pageContext={pageContext}
        extraPages={extraPages}
        availableTabs={availableTabs}
        loadingTabs={loadingTabs}
        attachingTabIds={attachingTabIds}
        multiTabEnabled={!viewingHistory}
        onRequestTabs={handleRequestWindowTabs}
        onToggleAttachTab={handleToggleAttachTab}
        onRemoveExtraPage={handleRemoveExtraPage}
        onOpenSourceUrl={handleOpenOriginalUrl}
        onPreviewSource={(sourceIdx) =>
          setPreviewSourceRequest((prev) => ({
            sourceIdx,
            nonce: (prev?.nonce ?? 0) + 1,
          }))
        }
        messages={messages}
        conversationProtocol={conversationProtocol}
        pendingProtocolSwitch={pendingProtocolSwitch}
        paramsOverride={paramsOverride}
        intelligentUIEnabled={
          paramsOverride.intelligentUIEnabled ?? settings.intelligentUIEnabled
        }
        thinkingEnabled={paramsOverride.thinkingEnabled ?? activeProfile.thinkingEnabled}
        webSearchEnabled={activeWebSearchEnabled}
        webSearchRouteLabel={getWebSearchRouteLabel(activeWebSearchRoute, isZh)}
        webSearchReady={activeWebSearchRoute.mode !== 'unconfigured'}
        isStreaming={isStreaming}
        disabled={extracting}
        refreshingProfileId={refreshingProfileId}
        placeholder={
          messages.length > 0
            ? t('继续提问', 'Ask a follow-up')
            : hasAnyReadableContext
              ? isMultiTabSession
                ? t('问问这几个网页，/ 选提示词', 'Ask about these pages, / for prompts')
                : isVideoPage
                  ? t('问问这个视频，/ 选提示词，@ 引用标签页', 'Ask about this video, / prompts, @ tabs')
                  : t('问问这个网页，/ 选提示词，@ 引用标签页', 'Ask about this page, / prompts, @ tabs')
              : t('粘贴文字来提问', 'Paste text to ask')
        }
        inputRef={inputRef}
        usageRef={contextUsageRef}
        onShowUsage={() => setUsageRequest((n) => n + 1)}
        onSelectModel={handleSelectModel}
        onConfirmProtocolSwitch={handleConfirmProtocolSwitch}
        onCancelProtocolSwitch={() => setPendingProtocolSwitch(null)}
        onRefreshModels={handleRefreshProfileModels}
        onToggleIntelligentUI={() => {
          const curSettings = settingsRef.current;
          const cur = paramsOverride.intelligentUIEnabled ?? curSettings.intelligentUIEnabled;
          const nextVal = !cur;
          handleUpdateSettings({ ...curSettings, intelligentUIEnabled: nextVal });
          if (paramsOverride.intelligentUIEnabled !== undefined) {
            const { intelligentUIEnabled: _drop, ...restOverride } = paramsOverride;
            setParamsOverride(restOverride);
            persistCurrentSession(messagesRef.current, undefined, restOverride);
          }
        }}
        onToggleThinking={() => {
          const curSettings = settingsRef.current;
          const curProfile =
            curSettings.profiles.find((p) => p.id === curSettings.activeProfileId) ||
            curSettings.profiles[0];
          const cur = paramsOverrideRef.current.thinkingEnabled ?? curProfile.thinkingEnabled;
          const nextVal = !cur;
          const nextProfiles = curSettings.profiles.map((p) =>
            p.id === curProfile.id ? { ...p, thinkingEnabled: nextVal } : p,
          );
          handleUpdateSettings({ ...curSettings, profiles: nextProfiles });
          if (paramsOverrideRef.current.thinkingEnabled !== undefined) {
            const { thinkingEnabled: _drop, ...restOverride } = paramsOverrideRef.current;
            setParamsOverride(restOverride);
            paramsOverrideRef.current = restOverride;
            persistCurrentSession(messagesRef.current, undefined, restOverride);
          }
        }}
        onToggleWebSearch={() => {
          const curSettings = settingsRef.current;
          const cur =
            paramsOverrideRef.current.webSearchEnabled ?? curSettings.webSearch.enabled;
          const nextVal = !cur;
          handleUpdateSettings({
            ...curSettings,
            webSearch: { ...curSettings.webSearch, enabled: nextVal },
          });
          if (paramsOverrideRef.current.webSearchEnabled !== undefined) {
            const { webSearchEnabled: _drop, ...restOverride } = paramsOverrideRef.current;
            setParamsOverride(restOverride);
            paramsOverrideRef.current = restOverride;
            persistCurrentSession(messagesRef.current, undefined, restOverride);
          }
          if (nextVal) {
            if (activeWebSearchRoute.mode === 'unconfigured') {
              pushToast(
                'info',
                t('已开启联网搜索（需配置搜索引擎）', 'Web search enabled (setup needed)'),
                t(
                  '前往「设置 → 功能」免费填入 Exa / Tavily Key，或切换支持原生联网的模型',
                  'Add a free Exa / Tavily key in Settings → Features, or switch to a native-search model',
                ),
              );
            } else {
              const label = getWebSearchRouteLabel(activeWebSearchRoute, isZh);
              pushToast(
                'info',
                isZh ? `已开启联网搜索（${label}）` : `Web search enabled (${label})`,
              );
            }
          } else {
            pushToast('info', t('已关闭联网搜索', 'Web search disabled'));
          }
        }}
        onChangeParamsOverride={(next) => {
          // Persist thinkingEnabled directly to the active profile (consistent with the bottom toolbar button)
          if (next.thinkingEnabled !== undefined) {
            const curSettings = settingsRef.current;
            const curProfile =
              curSettings.profiles.find((p) => p.id === curSettings.activeProfileId) ||
              curSettings.profiles[0];
            if (curProfile.thinkingEnabled !== next.thinkingEnabled) {
              const nextProfiles = curSettings.profiles.map((p) =>
                p.id === curProfile.id ? { ...p, thinkingEnabled: next.thinkingEnabled! } : p,
              );
              handleUpdateSettings({ ...curSettings, profiles: nextProfiles });
            }
            const { thinkingEnabled: _drop, ...cleaned } = next;
            setParamsOverride(cleaned);
            paramsOverrideRef.current = cleaned;
            persistCurrentSession(messagesRef.current, undefined, cleaned);
            return;
          }
          setParamsOverride(next);
          paramsOverrideRef.current = next;
          persistCurrentSession(messagesRef.current, undefined, next);
        }}
        onSaveOverrideToProfile={handleSaveOverrideToProfile}
        quote={activeQuote?.text ?? ''}
        onClearQuote={() => setQuote(null)}
        longQuoteChars={isLongQuote ? activeQuote.chars : undefined}
        onSummarizeQuote={
          activeQuote && activeQuote.chars >= MIN_SUMMARY_CHARS
            ? () => void openPart(activeQuote.tabId)
            : undefined
        }
        onSubmitText={(text) => {
          if (isLongQuote && profileConfigured) {
            void openPart(activeQuote.tabId, text);
            return true;
          }
          void runChatTurn({ userContent: joinQuote(activeQuote?.text ?? '', text) });
          if (profileConfigured) setQuote(null);
          return profileConfigured;
        }}
        onTriggerPromptTemplate={(tpl) => runPromptTemplate(tpl)}
        onManagePrompts={() => {
          setHistoryOpen(false);
          setSettingsTab('prompts');
          setSettingsOpen(true);
        }}
        onManageModels={() => {
          setHistoryOpen(false);
          setSettingsTab('providers');
          setSettingsOpen(true);
        }}
        onAbort={abortActiveStream}
      />

      {/* Telegra.ph Share / Publish Confirmation Modal */}
      <TelegraphPublishModal
        open={Boolean(telegraphTargetId && telegraphTargetMessage)}
        defaultTitle={
          telegraphTargetMessage?.telegraph?.title ||
          pageContext?.title ||
          t('Cirrel 网页总结', 'Cirrel Summary')
        }
        defaultAuthorName={settings.telegraph.authorName || 'Cirrel'}
        hasMultipleTurns={publishableConversationCount > 1}
        conversationCount={publishableConversationCount}
        existingMessagePublish={telegraphTargetMessage?.telegraph}
        existingConversationPublish={sessionTelegraph}
        onClose={() => setTelegraphTargetId(null)}
        onPublish={handlePublishTelegraph}
        onCopyUrl={handleCopyText}
      />

      {/* Layered History Drawer (lazy-loaded on first open) */}
      {historyMounted && (
        <Suspense fallback={null}>
          <HistoryDrawer
            open={historyOpen}
            activeSessionKey={
              viewingHistory?.key ||
              multiTabSessionKeyRef.current ||
              (pageContext?.url ? pageSessionKey(pageContext) : '')
            }
            liveTabKey={liveTabUrl ? makeSessionKey(liveTabUrl) : undefined}
            onClose={() => setHistoryOpen(false)}
            onSelectSession={handleSelectHistorySession}
            onOpenOriginalUrl={handleOpenOriginalUrl}
            onDeleteSession={handleDeleteHistorySession}
            onClearAll={handleClearAllHistory}
          />
        </Suspense>
      )}

      {/* Layered Settings Drawer (lazy-loaded on first open) */}
      {settingsMounted && (
        <Suspense fallback={null}>
          <SettingsDrawer
            open={settingsOpen}
            settings={settings}
            initialTab={settingsTab}
            onClose={() => setSettingsOpen(false)}
            onUpdateSettings={handleSettingsDrawerUpdate}
            onChangeDisplayMode={handleChangeDisplayMode}
            onNotify={pushToast}
          />
        </Suspense>
      )}
    </div>
    </I18nProvider>
  );
}
