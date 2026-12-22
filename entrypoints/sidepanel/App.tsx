import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, m } from 'motion/react';
import {
  ArrowDown,
  ArrowUp,
  KeyRound,
  Lock,
  Plug,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import type {
  AppSettings,
  ChatMessage,
  DisplayMode,
  FetchModelsResult,
  HistorySessionItem,
  IUIViewStateEntry,
  LLMImageAttachment,
  LLMProtocol,
  MagpieProbeResult,
  PageContext,
  PromptTemplate,
  ProviderProfile,
  SessionParamsOverride,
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
import { estimateTokens, formatWindowLabel, inferModelContextWindow } from '../../src/lib/contextUsage';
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
  clearAllSessions,
  deleteSession,
  hasPersistableMessages,
  hasSessionForUrl,
  loadSession,
  loadSettings,
  makeSessionKey,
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
import { formatTimestamp } from '../../src/lib/extractors/common';
import {
  getWebSearchRouteLabel,
  resolveWebSearchRoute,
  sanitizeHttpUrl,
} from '../../src/lib/webSearchRouting';
import { ContextCard, type HistoryViewBanner } from '../../src/components/ContextCard';
import { StreamingMessage } from '../../src/components/StreamingMessage';
import { PromptBar, type PendingProtocolSwitch } from '../../src/components/PromptBar';
import { ToastStack } from '../../src/components/ToastStack';
import {
  TelegraphPublishModal,
  type TelegraphPublishScope,
} from '../../src/components/TelegraphPublishModal';
import { useThemeAndFont } from './hooks/useThemeAndFont';
import { useChatStream } from './hooks/useChatStream';
import { cleanHistoryForRequest, markStreamAborted, toLLMMessages, trimHistoryToBudget } from './chatState';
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

interface PendingTabNotice {
  tabId: number;
  url: string;
  title: string;
  favIconUrl?: string;
  hasSavedHistory?: boolean;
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
  const [extracting, setExtracting] = useState(false);
  const [pendingTab, setPendingTab] = useState<PendingTabNotice | null>(null);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [paramsOverride, setParamsOverride] = useState<SessionParamsOverride>({});
  const [sessionProtocol, setSessionProtocol] = useState<LLMProtocol | null>(null);
  const [pendingProtocolSwitch, setPendingProtocolSwitch] =
    useState<PendingProtocolSwitch | null>(null);
  const [activePromptId, setActivePromptId] = useState<string>(DEFAULT_SETTINGS.defaultSummaryPromptId);
  const [refreshingProfileId, setRefreshingProfileId] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [emptyMagpieProbe, setEmptyMagpieProbe] = useState<MagpieProbeResult | null>(null);
  const [connectingEmptyMagpie, setConnectingEmptyMagpie] = useState(false);
  const [showEmptyMagpiePort, setShowEmptyMagpiePort] = useState(false);
  const [emptyMagpiePortInput, setEmptyMagpiePortInput] = useState('');

  const activeSessionKeyRef = useRef<string>('');
  const [liveTabUrl, setLiveTabUrl] = useState<string>('');
  const liveTabRef = useRef<{ tabId?: number; url?: string } | null>(null);
  const pendingOpenHistoryRef = useRef<{ key: string; tabId?: number; expiresAt: number } | null>(
    null,
  );
  const extractSeqRef = useRef<number>(0);
  const sessionOverrideSystemRef = useRef<string | undefined>(undefined);
  const sessionEmbeddedContentRef = useRef<boolean>(false);
  const pageImagesCacheRef = useRef<Map<string, LLMImageAttachment[]>>(new Map());
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const { scrollContainerRef, scrollNavDirection, handleScrollNavClick } = useScrollNav(messages);

  // Refs synced to latest state for async callbacks / port handlers
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const pageRef = useRef(pageContext);
  pageRef.current = pageContext;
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

  const activePrompt = useMemo(
    () => allPrompts.find((p) => p.id === activePromptId) || defaultSummaryPrompt,
    [allPrompts, activePromptId, defaultSummaryPrompt],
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

  useEffect(() => {
    setActivePromptId(settings.defaultSummaryPromptId);
  }, [settings.defaultSummaryPromptId]);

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
    ) => {
      const page = nextPage !== undefined ? nextPage : pageRef.current;
      const historyView = viewingHistoryRef.current;
      const targetUrl = page?.url || historyView?.url || '';
      if (!targetUrl) return;
      const key = historyView?.key || makeSessionKey(targetUrl);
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
      saveSession({
        key,
        tabId: page?.tabId ?? -1,
        url: targetUrl,
        title: page?.title || targetUrl,
        favIconUrl: page?.favIconUrl,
        pageContext: page,
        messages: nextMessages,
        paramsOverride: nextOverride ?? paramsOverrideRef.current,
        sessionProtocol: resolvedProtocol ?? undefined,
        overrideSystem: sessionOverrideSystemRef.current,
        embeddedContent: sessionEmbeddedContentRef.current || undefined,
        contextStripped: historyView?.contextStripped || undefined,
        telegraph: resolvedTelegraph,
        updatedAt: now,
      }).catch(() => {});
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

  useThemeAndFont(settings.fontSize, settings.themeMode, resolvedLocale);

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
  useEffect(() => {
    const targetKey = persistPendingKeyRef.current;
    if (!targetKey) return;
    persistPendingKeyRef.current = null;
    const currentKey = viewingHistoryRef.current?.key || activeSessionKeyRef.current;
    if (!currentKey || targetKey !== currentKey) return;
    persistCurrentSession(messages);
  }, [messages, persistCurrentSession]);

  const {
    abortActiveStream,
    beginRequest,
    isRequestActive,
    hasActiveRequest,
    sendStreamRequest,
  } = useChatStream({ setMessages, requestPersist, isZhRef });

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

  const runChatTurn = useCallback(
    async (opts: {
      userContent: string;
      hiddenUser?: boolean;
      displayPromptId?: string;
      displayPromptName?: string;
      displayPromptBuiltin?: boolean;
      overrideSystem?: string;
      embeddedContent?: boolean;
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
      const effectiveEmbeddedContent =
        opts.embeddedContent !== undefined
          ? opts.embeddedContent
          : sessionEmbeddedContentRef.current;

      const pageImageList = page && !page.restricted ? page.images || [] : [];
      const isImageHeavyPage = pageImageList.length > 0 && (page?.charCount || 0) < 1500;
      const asksAboutVisual =
        /(图|截|画|照片|海报|表格|图表|看下|上面|image|img|pic|picture|screenshot|chart|photo|diagram|visual)/i.test(
          opts.userContent,
        );
      // Anchor page images to the first user message that carried them so multi-turn
      // requests keep a byte-identical multimodal prefix and hit provider prompt caches.
      const anchoredHistoryMsg = history.find((m) => m.role === 'user' && m.hasPageImages);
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
        if (searchRoute.mode === 'native') {
          return { enabled: true, native: true };
        }
        return {
          enabled: true,
          native: false,
          toolEngine: searchRoute.mode,
          toolApiKey:
            searchRoute.mode === 'exa'
              ? curSettings.webSearch.exaApiKey
              : curSettings.webSearch.tavilyApiKey,
          maxResults: curSettings.webSearch.maxResults || 5,
        };
      })();

      const hasPageBodyText = Boolean(page && !page.restricted && page.content.trim().length > 0);
      const hasPageContext = Boolean(
        page && !page.restricted && (hasPageBodyText || pageImageList.length > 0),
      );
      const contextDetailParts: string[] = [];
      if (page && hasPageBodyText) {
        contextDetailParts.push(
          localeRef.current === 'zh-CN'
            ? `${page.paragraphs.length} 段 · ${page.charCount} 字`
            : `${page.paragraphs.length} ¶ · ${page.charCount} chars`,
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
        ...(hasPageContext && page
          ? [
              {
                id: 'step-context',
                label:
                  page.contentType === 'video'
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

      const cleanHistory = cleanHistoryForRequest(history);
      const imageAnchorId = anchoredHistoryMsg?.id ?? (shouldAnchorImagesOnCurrentTurn ? userMsg.id : undefined);

      // Keep systemPrompt & tool schema byte-identical across turns
      // so OpenAI / DeepSeek / Gemini / Claude prompt prefix caching hits reliably.
      const systemPrompt = buildSystemPromptWithContext(
        effectiveOverrideSystem || curSettings.globalSystemPrompt,
        page,
        curSettings.summaryLanguage,
        !effectiveEmbeddedContent,
        effectiveIntelligentUI,
        Boolean(llmWebSearchConfig),
        curSettings.videoKeyframesEnabled,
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
        effectiveEmbeddedContent ? cleanHistory.find((m) => m.role === 'user')?.id : undefined,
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
    [abortActiveStream, beginRequest, isRequestActive, pushToast, sendStreamRequest],
  );

  const runPromptTemplate = useCallback(
    (template: PromptTemplate, explicitPage?: PageContext | null, replaceHistory = false) => {
      setActivePromptId(template.id);
      const page = explicitPage !== undefined ? explicitPage : pageRef.current;
      const curSettings = settingsRef.current;
      const { prompt, embeddedContent } = renderPromptTemplate(
        template,
        page,
        curSettings.summaryLanguage,
      );
      runChatTurn({
        userContent: prompt,
        hiddenUser: true,
        displayPromptId: template.id,
        displayPromptName: template.name,
        displayPromptBuiltin: template.isBuiltin,
        overrideSystem: template.overrideSystem,
        embeddedContent,
        baseHistory: replaceHistory ? [] : messagesRef.current,
        explicitPage: page,
      });
    },
    [runChatTurn],
  );

  const extractAndSyncTab = useCallback(
    async (opts?: { tabId?: number; forceSummarize?: boolean; ignoreCache?: boolean }) => {
      const seq = ++extractSeqRef.current;
      cancelPendingPersist();
      setExtracting(true);
      setPendingTab(null);
      setViewingHistory(null);
      viewingHistoryRef.current = null;
      try {
        const curSettings = settingsRef.current;
        const extracted = (await chrome.runtime.sendMessage({
          type: 'ZEPHYR_EXTRACT_ACTIVE_TAB',
          tabId: opts?.tabId,
          maxChars: curSettings.contextMaxChars,
          preferredLang: mapSummaryLanguageToCode(curSettings.summaryLanguage),
        })) as PageContext | undefined;

        if (seq !== extractSeqRef.current) return;

        if (!extracted || typeof extracted.tabId !== 'number') {
          const manageAddr = getExtensionsManageAddress();
          throw new Error(
            t(
              `后台服务暂未响应，请在扩展管理页（${manageAddr}）刷新 Cirrel 后重试`,
              `Background service did not respond. Reload Cirrel in ${manageAddr} and retry.`,
            ),
          );
        }

        liveTabRef.current = { tabId: extracted.tabId, url: extracted.url };
        setLiveTabUrl(extracted.url);
        setPageContext(extracted);
        pageRef.current = extracted;

        const key = makeSessionKey(extracted.url);
        activeSessionKeyRef.current = key;

        if (!opts?.ignoreCache) {
          const cached = await loadSession(key).catch(() => undefined);
          if (seq !== extractSeqRef.current) return;
          if (cached && hasPersistableMessages(cached.messages) && !opts?.forceSummarize) {
            setMessages(cached.messages);
            setParamsOverride(cached.paramsOverride || {});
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

            // Refresh stored record with the freshly extracted pageContext while preserving original updatedAt
            // so simply revisiting an older page does not bump it to "Today / Just now".
            if (cached.contextStripped || cached.tabId !== extracted.tabId) {
              saveSession(
                {
                  ...cached,
                  key,
                  tabId: extracted.tabId,
                  url: extracted.url,
                  title: extracted.title || cached.title,
                  favIconUrl: extracted.favIconUrl || cached.favIconUrl,
                  pageContext: extracted,
                  contextStripped: undefined,
                  updatedAt: cached.updatedAt || Date.now(),
                },
                { preserveUpdatedAt: true },
              ).catch(() => {});
            }

            if (isRestoredAcrossSession) {
              pushToast(
                'info',
                t('已恢复该网页的历史对话', 'Restored previous chat for this page'),
                t('如需重新总结，可点击右上角清空或按快捷键', 'Clear chat or press shortcut to summarize again'),
              );
            }
            return;
          }
        }

        if (seq !== extractSeqRef.current) return;
        setMessages([]);
        setParamsOverride({});
        setSessionProtocol(null);
        sessionProtocolRef.current = null;
        sessionOverrideSystemRef.current = undefined;
        sessionEmbeddedContentRef.current = false;
        setSessionTelegraph(undefined);
        sessionTelegraphRef.current = undefined;
        setPendingProtocolSwitch(null);

        const profile =
          curSettings.profiles.find((p) => p.id === curSettings.activeProfileId) ||
          curSettings.profiles[0];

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
          (opts?.forceSummarize || (curSettings.autoSummarizeOnOpen && !isVideoWithoutCaptions));

        if (shouldAutoSummarize) {
          const prompts = getAllPrompts(curSettings.customPrompts);
          const summaryTpl =
            prompts.find((p) => p.id === curSettings.defaultSummaryPromptId) ||
            BUILTIN_PROMPTS[0];
          runPromptTemplate(summaryTpl, extracted, true);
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
        }
      }
    },
    [cancelPendingPersist, pushToast, runPromptTemplate],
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
      let targetTabId: number | undefined = pinnedTabId;
      try {
        let pending: { type?: string; tabId?: number; timestamp?: number } | undefined;
        if (chrome.storage?.session?.get) {
          const sessionData = await chrome.storage.session.get('zephyr:pendingCommand');
          pending = sessionData?.['zephyr:pendingCommand'] as
            | { type?: string; tabId?: number; timestamp?: number }
            | undefined;
          if (pending && pending.type === 'SUMMARIZE' && Date.now() - (pending.timestamp || 0) < 6000) {
            if (!pinnedTabId || !pending.tabId || pending.tabId === pinnedTabId) {
              forceSummarize = true;
              targetTabId = pinnedTabId ?? pending.tabId;
              await chrome.storage.session.remove('zephyr:pendingCommand');
            }
          }
        } else {
          const res = (await chrome.runtime.sendMessage({
            type: 'ZEPHYR_CONSUME_PENDING_COMMAND',
            tabId: pinnedTabId,
          })) as { ok?: boolean; pending?: { type?: string; tabId?: number } | null } | undefined;
          if (res?.pending?.type === 'SUMMARIZE') {
            forceSummarize = true;
            targetTabId = pinnedTabId ?? res.pending.tabId;
          }
        }
      } catch {
        // ignore
      }

      unsub = subscribeSettings((next) => {
        setSettings(next);
      });

      await extractAndSyncTab({ tabId: targetTabId, forceSummarize });
    })();

    return () => {
      mounted = false;
      unsub?.();
    };
  }, [extractAndSyncTab, pinnedTabId, verifyFloatingLaunchToken]);

  // Listen to shortcut command while side panel or floating window is already open
  useEffect(() => {
    const onMessage = (message: { type?: string; tabId?: number }) => {
      if (message?.type === 'ZEPHYR_COMMAND_SUMMARIZE') {
        if (pinnedTabId && message.tabId && message.tabId !== pinnedTabId) return;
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
  }, [extractAndSyncTab, pinnedTabId]);

  // Tab switch / navigation awareness (including SPA URL changes on Bilibili & YouTube)
  useEffect(() => {
    // Firefox web-embedded floating iframes lack chrome.tabs (Bug 1443253); they are pinned to pinnedTabId anyway.
    if (!chrome.tabs?.onActivated || !chrome.tabs?.onUpdated) return;
    let debounceTimer: number | undefined;

    const handleTabChange = async (tabId: number) => {
      if (isFloatingMode && pinnedTabId && tabId !== pinnedTabId) return;
      const tab = await chrome.tabs.get(tabId).catch(() => undefined);
      if (!tab?.url) return;
      if (!isFloatingMode && !tab.active) return;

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
        return;
      }

      if (messagesRef.current.length === 0) {
        extractAndSyncTab({ tabId: tab.id });
      } else {
        const saved = await hasSessionForUrl(tab.url).catch(() => undefined);
        // Re-check after async lookup in case the user switched to history or cleared messages
        if (viewingHistoryRef.current || messagesRef.current.length === 0) return;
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
        handleTabChange(tabId);
      } else {
        debounceTimer = window.setTimeout(() => {
          debounceTimer = undefined;
          handleTabChange(tabId);
        }, delayMs);
      }
    };

    const onActivated = (info: chrome.tabs.OnActivatedInfo) => {
      if (isFloatingMode) return;
      scheduleTabChange(info.tabId, 0);
    };

    const onUpdated = (tabId: number, changeInfo: chrome.tabs.OnUpdatedInfo, tab: chrome.tabs.Tab) => {
      if (isFloatingMode && pinnedTabId && tabId !== pinnedTabId) return;
      if ((!isFloatingMode && !tab.active) || !tab.url) return;
      if (changeInfo.status === 'complete') {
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
  }, [extractAndSyncTab, flushAbortedSessionBeforeSwitch, isFloatingMode, pinnedTabId]);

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

  const handleCiteClick = useCallback(
    async (index: number, snippet?: string) => {
      const page = pageRef.current;
      if (viewingHistoryRef.current || !page || page.tabId < 0) {
        pushToast(
          'info',
          t('历史模式无法高亮原文段落', 'Cannot highlight paragraph in history view'),
          t('点击顶部「打开原网页」可回到页面定位', 'Click "Open page" above to jump to the source'),
        );
        return;
      }
      const matchedPara = page.paragraphs.find((p) => p.index === index);
      const seekTime = typeof matchedPara?.startTime === 'number' ? matchedPara.startTime : undefined;
      const res = (await chrome.runtime
        .sendMessage({
          type: 'ZEPHYR_HIGHLIGHT_PARAGRAPH',
          tabId: page.tabId,
          index,
          snippet,
          seekTime,
          postNumber: matchedPara?.postNumber,
          postId: matchedPara?.postId,
          pageUrl: page.url,
        })
        .catch(() => ({ ok: false }))) as { ok?: boolean; superseded?: boolean };
      if (!res?.ok && !res?.superseded) {
        pushToast(
          'info',
          seekTime !== undefined
            ? localeRef.current === 'zh-CN'
              ? `未能跳转至 ${formatTimestamp(seekTime)}`
              : `Could not seek to ${formatTimestamp(seekTime)}`
            : localeRef.current === 'zh-CN'
              ? `未能定位到第 [${index}] 段`
              : `Could not locate paragraph [${index}]`,
          t('原网页标签可能已切换或刷新', 'The original tab may have navigated or reloaded'),
        );
      }
    },
    [pushToast, t],
  );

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
      runChatTurn({
        userContent: prevUser.content,
        hiddenUser: prevUser.hidden,
        displayPromptId: prevUser.displayPromptId,
        displayPromptName: prevUser.displayPromptName,
        displayPromptBuiltin: prevUser.displayPromptBuiltin,
        overrideSystem: sessionOverrideSystemRef.current,
        embeddedContent: sessionEmbeddedContentRef.current,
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
      // If the selected record matches the current live browser tab, switch back to live mode seamlessly
      if (liveTabRef.current?.url && makeSessionKey(liveTabRef.current.url) === item.key) {
        flushAbortedSessionBeforeSwitch();
        extractAndSyncTab({ tabId: liveTabRef.current.tabId ?? pinnedTabId, forceSummarize: false });
        return;
      }

      const seq = ++extractSeqRef.current;
      setExtracting(false);
      flushAbortedSessionBeforeSwitch();
      const session = await loadSession(item.key).catch(() => undefined);
      if (seq !== extractSeqRef.current) return;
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

      const nextHistoryState: ViewingHistoryState = {
        key: session.key,
        url: session.url || item.url,
        savedAt: session.updatedAt || item.updatedAt,
        contextStripped: session.contextStripped,
      };
      activeSessionKeyRef.current = session.key;
      setViewingHistory(nextHistoryState);
      viewingHistoryRef.current = nextHistoryState;
      setPendingTab(null);
      setPendingProtocolSwitch(null);
      setPageContext(archivedPage);
      pageRef.current = archivedPage;
      setMessages(session.messages);
      setParamsOverride(session.paramsOverride || {});
      const cachedProto = session.sessionProtocol ?? null;
      setSessionProtocol(cachedProto);
      sessionProtocolRef.current = cachedProto;
      sessionOverrideSystemRef.current = session.overrideSystem;
      sessionEmbeddedContentRef.current = Boolean(session.embeddedContent);
      setSessionTelegraph(session.telegraph);
      sessionTelegraphRef.current = session.telegraph;
    },
    [extractAndSyncTab, flushAbortedSessionBeforeSwitch, pinnedTabId, pushToast, t],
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

    abortActiveStream({ skipPersist: true });
    cancelPendingPersist();
    setMessages([]);
    setSessionProtocol(null);
    sessionProtocolRef.current = null;
    sessionOverrideSystemRef.current = undefined;
    sessionEmbeddedContentRef.current = false;
    if (activeSessionKeyRef.current) {
      deleteSession(activeSessionKeyRef.current).catch(() => {});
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
    );
  }, [
    abortActiveStream,
    cancelPendingPersist,
    handleUpdateSettings,
    pendingProtocolSwitch,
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

  const pageParagraphs = useMemo(() => pageContext?.paragraphs || [], [pageContext]);

  const profileConfigured = isProfileConfigured(activeProfile);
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
        extracting={extracting}
        hasMessages={messages.length > 0}
        pendingTab={pendingTab}
        historyBanner={viewingHistory}
        onRefresh={() =>
          extractAndSyncTab({ tabId: pinnedTabId, ignoreCache: true, forceSummarize: false })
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
        onSwitchToPendingTab={(autoSum) => {
          if (!pendingTab) return;
          flushAbortedSessionBeforeSwitch();
          extractAndSyncTab({
            tabId: pendingTab.tabId,
            forceSummarize: autoSum,
          });
        }}
        onDismissPendingTab={() => setPendingTab(null)}
        onSeekVideo={isVideoPage && !viewingHistory ? handleSeekVideo : undefined}
        floatingExpanded={isFloatingMode ? floatingExpanded : undefined}
        onToggleFloatingExpanded={isFloatingMode ? handleToggleFloatingExpanded : undefined}
        onCloseFloating={isFloatingMode ? handleCloseFloating : undefined}
      />

      {missingHostPermission && (
        <div
          className="shrink-0 px-4 py-2 border-b flex items-center justify-between gap-2.5 text-[12px]"
          style={{
            backgroundColor: 'var(--bg-subtle)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-secondary)',
          }}
        >
          <span className="leading-snug">
            {t(
              'Firefox 尚未授予网页访问权限，授权后才能自动提取正文与请求 AI 接口。',
              'Firefox has not granted site access yet. Grant permission to read pages and call AI APIs.',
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
            className="fm-pressable shrink-0 px-2.5 py-1 rounded-[7px] text-[11.5px] font-medium cursor-pointer"
            style={{
              backgroundColor: 'var(--btn-primary-bg)',
              color: 'var(--btn-primary-fg)',
            }}
          >
            {t('一键授权', 'Grant access')}
          </button>
        </div>
      )}

      {/* Main Scrollable Area + Floating Scroll Jump Button */}
      <div className="relative flex-1 min-h-0 flex flex-col">
        <main
          ref={scrollContainerRef}
          className={`flex-1 overflow-y-auto px-5 ${
            settingsLoaded && messages.length === 0 ? 'py-6 flex flex-col' : 'pt-4 pb-12'
          }`}
        >
        <div
          className={`w-full ${
            settingsLoaded && messages.length === 0 ? 'flex-1 flex flex-col' : 'space-y-6'
          }`}
        >
        {settingsLoaded && messages.length === 0 ? (
          <m.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0, transition: SPRING_SNAPPY }}
            className="flex-1 w-full flex flex-col items-center justify-center"
          >
            {!profileConfigured ? (
              <div
                className="w-full max-w-[400px] rounded-[12px] border p-3.5 space-y-2.5"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-strong)',
                }}
              >
                <div className="flex items-center gap-2">
                  <KeyRound strokeWidth={1.85} className="w-[18px] h-[18px]" style={{ color: 'var(--text-primary)' }} />
                  <span className="text-[13.5px] font-semibold">
                    {t('配置你的 AI 模型', 'Configure Your AI Model')}
                  </span>
                </div>
                <p
                  className="text-[12px] leading-relaxed"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  {t(
                    '支持 OpenAI（及兼容网关/Ollama）、Anthropic 与 Google Gemini 协议，API Key 仅保存在本地浏览器。',
                    'Supports OpenAI (and compatible gateways / Ollama), Anthropic & Google Gemini. API keys stay locally in your browser.',
                  )}
                </p>
                {emptyMagpieProbe?.ok && (
                  <div
                    className="rounded-[10px] border p-2.5 space-y-2"
                    style={{
                      backgroundColor: 'var(--bg-subtle)',
                      borderColor: 'var(--accent-border)',
                    }}
                  >
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-1.5 flex-wrap text-[12px] font-semibold">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: 'var(--success)' }}
                        />
                        <span>{t('发现本地 Magpie，支持一键配置', 'Local Magpie Detected')}</span>
                        {emptyMagpieProbe.version && (
                          <span
                            className="font-mono-tabular text-[10.5px] font-normal"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            v{emptyMagpieProbe.version}
                          </span>
                        )}
                      </div>
                      <div
                        className="text-[11px] font-mono-tabular pl-3.5"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {emptyMagpieProbe.origin.replace(/^https?:\/\//, '')}
                        {typeof emptyMagpieProbe.modelCount === 'number' &&
                        emptyMagpieProbe.modelCount > 0
                          ? isZh
                            ? ` · 已就绪 ${emptyMagpieProbe.modelCount} 个模型`
                            : ` · ${emptyMagpieProbe.modelCount} models ready`
                          : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={connectingEmptyMagpie}
                      onClick={() => handleQuickConnectMagpie()}
                      className="fm-pressable w-full inline-flex items-center justify-center gap-1.5 py-2 rounded-[9px] text-[12.5px] font-medium cursor-pointer hover:opacity-90 disabled:opacity-55"
                      style={{
                        backgroundColor: 'var(--btn-primary-bg)',
                        color: 'var(--btn-primary-fg)',
                      }}
                    >
                      <Plug strokeWidth={1.9} className="w-3.5 h-3.5" />
                      <span>
                        {connectingEmptyMagpie
                          ? t('连接中...', 'Connecting...')
                          : t('一键配置本地 Magpie（免填 Key）', 'One-Click Connect Magpie (No Key)')}
                      </span>
                    </button>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setSettingsTab('providers');
                    setSettingsOpen(true);
                  }}
                  className={`fm-pressable w-full py-2 rounded-[9px] text-[12.5px] font-medium cursor-pointer ${
                    emptyMagpieProbe?.ok
                      ? 'border hover:bg-[var(--bg-subtle)]'
                      : 'hover:opacity-90'
                  }`}
                  style={
                    emptyMagpieProbe?.ok
                      ? {
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border-strong)',
                          color: 'var(--text-primary)',
                        }
                      : {
                          backgroundColor: 'var(--btn-primary-bg)',
                          color: 'var(--btn-primary-fg)',
                        }
                  }
                >
                  {t('前往配置协议与 API Key', 'Configure Provider & API Key')}
                </button>
                {!emptyMagpieProbe?.ok && !hasAnyMagpieProfile && (
                  <div className="pt-0.5 space-y-1.5">
                    <button
                      type="button"
                      onClick={() => setShowEmptyMagpiePort((v) => !v)}
                      className="w-full text-center text-[11.5px] hover:underline cursor-pointer"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {t(
                        '已运行 Magpie 但修改过端口？指定端口一键连接',
                        'Running Magpie on a custom port? Connect by port',
                      )}
                    </button>
                    {showEmptyMagpiePort && (
                      <div className="flex items-center gap-1.5">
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
                          className="min-w-0 flex-1 rounded-[8px] border px-2.5 py-1.5 text-[12px] font-mono-tabular outline-none focus:border-[var(--accent-border)]"
                          style={{
                            backgroundColor: 'var(--bg-canvas)',
                            borderColor: 'var(--border-subtle)',
                          }}
                        />
                        <button
                          type="button"
                          disabled={connectingEmptyMagpie}
                          onClick={() => handleQuickConnectMagpie(emptyMagpiePortInput || '3425')}
                          className="fm-pressable inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[8px] border text-[12px] font-medium shrink-0 hover:bg-[var(--bg-subtle)] cursor-pointer disabled:opacity-55"
                          style={{
                            borderColor: 'var(--border-strong)',
                            color: 'var(--text-primary)',
                          }}
                        >
                          <Plug strokeWidth={1.85} className="w-3.5 h-3.5" />
                          <span>{connectingEmptyMagpie ? t('探测中...', 'Probing...') : t('连接', 'Connect')}</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : !pageContext?.restricted &&
              pageContext &&
              (pageContext.charCount > 0 || (pageContext.images && pageContext.images.length > 0)) ? (
              <div className="flex flex-col items-center text-center gap-2.5 px-4">
                <div className="flex items-center gap-2 flex-wrap justify-center">
                  <button
                    type="button"
                    disabled={extracting}
                    onClick={() => runPromptTemplate(defaultSummaryPrompt)}
                    className="fm-pressable inline-flex items-center gap-2 px-4 py-2 rounded-[9px] text-[13px] font-medium cursor-pointer hover:opacity-90 disabled:opacity-50"
                    style={{
                      backgroundColor: 'var(--btn-primary-bg)',
                      color: 'var(--btn-primary-fg)',
                    }}
                  >
                    <Sparkles strokeWidth={1.85} className="w-4 h-4" />
                    <span>
                      {isVideoWithoutCaptions
                        ? t('按视频简介总结', 'Summarize description')
                        : defaultSummaryDisplay.name}
                    </span>
                  </button>
                  {isVideoWithoutCaptions && (
                    <button
                      type="button"
                      disabled={extracting}
                      onClick={() => extractAndSyncTab({ ignoreCache: true, forceSummarize: false })}
                      className="fm-pressable inline-flex items-center gap-1.5 px-3 py-2 rounded-[9px] border text-[12.5px] font-medium cursor-pointer hover:bg-[var(--bg-subtle)] disabled:opacity-50"
                      style={{
                        borderColor: 'var(--border-strong)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      <RefreshCw strokeWidth={1.85} className="w-3.5 h-3.5" />
                      <span>{t('重试字幕', 'Retry captions')}</span>
                    </button>
                  )}
                </div>
                <span className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                  {isZh ? (
                    <>
                      或直接提问，输入 <span className="font-mono-tabular">/</span> 调用自定义提示词
                    </>
                  ) : (
                    <>
                      Or ask directly, type <span className="font-mono-tabular">/</span> for prompt templates
                    </>
                  )}
                </span>
              </div>
            ) : pageContext?.restricted ? (
              <div className="flex flex-col items-center text-center gap-2.5 px-5 max-w-[340px]">
                <span
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-[12px] font-medium"
                  style={{
                    backgroundColor: 'var(--warning-soft)',
                    borderColor: 'var(--warning-border)',
                    color: 'var(--warning)',
                  }}
                >
                  <Lock strokeWidth={1.9} className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {t('受限页面 · 无法自动读取正文', 'Restricted page · Cannot read content')}
                  </span>
                </span>
                <p
                  className="text-[12px] leading-relaxed"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  {isZh ? (
                    <>
                      可直接粘贴文本提问，或输入 <span className="font-mono-tabular">/</span> 选择提示词模板
                    </>
                  ) : (
                    <>
                      Paste text directly to ask, or type <span className="font-mono-tabular">/</span> for prompts
                    </>
                  )}
                </p>
              </div>
            ) : (
              <div
                className="text-center text-[12px] px-4 space-y-2.5"
                style={{ color: 'var(--text-muted)' }}
              >
                {isVideoWithoutCaptions && (
                  <div>
                    <button
                      type="button"
                      disabled={extracting}
                      onClick={() => extractAndSyncTab({ ignoreCache: true, forceSummarize: false })}
                      className="fm-pressable inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[9px] border text-[12.5px] font-medium cursor-pointer hover:bg-[var(--bg-subtle)] disabled:opacity-50"
                      style={{
                        borderColor: 'var(--border-strong)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      <RefreshCw strokeWidth={1.85} className="w-3.5 h-3.5" />
                      <span>{t('重新获取视频字幕', 'Retry video captions')}</span>
                    </button>
                  </div>
                )}
                <div>
                  {isZh ? (
                    <>
                      可直接粘贴文本提问，或输入 <span className="font-mono-tabular">/</span> 选择提示词模板
                    </>
                  ) : (
                    <>
                      Paste text directly to ask, or type <span className="font-mono-tabular">/</span> for prompts
                    </>
                  )}
                </div>
              </div>
            )}
          </m.div>
        ) : (
          messages.map((msg, idx) => (
            <StreamingMessage
              key={msg.id}
              message={msg}
              isFirstMessage={idx === 0}
              isVideo={isVideoPage}
              videoKeyframesEnabled={settings.videoKeyframesEnabled}
              tabId={viewingHistory ? undefined : pageContext?.tabId}
              videoMeta={pageContext?.video}
              paragraphs={pageParagraphs}
              showThinkingTrace={settings.showThinkingTrace}
              onCiteClick={handleCiteClick}
              onSeekVideo={isVideoPage ? handleSeekVideo : undefined}
              onSeekVideoCapture={isVideoPage ? handleSeekVideoCapture : undefined}
              onFollowUpClick={handleFollowUpClick}
              onRegenerate={handleRegenerate}
              onCopy={handleCopyText}
              onShareTelegraph={(messageId) => setTelegraphTargetId(messageId)}
              onViewStateChange={handleViewStateChange}
            />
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
                className="pointer-events-auto fm-pressable inline-flex items-center justify-center w-8 h-8 rounded-full border cursor-pointer hover:bg-[var(--bg-subtle)]"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-primary)',
                  boxShadow: 'var(--shadow-popover)',
                }}
              >
                {scrollNavDirection === 'bottom' ? (
                  <ArrowDown strokeWidth={1.9} className="w-4 h-4" />
                ) : (
                  <ArrowUp strokeWidth={1.9} className="w-4 h-4" />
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
        activePrompt={activePrompt}
        globalSystemPrompt={settings.globalSystemPrompt}
        pageContext={pageContext}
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
          viewingHistory
            ? viewingHistory.contextStripped
              ? t(
                  '基于历史对话继续追问，或打开原网页重新载入正文...',
                  'Ask follow-ups on this saved chat, or open the page to reload full text...',
                )
              : t(
                  '针对此历史记录继续提问，或输入 / 选择提示词...',
                  'Continue asking about this history record, or type / for prompts...',
                )
            : pageContext?.restricted
              ? t(
                  '当前为受限页面，可直接粘贴文本提问，或输入 / 选择提示词...',
                  'Restricted page — paste text to ask, or type / for prompts...',
                )
              : isVideoPage
                ? t(
                    '针对当前视频继续提问，或输入 / 选择提示词...',
                    'Ask about this video, or type / to choose a prompt...',
                  )
                : t(
                    '针对当前网页继续提问，或输入 / 选择提示词...',
                    'Ask about this page, or type / to choose a prompt...',
                  )
        }
        inputRef={inputRef}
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
          pushToast(
            'info',
            nextVal
              ? t('已开启智能视图（Intelligent UI）', 'Intelligent UI enabled')
              : t('已切换为纯文本模式', 'Switched to plain Markdown mode'),
          );
        }}
        onToggleThinking={() => {
          const cur = paramsOverride.thinkingEnabled ?? activeProfile.thinkingEnabled;
          const nextVal = !cur;
          const nextOverride = { ...paramsOverride, thinkingEnabled: nextVal };
          setParamsOverride(nextOverride);
          persistCurrentSession(messagesRef.current, undefined, nextOverride);
          pushToast(
            'info',
            nextVal
              ? t('已开启深度思考（Thinking）', 'Deep thinking enabled')
              : t('已关闭深度思考', 'Deep thinking disabled'),
          );
        }}
        onToggleWebSearch={() => {
          const curSettings = settingsRef.current;
          const cur = paramsOverride.webSearchEnabled ?? curSettings.webSearch.enabled;
          const nextVal = !cur;
          handleUpdateSettings({
            ...curSettings,
            webSearch: { ...curSettings.webSearch, enabled: nextVal },
          });
          if (paramsOverride.webSearchEnabled !== undefined) {
            const { webSearchEnabled: _drop, ...restOverride } = paramsOverride;
            setParamsOverride(restOverride);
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
          setParamsOverride(next);
          persistCurrentSession(messagesRef.current, undefined, next);
        }}
        onSaveOverrideToProfile={handleSaveOverrideToProfile}
        onSubmitText={(text) => runChatTurn({ userContent: text })}
        onTriggerPromptTemplate={(tpl) => runPromptTemplate(tpl)}
        onManagePrompts={() => {
          setHistoryOpen(false);
          setSettingsTab('prompts');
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
        hasCustomToken={Boolean(
          settings.telegraph.accessToken.trim() && !settings.telegraph.autoCreatedToken,
        )}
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
              viewingHistory?.key || (pageContext?.url ? makeSessionKey(pageContext.url) : '')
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
