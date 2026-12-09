import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  KeyRound,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import type {
  AppSettings,
  ChatMessage,
  DisplayMode,
  FetchModelsResult,
  LLMChatMessage,
  LLMImageAttachment,
  LLMProtocol,
  PageContext,
  PromptTemplate,
  ProviderProfile,
  RuntimePortClientMessage,
  RuntimePortServerMessage,
  SessionParamsOverride,
  ToastItem,
  ToastType,
} from '../../src/types';
import {
  BUILTIN_PROMPTS,
  DEFAULT_SETTINGS,
  FONT_SIZE_OPTIONS,
  PROTOCOL_META,
  formatTokenPreset,
  isProfileConfigured,
} from '../../src/lib/defaults';
import { formatWindowLabel, inferModelContextWindow } from '../../src/lib/contextUsage';
import {
  I18nProvider,
  localizePromptDisplay,
  resolveUILocale,
} from '../../src/lib/i18n';
import {
  buildSystemPromptWithContext,
  extractFollowUps,
  getAllPrompts,
  renderPromptTemplate,
} from '../../src/lib/prompts';
import {
  deleteSession,
  loadSessions,
  loadSettings,
  makeSessionKey,
  normalizeComparableUrl,
  saveSession,
  saveSettings,
  subscribeSettings,
} from '../../src/lib/storage';
import { SPRING_SNAPPY } from '../../src/lib/motion';
import { formatTimestamp } from '../../src/lib/extractors/common';
import { fetchProviderModels } from '../../src/lib/llm';
import {
  buildWebSearchQuery,
  executeExternalWebSearch,
  formatWebSearchContext,
  getWebSearchRouteLabel,
  mergeWebSources,
  resolveWebSearchRoute,
  type WebSearchResult,
} from '../../src/lib/webSearch';
import { preparePageImageAttachments } from '../../src/lib/imageFetch';
import { ContextCard } from '../../src/components/ContextCard';
import { StreamingMessage } from '../../src/components/StreamingMessage';
import { PromptBar, type PendingProtocolSwitch } from '../../src/components/PromptBar';
import { SettingsDrawer } from '../../src/components/SettingsDrawer';
import { ToastStack } from '../../src/components/ToastStack';

interface PendingTabNotice {
  tabId: number;
  url: string;
  title: string;
  favIconUrl?: string;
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
  const { isFloatingMode, pinnedTabId, initialWindowId } = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    const floating = params.get('mode') === 'floating';
    const rawTabId = Number(params.get('tabId'));
    const rawWindowId = Number(params.get('windowId'));
    return {
      isFloatingMode: floating,
      pinnedTabId: floating && Number.isFinite(rawTabId) && rawTabId > 0 ? rawTabId : undefined,
      initialWindowId:
        floating && Number.isFinite(rawWindowId) && rawWindowId > 0 ? rawWindowId : undefined,
    };
  }, []);
  const currentWindowIdRef = useRef<number | undefined>(initialWindowId);

  useEffect(() => {
    if (currentWindowIdRef.current) return;
    chrome.windows
      ?.getCurrent()
      .then((win) => {
        if (typeof win?.id === 'number' && win.id > 0) {
          currentWindowIdRef.current = win.id;
        }
      })
      .catch(() => {});
  }, []);

  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<'providers' | 'prompts' | 'general'>('providers');
  const [floatingExpanded, setFloatingExpanded] = useState(false);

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

  const portRef = useRef<chrome.runtime.Port | null>(null);
  const activeRequestIdRef = useRef<string | null>(null);
  const activeAssistantIdRef = useRef<string | null>(null);
  const activeSessionKeyRef = useRef<string>('');
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const prevMsgCountRef = useRef(0);
  const pageImagesCacheRef = useRef<Map<string, LLMImageAttachment[]>>(new Map());
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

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
    ) => {
      const page = nextPage !== undefined ? nextPage : pageRef.current;
      if (!page || !page.url) return;
      const key = makeSessionKey(page.tabId, page.url);
      activeSessionKeyRef.current = key;
      const resolvedProtocol =
        nextProtocol !== undefined ? nextProtocol : sessionProtocolRef.current;
      saveSession({
        key,
        tabId: page.tabId,
        url: page.url,
        title: page.title,
        favIconUrl: page.favIconUrl,
        pageContext: page,
        messages: nextMessages,
        paramsOverride: nextOverride ?? paramsOverrideRef.current,
        sessionProtocol: resolvedProtocol ?? undefined,
        updatedAt: Date.now(),
      }).catch(() => {});
    },
    [],
  );

  // Apply reading font size CSS token live
  useEffect(() => {
    const matched =
      FONT_SIZE_OPTIONS.find((opt) => opt.id === settings.fontSize) || FONT_SIZE_OPTIONS[1];
    document.documentElement.style.setProperty('--zephyr-content-font-size', `${matched.px}px`);
  }, [settings.fontSize]);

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

  // Sync <html lang> to resolved UI locale
  useEffect(() => {
    document.documentElement.lang = resolvedLocale;
  }, [resolvedLocale]);

  // Follow Chrome / OS dark-light mode live (or apply manual light/dark override)
  useEffect(() => {
    const mode = settings.themeMode || 'system';
    const mq = window.matchMedia('(prefers-color-scheme: dark)');

    const applyTheme = () => {
      const resolved = mode === 'system' ? (mq.matches ? 'dark' : 'light') : mode;
      document.documentElement.dataset.theme = resolved;
      document.documentElement.style.colorScheme = resolved;
    };

    applyTheme();
    if (mode !== 'system') return;

    mq.addEventListener('change', applyTheme);
    return () => mq.removeEventListener('change', applyTheme);
  }, [settings.themeMode]);

  // Keep first-turn summaries anchored at the top so the user starts reading from the overview,
  // and only scroll down on multi-turn follow-ups when a new turn starts or user is already at bottom.
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;

    const prevCount = prevMsgCountRef.current;
    prevMsgCountRef.current = messages.length;

    const visibleMessages = messages.filter((m) => !m.hidden);
    if (visibleMessages.length <= 1) {
      if (prevCount === 0 && messages.length > 0) {
        el.scrollTop = 0;
      }
      return;
    }

    const isNewTurn = messages.length > prevCount;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (isNewTurn || distanceFromBottom < 48) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages]);

  // Connect persistent streaming port to background service worker
  const ensurePort = useCallback((): chrome.runtime.Port => {
    if (portRef.current) return portRef.current;
    const port = chrome.runtime.connect({ name: 'zephyr-llm-stream' });

    port.onMessage.addListener((msg: RuntimePortServerMessage) => {
      if (msg.type !== 'STREAM_EVENT') return;
      if (msg.requestId !== activeRequestIdRef.current) return;

      const assistantId = activeAssistantIdRef.current;
      if (!assistantId) return;

      const { event } = msg;

      if (event.type === 'thinking') {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? { ...m, thinking: (m.thinking || '') + event.delta }
              : m,
          ),
        );
      } else if (event.type === 'text') {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? { ...m, content: m.content + event.delta }
              : m,
          ),
        );
      } else if (event.type === 'web_sources') {
        setMessages((prev) =>
          prev.map((m) => {
            if (m.id !== assistantId) return m;
            const mergedSources = mergeWebSources(m.webSources, event.sources);
            const queryText =
              event.queries && event.queries.length > 0
                ? event.queries.join(' · ')
                : m.webSearchQuery;
            const prevSteps = m.steps || [];
            const hasSearchStep = prevSteps.some((s) => s.id === 'step-web-search');
            const detailText =
              mergedSources.length > 0
                ? localeRef.current === 'zh-CN'
                  ? `${mergedSources.length} 篇外部来源${queryText ? ` · ${queryText.slice(0, 40)}` : ''}`
                  : `${mergedSources.length} web sources${queryText ? ` · ${queryText.slice(0, 40)}` : ''}`
                : queryText;
            const nextSteps = hasSearchStep
              ? prevSteps.map((s) =>
                  s.id === 'step-web-search'
                    ? {
                        ...s,
                        detail: detailText,
                        status: mergedSources.length > 0 ? ('done' as const) : s.status,
                      }
                    : s,
                )
              : [
                  ...prevSteps.slice(0, Math.max(0, prevSteps.length - 1)),
                  {
                    id: 'step-web-search',
                    label: localeRef.current === 'zh-CN' ? '模型联网检索' : 'Native web search',
                    detail: detailText,
                    status: mergedSources.length > 0 ? ('done' as const) : ('running' as const),
                  },
                  ...prevSteps.slice(Math.max(0, prevSteps.length - 1)),
                ];
            return {
              ...m,
              webSources: mergedSources,
              webSearchQuery: queryText,
              steps: nextSteps,
            };
          }),
        );
      } else if (event.type === 'usage') {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  usage: {
                    inputTokens: event.usage.inputTokens ?? m.usage?.inputTokens,
                    outputTokens: event.usage.outputTokens ?? m.usage?.outputTokens,
                    cachedInputTokens:
                      event.usage.cachedInputTokens ?? m.usage?.cachedInputTokens,
                  },
                }
              : m,
          ),
        );
      } else if (event.type === 'done') {
        activeRequestIdRef.current = null;
        activeAssistantIdRef.current = null;
        setMessages((prev) => {
          const updated = prev.map((m) => {
            if (m.id !== assistantId) return m;
            const { cleanText, followUps } = extractFollowUps(m.content);
            const durationMs = Date.now() - m.createdAt;
            return {
              ...m,
              content: cleanText,
              followUps,
              status: 'done' as const,
              durationMs,
              steps: m.steps?.map((s) =>
                s.status === 'running' ? { ...s, status: 'done' as const, durationMs } : s,
              ),
            };
          });
          persistCurrentSession(updated);
          return updated;
        });
      } else if (event.type === 'error') {
        activeRequestIdRef.current = null;
        activeAssistantIdRef.current = null;
        const isAborted = event.code === 'ABORTED';
        setMessages((prev) => {
          const updated = prev.map((m) => {
            if (m.id !== assistantId) return m;
            const durationMs = Date.now() - m.createdAt;
            return {
              ...m,
              status: isAborted ? ('aborted' as const) : ('error' as const),
              error: isAborted ? undefined : event.message,
              durationMs,
              steps: m.steps?.map((s) =>
                s.status === 'running'
                  ? { ...s, status: isAborted ? ('done' as const) : ('error' as const), durationMs }
                  : s,
              ),
            };
          });
          persistCurrentSession(updated);
          return updated;
        });
      }
    });

    port.onDisconnect.addListener(() => {
      portRef.current = null;
    });

    portRef.current = port;
    return port;
  }, [persistCurrentSession]);

  useEffect(() => {
    return () => {
      portRef.current?.disconnect();
      portRef.current = null;
    };
  }, []);

  const abortActiveStream = useCallback(() => {
    const reqId = activeRequestIdRef.current;
    const assistantId = activeAssistantIdRef.current;
    if (!reqId) return;
    activeRequestIdRef.current = null;
    activeAssistantIdRef.current = null;
    try {
      const msg: RuntimePortClientMessage = { type: 'ABORT_STREAM', requestId: reqId };
      portRef.current?.postMessage(msg);
    } catch {
      // ignore
    }
    if (assistantId) {
      setMessages((prev) => {
        const updated = prev.map((m) =>
          m.id === assistantId && m.status === 'streaming'
            ? {
                ...m,
                status: 'aborted' as const,
                durationMs: Date.now() - m.createdAt,
                steps: m.steps?.map((s) =>
                  s.status === 'running' ? { ...s, status: 'done' as const } : s,
                ),
              }
            : m,
        );
        persistCurrentSession(updated);
        return updated;
      });
    }
  }, [persistCurrentSession]);

  const handleUpdateSettings = useCallback((next: AppSettings) => {
    setSettings(next);
    saveSettings(next).catch(() => {});
  }, []);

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
      const now = Date.now();
      const userMsg: ChatMessage = {
        id: `user-${now}`,
        role: 'user',
        content: opts.userContent,
        hidden: opts.hiddenUser,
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
      const shouldRunExternalSearch =
        effectiveWebSearchEnabled &&
        !opts.hiddenUser &&
        (searchRoute.mode === 'exa' || searchRoute.mode === 'tavily');
      const shouldEnableNativeSearch =
        effectiveWebSearchEnabled && searchRoute.mode === 'native';
      const externalQuery = shouldRunExternalSearch
        ? buildWebSearchQuery(opts.userContent, page)
        : '';

      const pageImageList = page && !page.restricted ? page.images || [] : [];
      const isImageHeavyPage = pageImageList.length > 0 && (page?.charCount || 0) < 1500;
      const asksAboutVisual =
        /(图|截|画|照片|海报|表格|图表|看下|上面|image|img|pic|picture|screenshot|chart|photo|diagram|visual)/i.test(
          opts.userContent,
        );
      const shouldAttachImages =
        pageImageList.length > 0 &&
        (history.length === 0 || Boolean(opts.hiddenUser) || isImageHeavyPage || asksAboutVisual);
      const maxImagesToAttach = isImageHeavyPage ? 6 : 4;

      const hasPageContext = Boolean(
        page && !page.restricted && (page.charCount > 0 || pageImageList.length > 0),
      );
      const contextDetailParts: string[] = [];
      if (page && page.charCount > 0) {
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
        ...(shouldAttachImages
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
        ...(shouldRunExternalSearch
          ? [
              {
                id: 'step-web-search',
                label:
                  localeRef.current === 'zh-CN'
                    ? `联网检索 (${searchRoute.mode === 'exa' ? 'Exa' : 'Tavily'})`
                    : `Searching web (${searchRoute.mode === 'exa' ? 'Exa' : 'Tavily'})`,
                detail: externalQuery.slice(0, 60),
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
        webSearchQuery: externalQuery || undefined,
        status: 'streaming',
        createdAt: Date.now(),
        modelLabel: effectiveProfile.model,
      };

      const nextMessages = [...history, userMsg, assistantMsg];
      setMessages(nextMessages);
      activeRequestIdRef.current = requestId;
      activeAssistantIdRef.current = assistantId;

      // Load & compress page images (cached per page URL + count) when multimodal context is needed
      let attachedImages: LLMImageAttachment[] = [];
      if (shouldAttachImages && page) {
        const imgCacheKey = `${normalizeComparableUrl(page.url)}::${maxImagesToAttach}::${pageImageList.length}`;
        const cachedImgs = pageImagesCacheRef.current.get(imgCacheKey);
        if (cachedImgs) {
          attachedImages = cachedImgs;
        } else {
          let imgRes: { ok?: boolean; attachments?: LLMImageAttachment[] } | undefined;
          try {
            imgRes = (await chrome.runtime.sendMessage({
              type: 'ZEPHYR_FETCH_PAGE_IMAGES',
              images: pageImageList,
              maxCount: maxImagesToAttach,
            })) as { ok?: boolean; attachments?: LLMImageAttachment[] } | undefined;
          } catch {
            imgRes = undefined;
          }
          if (imgRes?.ok && Array.isArray(imgRes.attachments)) {
            attachedImages = imgRes.attachments;
          } else {
            attachedImages = await preparePageImageAttachments(pageImageList, maxImagesToAttach);
          }
          if (attachedImages.length > 0) {
            if (pageImagesCacheRef.current.size >= 8) {
              const oldestKey = pageImagesCacheRef.current.keys().next().value;
              if (oldestKey) pageImagesCacheRef.current.delete(oldestKey);
            }
            pageImagesCacheRef.current.set(imgCacheKey, attachedImages);
          }
        }

        if (activeRequestIdRef.current !== requestId) {
          return;
        }

        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? {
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
                              : t('未能读取到可用图片，仅按文本继续', 'No readable images; continuing with text'),
                        }
                      : s,
                  ),
                }
              : m,
          ),
        );
      }

      let webSearchContextBlock = '';
      if (shouldRunExternalSearch && (searchRoute.mode === 'exa' || searchRoute.mode === 'tavily')) {
        const engine = searchRoute.mode;
        const searchApiKey =
          engine === 'exa' ? curSettings.webSearch.exaApiKey : curSettings.webSearch.tavilyApiKey;
        let searchRes: WebSearchResult | undefined;
        try {
          searchRes = (await chrome.runtime.sendMessage({
            type: 'ZEPHYR_WEB_SEARCH',
            engine,
            apiKey: searchApiKey,
            query: externalQuery,
            maxResults: curSettings.webSearch.maxResults || 5,
          })) as WebSearchResult | undefined;
        } catch {
          searchRes = undefined;
        }
        if (!searchRes || typeof searchRes.ok !== 'boolean') {
          searchRes = await executeExternalWebSearch({
            engine,
            apiKey: searchApiKey,
            query: externalQuery,
            maxResults: curSettings.webSearch.maxResults || 5,
          });
        }

        // Abort if user cancelled or started a newer request while searching
        if (activeRequestIdRef.current !== requestId) {
          return;
        }

        if (searchRes.ok && searchRes.sources.length > 0) {
          webSearchContextBlock = formatWebSearchContext(externalQuery, searchRes.sources);
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? {
                    ...m,
                    webSources: searchRes!.sources,
                    steps: m.steps?.map((s) =>
                      s.id === 'step-web-search'
                        ? {
                            ...s,
                            status: 'done' as const,
                            durationMs: searchRes!.latencyMs,
                            detail:
                              localeRef.current === 'zh-CN'
                                ? `已找到 ${searchRes!.sources.length} 篇来源 (${searchRes!.latencyMs}ms)`
                                : `Found ${searchRes!.sources.length} sources (${searchRes!.latencyMs}ms)`,
                          }
                        : s,
                    ),
                  }
                : m,
            ),
          );
        } else {
          const failNote = searchRes.ok
            ? t('未检索到相关外部结果，按当前上下文继续回答', 'No external results found; continuing with page context')
            : searchRes.message || t('联网检索失败，已降级为普通回答', 'Web search failed; continuing without web results');
          if (!searchRes.ok) {
            pushToast('info', t('联网检索未成功，已继续回答', 'Web search failed; continuing'), searchRes.message);
          }
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? {
                    ...m,
                    steps: m.steps?.map((s) =>
                      s.id === 'step-web-search'
                        ? {
                            ...s,
                            status: searchRes!.ok ? ('done' as const) : ('error' as const),
                            durationMs: searchRes!.latencyMs,
                            detail: failNote,
                          }
                        : s,
                    ),
                  }
                : m,
            ),
          );
        }
      }

      const llmMessages: LLMChatMessage[] = [...history, userMsg]
        .filter((m) => m.status === 'done' || m.role === 'user')
        .filter((m) => m.content.trim().length > 0)
        .map((m, idx, arr) => {
          if (idx === arr.length - 1 && m.role === 'user') {
            const withSearch = webSearchContextBlock ? `${m.content}${webSearchContextBlock}` : m.content;
            return {
              role: m.role,
              content: withSearch,
              images: attachedImages.length > 0 ? attachedImages : undefined,
            };
          }
          return { role: m.role, content: m.content };
        });

      // Keep systemPrompt byte-identical across turns (same webSearch & page flags)
      // so OpenAI / DeepSeek / Gemini / Claude prompt prefix caching hits reliably.
      const systemPrompt = buildSystemPromptWithContext(
        opts.overrideSystem || curSettings.globalSystemPrompt,
        page,
        curSettings.summaryLanguage,
        !opts.embeddedContent,
        effectiveIntelligentUI,
        effectiveWebSearchEnabled && searchRoute.mode !== 'unconfigured',
      );

      const port = ensurePort();
      const portMsg: RuntimePortClientMessage = {
        type: 'STREAM_CHAT',
        payload: {
          requestId,
          profile: effectiveProfile,
          systemPrompt,
          messages: llmMessages,
          webSearch: shouldEnableNativeSearch ? { enabled: true, native: true } : undefined,
        },
      };
      port.postMessage(portMsg);
    },
    [abortActiveStream, ensurePort, pushToast],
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
      setExtracting(true);
      setPendingTab(null);
      try {
        const curSettings = settingsRef.current;
        const extracted = (await chrome.runtime.sendMessage({
          type: 'ZEPHYR_EXTRACT_ACTIVE_TAB',
          tabId: opts?.tabId,
          maxChars: curSettings.contextMaxChars,
          preferredLang: mapSummaryLanguageToCode(curSettings.summaryLanguage),
        })) as PageContext | undefined;

        if (!extracted || typeof extracted.tabId !== 'number') {
          throw new Error(
            t(
              '后台服务暂未响应，请在扩展管理页刷新 Zephyr 后重试',
              'Background service did not respond. Reload Zephyr in chrome://extensions and retry.',
            ),
          );
        }

        setPageContext(extracted);
        pageRef.current = extracted;

        const key = makeSessionKey(extracted.tabId, extracted.url);
        activeSessionKeyRef.current = key;

        if (!opts?.ignoreCache) {
          const sessions = await loadSessions();
          const cached = sessions[key];
          if (cached && cached.messages.length > 0 && !opts?.forceSummarize) {
            setMessages(cached.messages);
            setParamsOverride(cached.paramsOverride || {});
            const cachedProto = cached.sessionProtocol ?? null;
            setSessionProtocol(cachedProto);
            sessionProtocolRef.current = cachedProto;
            setPendingProtocolSwitch(null);
            return;
          }
        }

        setMessages([]);
        setParamsOverride({});
        setSessionProtocol(null);
        sessionProtocolRef.current = null;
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
        pushToast(
          'error',
          t('提取网页失败', 'Failed to extract page'),
          err instanceof Error ? err.message : String(err),
        );
      } finally {
        setExtracting(false);
      }
    },
    [pushToast, runPromptTemplate],
  );

  // Initial load: settings + pending shortcut command + active tab context
  useEffect(() => {
    let mounted = true;
    (async () => {
      const loaded = await loadSettings();
      if (!mounted) return;
      setSettings(loaded);
      settingsRef.current = loaded;
      setSettingsLoaded(true);

      let forceSummarize = false;
      let targetTabId: number | undefined = pinnedTabId;
      try {
        const sessionData = await chrome.storage.session?.get('zephyr:pendingCommand');
        const pending = sessionData?.['zephyr:pendingCommand'] as
          | { type?: string; tabId?: number; timestamp?: number }
          | undefined;
        if (pending && pending.type === 'SUMMARIZE' && Date.now() - (pending.timestamp || 0) < 6000) {
          if (!pinnedTabId || !pending.tabId || pending.tabId === pinnedTabId) {
            forceSummarize = true;
            targetTabId = pinnedTabId ?? pending.tabId;
            await chrome.storage.session?.remove('zephyr:pendingCommand');
          }
        }
      } catch {
        // ignore
      }

      await extractAndSyncTab({ tabId: targetTabId, forceSummarize });
    })();

    const unsub = subscribeSettings((next) => {
      setSettings(next);
    });

    return () => {
      mounted = false;
      unsub();
    };
  }, [extractAndSyncTab, pinnedTabId]);

  // Listen to shortcut command while side panel or floating window is already open
  useEffect(() => {
    const onMessage = (message: { type?: string; tabId?: number }) => {
      if (message?.type === 'ZEPHYR_COMMAND_SUMMARIZE') {
        if (pinnedTabId && message.tabId && message.tabId !== pinnedTabId) return;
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

  // Close centered floating modal on Esc (when settings drawer is closed)
  const handleCloseFloating = useCallback(() => {
    if (!isFloatingMode) return;
    try {
      window.parent.postMessage({ type: 'ZEPHYR_CLOSE_FLOATING' }, '*');
    } catch {
      // ignore
    }
  }, [isFloatingMode]);

  const handleToggleFloatingExpanded = useCallback(() => {
    if (!isFloatingMode) return;
    setFloatingExpanded((prev) => {
      const next = !prev;
      try {
        window.parent.postMessage({ type: 'ZEPHYR_SET_FLOATING_EXPANDED', expanded: next }, '*');
      } catch {
        // ignore
      }
      return next;
    });
  }, [isFloatingMode]);

  useEffect(() => {
    if (!isFloatingMode) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (settingsOpen) {
        setSettingsOpen(false);
        return;
      }
      handleCloseFloating();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isFloatingMode, settingsOpen, handleCloseFloating]);

  // Tab switch / navigation awareness (including SPA URL changes on Bilibili & YouTube)
  useEffect(() => {
    let debounceTimer: number | undefined;

    const handleTabChange = async (tabId: number) => {
      if (isFloatingMode && pinnedTabId && tabId !== pinnedTabId) return;
      const tab = await chrome.tabs.get(tabId).catch(() => undefined);
      if (!tab?.url) return;
      if (!isFloatingMode && !tab.active) return;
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
        setPendingTab({
          tabId: tab.id!,
          url: tab.url,
          title: tab.title || tab.url,
          favIconUrl: tab.favIconUrl,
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
  }, [extractAndSyncTab, isFloatingMode, pinnedTabId]);

  const handleSeekVideo = useCallback(
    async (seconds: number) => {
      const page = pageRef.current;
      if (!page || page.tabId < 0) return;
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

  const handleCiteClick = useCallback(
    async (index: number, snippet?: string) => {
      const page = pageRef.current;
      if (!page || page.tabId < 0) return;
      const matchedPara = page.paragraphs.find((p) => p.index === index);
      const seekTime = typeof matchedPara?.startTime === 'number' ? matchedPara.startTime : undefined;
      const res = (await chrome.runtime
        .sendMessage({
          type: 'ZEPHYR_HIGHLIGHT_PARAGRAPH',
          tabId: page.tabId,
          index,
          snippet,
          seekTime,
        })
        .catch(() => ({ ok: false }))) as { ok?: boolean };
      if (!res?.ok) {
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
      const baseHistory = messagesRef.current.slice(0, idx - 1);
      runChatTurn({
        userContent: prevUser.content,
        hiddenUser: prevUser.hidden,
        displayPromptId: prevUser.displayPromptId,
        displayPromptName: prevUser.displayPromptName,
        displayPromptBuiltin: prevUser.displayPromptBuiltin,
        baseHistory,
      });
    },
    [runChatTurn],
  );

  const handleClearChat = () => {
    abortActiveStream();
    setMessages([]);
    setSessionProtocol(null);
    sessionProtocolRef.current = null;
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
      const nextProfiles = cur.profiles.map((p) =>
        p.id === profileId ? { ...p, model: modelId } : p,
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
            targetProfile.contextWindow ||
            inferModelContextWindow(modelId, targetProfile.protocol);
          pushToast(
            'info',
            localeRef.current === 'zh-CN'
              ? `已切换至 ${modelId}`
              : `Switched to ${modelId}`,
            localeRef.current === 'zh-CN'
              ? `单次输出 ${formatTokenPreset(targetProfile.maxTokens)} · 上下文窗口 ${formatWindowLabel(win)}`
              : `Max output ${formatTokenPreset(targetProfile.maxTokens)} · Context ${formatWindowLabel(win)}`,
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

    abortActiveStream();
    setMessages([]);
    setSessionProtocol(null);
    sessionProtocolRef.current = null;
    if (activeSessionKeyRef.current) {
      deleteSession(activeSessionKeyRef.current).catch(() => {});
    }

    const cleanedOverride = resetModelScopedOverrides(paramsOverrideRef.current);
    setParamsOverride(cleanedOverride);

    const nextProfiles = cur.profiles.map((p) =>
      p.id === profileId ? { ...p, model: modelId } : p,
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
    async (profileId: string) => {
      const cur = settingsRef.current;
      const target = cur.profiles.find((p) => p.id === profileId);
      if (!target) return;
      setRefreshingProfileId(profileId);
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
          result = await fetchProviderModels(target);
        }
        if (result.ok) {
          const models = Array.isArray(result.models) ? result.models : [];
          const latest = settingsRef.current;
          const nextProfiles = latest.profiles.map((p) =>
            p.id === profileId ? { ...p, availableModels: models } : p,
          );
          handleUpdateSettings({ ...latest, profiles: nextProfiles });
          if (models.length > 0) {
            pushToast(
              'success',
              localeRef.current === 'zh-CN'
                ? `已更新 ${target.name} 模型列表 (${models.length})`
                : `Updated ${target.name} models (${models.length})`,
            );
          }
        } else {
          pushToast('error', t('获取模型列表失败', 'Failed to fetch models'), result.message);
        }
      } catch (err) {
        pushToast(
          'error',
          t('获取模型列表失败', 'Failed to fetch models'),
          err instanceof Error ? err.message : String(err),
        );
      } finally {
        setRefreshingProfileId(null);
      }
    },
    [handleUpdateSettings, pushToast],
  );

  const handleChangeDisplayMode = useCallback(
    (nextMode: DisplayMode) => {
      const cur = settingsRef.current;
      const openOptions: chrome.sidePanel.OpenOptions | null =
        nextMode === 'sidepanel' && isFloatingMode
          ? currentWindowIdRef.current
            ? { windowId: currentWindowIdRef.current }
            : pinnedTabId
              ? { tabId: pinnedTabId }
              : null
          : null;

      // IMPORTANT: Call chrome.sidePanel.open() synchronously BEFORE any await
      // so Chrome preserves the user click gesture.
      const sidePanelOpenPromise = openOptions
        ? chrome.sidePanel.open(openOptions)
        : null;

      if (cur.displayMode !== nextMode) {
        handleUpdateSettings({ ...cur, displayMode: nextMode });
      }

      if (nextMode === 'sidepanel' && isFloatingMode) {
        chrome.sidePanel
          .setPanelBehavior({ openPanelOnActionClick: true })
          .catch(() => {});
        if (sidePanelOpenPromise) {
          sidePanelOpenPromise
            .then(() => {
              handleCloseFloating();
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
        chrome.runtime
          .sendMessage({
            type: 'ZEPHYR_OPEN_FLOATING_NOW',
            tabId: pageRef.current?.tabId,
          })
          .then((res: { ok?: boolean } | undefined) => {
            if (res?.ok) {
              window.close();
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

  const handleCopyText = (text: string) => {
    navigator.clipboard
      .writeText(text)
      .then(() => pushToast('success', t('已复制到剪贴板', 'Copied to clipboard')))
      .catch(() => pushToast('error', t('复制失败', 'Copy failed')));
  };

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
        onRefresh={() =>
          extractAndSyncTab({ tabId: pinnedTabId, ignoreCache: true, forceSummarize: false })
        }
        onClearChat={handleClearChat}
        onOpenPrompts={() => {
          setSettingsTab('prompts');
          setSettingsOpen(true);
        }}
        onOpenSettings={() => {
          setSettingsTab('providers');
          setSettingsOpen(true);
        }}
        onSwitchToPendingTab={(autoSum) =>
          pendingTab &&
          extractAndSyncTab({
            tabId: pendingTab.tabId,
            forceSummarize: autoSum,
          })
        }
        onDismissPendingTab={() => setPendingTab(null)}
        onSeekVideo={isVideoPage ? handleSeekVideo : undefined}
        floatingExpanded={isFloatingMode ? floatingExpanded : undefined}
        onToggleFloatingExpanded={isFloatingMode ? handleToggleFloatingExpanded : undefined}
        onCloseFloating={isFloatingMode ? handleCloseFloating : undefined}
      />

      {/* Main Scrollable Area */}
      <main
        ref={scrollContainerRef}
        className="flex-1 overflow-y-auto px-5 py-4 space-y-6"
      >
        {settingsLoaded && messages.length === 0 ? (
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0, transition: SPRING_SNAPPY }}
            className="h-full flex flex-col justify-center pb-6"
          >
            {!profileConfigured ? (
              <div
                className="rounded-[12px] border p-3.5 space-y-2.5"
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
                <button
                  type="button"
                  onClick={() => {
                    setSettingsTab('providers');
                    setSettingsOpen(true);
                  }}
                  className="fm-pressable w-full py-2 rounded-[9px] text-[12.5px] font-medium cursor-pointer hover:opacity-90"
                  style={{
                    backgroundColor: 'var(--btn-primary-bg)',
                    color: 'var(--btn-primary-fg)',
                  }}
                >
                  {t('前往配置协议与 API Key', 'Configure Provider & API Key')}
                </button>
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
          </motion.div>
        ) : (
          messages.map((msg, idx) => (
            <StreamingMessage
              key={msg.id}
              message={msg}
              isFirstMessage={idx === 0}
              isVideo={isVideoPage}
              paragraphs={pageContext?.paragraphs || []}
              showThinkingTrace={settings.showThinkingTrace}
              onCiteClick={handleCiteClick}
              onSeekVideo={isVideoPage ? handleSeekVideo : undefined}
              onFollowUpClick={(q) => runChatTurn({ userContent: q })}
              onRegenerate={handleRegenerate}
              onCopy={handleCopyText}
            />
          ))
        )}
      </main>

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
          pageContext?.restricted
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
          const cur = paramsOverride.intelligentUIEnabled ?? settings.intelligentUIEnabled;
          const nextVal = !cur;
          const nextOverride = { ...paramsOverride, intelligentUIEnabled: nextVal };
          setParamsOverride(nextOverride);
          persistCurrentSession(messagesRef.current, undefined, nextOverride);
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
          const cur = paramsOverride.webSearchEnabled ?? settings.webSearch.enabled;
          const nextVal = !cur;
          const nextOverride = { ...paramsOverride, webSearchEnabled: nextVal };
          setParamsOverride(nextOverride);
          persistCurrentSession(messagesRef.current, undefined, nextOverride);
          if (nextVal) {
            if (activeWebSearchRoute.mode === 'unconfigured') {
              pushToast(
                'info',
                t('已开启联网搜索（需配置搜索引擎）', 'Web search enabled (setup needed)'),
                t(
                  '前往「设置 → 偏好」免费填入 Exa / Tavily Key，或切换支持原生联网的模型',
                  'Add a free Exa / Tavily key in Settings → Preferences, or switch to a native-search model',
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
        onAbort={abortActiveStream}
      />

      {/* Layered Settings Drawer */}
      <SettingsDrawer
        open={settingsOpen}
        settings={settings}
        initialTab={settingsTab}
        onClose={() => setSettingsOpen(false)}
        onUpdateSettings={handleSettingsDrawerUpdate}
        onChangeDisplayMode={handleChangeDisplayMode}
        onNotify={pushToast}
      />
    </div>
    </I18nProvider>
  );
}
