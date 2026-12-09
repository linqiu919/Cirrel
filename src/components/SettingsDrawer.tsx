import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AppWindow,
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronsRight,
  Copy,
  Download,
  Eye,
  EyeOff,
  ExternalLink,
  Globe,
  KeyRound,
  Monitor,
  Moon,
  PanelRight,
  Pin,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Settings2,
  Sparkles,
  Star,
  Sun,
  Trash2,
  Upload,
  Wifi,
  X,
  ArrowUp,
  ArrowDown,
} from 'lucide-react';
import type {
  AppSettings,
  ConnectionTestResult,
  DisplayMode,
  FetchedModelItem,
  FetchModelsResult,
  LLMProtocol,
  OpenAIApiMode,
  PromptTemplate,
  ProviderProfile,
  WebSearchProvider,
} from '../types';
import {
  BUILTIN_PROMPTS,
  CONTEXT_CHAR_MAX,
  CONTEXT_CHAR_MIN,
  CONTEXT_CHAR_PRESETS,
  CONTEXT_WINDOW_MAX,
  CONTEXT_WINDOW_MIN,
  CONTEXT_WINDOW_PRESETS,
  DEEPSEEK_DEFAULT_PROFILE_ID,
  DEEPSEEK_PROTOCOL_URLS,
  DEFAULT_GLOBAL_SYSTEM_PROMPT,
  DEFAULT_MAX_OUTPUT_TOKENS,
  DISPLAY_MODE_OPTIONS,
  FONT_SIZE_OPTIONS,
  LANGUAGE_OPTIONS,
  MAX_OUTPUT_TOKEN_PRESETS,
  MAX_OUTPUT_TOKENS_MAX,
  MAX_OUTPUT_TOKENS_MIN,
  PROMPT_VARIABLES,
  PROTOCOL_META,
  THEME_MODE_OPTIONS,
  UI_LANGUAGE_OPTIONS,
  formatCharPreset,
  formatTokenPreset,
  getAllowedProtocolsForProfile,
  isDeepSeekOfficialUrl,
} from '../lib/defaults';
import { formatWindowLabel, inferModelContextWindow } from '../lib/contextUsage';
import {
  getBrowserLanguageBadge,
  localizePromptDisplay,
  useI18n,
} from '../lib/i18n';
import {
  exportCustomPromptsJson,
  getAllPrompts,
  normalizeSlashCommand,
  parseImportedPromptsJson,
} from '../lib/prompts';
import {
  BACKDROP_VARIANTS,
  DRAWER_VARIANTS,
  EASE_FUNCTIONAL,
  LIST_ITEM_VARIANTS,
  OVERLAY_VARIANTS,
} from '../lib/motion';
import { fetchProviderModels, testProviderConnection } from '../lib/llm';
import { testWebSearchConnection } from '../lib/webSearch';
import {
  detectPlatformOS,
  getDefaultShortcuts,
  loadResolvedShortcuts,
  type ResolvedShortcuts,
} from '../lib/shortcuts';
import { PromptIcon } from './PromptIcon';
import { ModelIcon } from './ModelIcon';

interface SettingsDrawerProps {
  open: boolean;
  settings: AppSettings;
  initialTab?: 'providers' | 'prompts' | 'general';
  onClose: () => void;
  onUpdateSettings: (next: AppSettings) => void;
  onChangeDisplayMode: (mode: DisplayMode) => void;
  onNotify: (type: 'info' | 'success' | 'error', title: string, description?: string) => void;
}

type SettingsTab = 'providers' | 'prompts' | 'general';

export function SettingsDrawer({
  open,
  settings,
  initialTab = 'providers',
  onClose,
  onUpdateSettings,
  onChangeDisplayMode,
  onNotify,
}: SettingsDrawerProps) {
  const { locale, isZh, t } = useI18n();
  const [tab, setTab] = useState<SettingsTab>(initialTab);

  // Inline expanded provider card state
  const [expandedProfileId, setExpandedProfileId] = useState<string | null>(null);
  // Web search key visibility & connection test state
  const [showExaKey, setShowExaKey] = useState(false);
  const [showTavilyKey, setShowTavilyKey] = useState(false);
  const [testingSearchEngine, setTestingSearchEngine] = useState<'exa' | 'tavily' | null>(null);
  const [searchTestResult, setSearchTestResult] = useState<
    Partial<Record<'exa' | 'tavily', { ok: boolean; message: string }>>
  >({});

  const handleTestWebSearch = async (engine: 'exa' | 'tavily') => {
    const apiKey =
      engine === 'exa' ? settings.webSearch.exaApiKey : settings.webSearch.tavilyApiKey;
    if (engine === 'tavily' && !apiKey.trim()) {
      onNotify(
        'info',
        t('请先填写 API Key', 'Enter an API Key first'),
      );
      return;
    }
    setTestingSearchEngine(engine);
    setSearchTestResult((prev) => ({ ...prev, [engine]: undefined }));
    try {
      let res: { ok: boolean; latencyMs: number; message: string } | undefined;
      try {
        res = (await chrome.runtime.sendMessage({
          type: 'ZEPHYR_TEST_WEB_SEARCH',
          engine,
          apiKey,
        })) as { ok: boolean; latencyMs: number; message: string } | undefined;
      } catch {
        res = undefined;
      }
      if (!res || typeof res.ok !== 'boolean') {
        res = await testWebSearchConnection(engine, apiKey);
      }
      setSearchTestResult((prev) => ({
        ...prev,
        [engine]: { ok: res!.ok, message: res!.message },
      }));
      onNotify(
        res.ok ? 'success' : 'error',
        res.ok
          ? `${engine === 'exa' ? 'Exa' : 'Tavily'} ${t('连接成功', 'connected')}`
          : `${engine === 'exa' ? 'Exa' : 'Tavily'} ${t('测试失败', 'test failed')}`,
        res.message,
      );
    } finally {
      setTestingSearchEngine(null);
    }
  };
  const [draftProfile, setDraftProfile] = useState<ProviderProfile | null>(null);
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<ConnectionTestResult | null>(null);

  // Fetched remote model list state for the currently expanded profile
  const [fetchedModels, setFetchedModels] = useState<FetchedModelItem[]>([]);
  const [fetchingModels, setFetchingModels] = useState(false);
  const [fetchModelsError, setFetchModelsError] = useState<string | null>(null);
  const [modelSearch, setModelSearch] = useState('');
  const [showModelList, setShowModelList] = useState(false);

  // Prompt editor state
  const [editingPrompt, setEditingPrompt] = useState<PromptTemplate | null>(null);
  const [showSystemEditor, setShowSystemEditor] = useState(false);

  // OS-aware & live Chrome shortcuts state
  const [shortcuts, setShortcuts] = useState<ResolvedShortcuts>(() =>
    getDefaultShortcuts(detectPlatformOS()),
  );

  const promptTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const resetInlineProfileAux = () => {
    setShowKey(false);
    setTesting(false);
    setTestResult(null);
    setFetchedModels([]);
    setFetchingModels(false);
    setFetchModelsError(null);
    setModelSearch('');
    setShowModelList(false);
  };

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
    setEditingPrompt(null);
    resetInlineProfileAux();
    setExpandedProfileId(null);
    setDraftProfile(null);
  }, [open, initialTab]);

  // Sync live OS-aware shortcuts from Chrome commands when settings opens or regains focus
  useEffect(() => {
    if (!open) return;
    let active = true;
    const syncShortcuts = () => {
      loadResolvedShortcuts().then((res) => {
        if (active) setShortcuts(res);
      });
    };
    syncShortcuts();
    window.addEventListener('focus', syncShortcuts);
    return () => {
      active = false;
      window.removeEventListener('focus', syncShortcuts);
    };
  }, [open]);

  const allPrompts = getAllPrompts(settings.customPrompts);
  const hasNestedLayer = Boolean(editingPrompt);

  const filteredFetchedModels = useMemo(() => {
    const q = modelSearch.trim().toLowerCase();
    if (!q) return fetchedModels;
    return fetchedModels.filter(
      (m) =>
        m.id.toLowerCase().includes(q) ||
        (m.label && m.label.toLowerCase().includes(q)),
    );
  }, [fetchedModels, modelSearch]);

  // --- Inline Provider Profile Handlers ---
  const toggleExpandProfile = (profile: ProviderProfile) => {
    if (expandedProfileId === profile.id) {
      setExpandedProfileId(null);
      setDraftProfile(null);
      resetInlineProfileAux();
      return;
    }
    resetInlineProfileAux();
    setExpandedProfileId(profile.id);
    setDraftProfile({ ...profile });
    if (profile.availableModels && profile.availableModels.length > 0) {
      setFetchedModels(profile.availableModels);
    }
  };

  const handleCreateProfile = () => {
    const newProfile: ProviderProfile = {
      id: `profile-${Date.now()}`,
      name: isZh
        ? `新模型配置 ${settings.profiles.length + 1}`
        : `New Profile ${settings.profiles.length + 1}`,
      protocol: 'openai',
      baseUrl: PROTOCOL_META.openai.defaultBaseUrl,
      apiKey: '',
      model: '',
      temperature: 0.3,
      maxTokens: DEFAULT_MAX_OUTPUT_TOKENS,
      thinkingEnabled: false,
      thinkingBudget: 2048,
    };
    onUpdateSettings({
      ...settings,
      profiles: [...settings.profiles, newProfile],
      activeProfileId: newProfile.id,
    });
    resetInlineProfileAux();
    setExpandedProfileId(newProfile.id);
    setDraftProfile({ ...newProfile });
  };

  const handleProtocolChange = (protocol: LLMProtocol) => {
    if (!draftProfile) return;
    const prevMeta = PROTOCOL_META[draftProfile.protocol];
    const nextMeta = PROTOCOL_META[protocol];
    const isDeepSeek =
      draftProfile.id === DEEPSEEK_DEFAULT_PROFILE_ID ||
      isDeepSeekOfficialUrl(draftProfile.baseUrl);
    const trimmedUrl = draftProfile.baseUrl.trim().replace(/\/+$/, '');
    const deepseekPrevUrl = DEEPSEEK_PROTOCOL_URLS[draftProfile.protocol];
    const deepseekNextUrl = DEEPSEEK_PROTOCOL_URLS[protocol];

    let nextBaseUrl = draftProfile.baseUrl;
    if (isDeepSeek && deepseekNextUrl) {
      const isKnownDefaultUrl =
        !trimmedUrl ||
        trimmedUrl === prevMeta.defaultBaseUrl ||
        trimmedUrl === deepseekPrevUrl ||
        Object.values(DEEPSEEK_PROTOCOL_URLS).includes(trimmedUrl);
      if (isKnownDefaultUrl) {
        nextBaseUrl = deepseekNextUrl;
      }
    } else {
      const shouldReplaceUrl = !trimmedUrl || trimmedUrl === prevMeta.defaultBaseUrl;
      if (shouldReplaceUrl) {
        nextBaseUrl = nextMeta.defaultBaseUrl;
      }
    }

    const keepDeepSeekModels = isDeepSeek && Boolean(deepseekNextUrl);
    setTestResult(null);
    if (!keepDeepSeekModels) {
      setFetchedModels([]);
      setShowModelList(false);
    }
    setFetchModelsError(null);
    setModelSearch('');
    setDraftProfile({
      ...draftProfile,
      protocol,
      baseUrl: nextBaseUrl,
      availableModels: keepDeepSeekModels ? draftProfile.availableModels : undefined,
      temperature:
        protocol === 'anthropic'
          ? Math.min(1, draftProfile.temperature)
          : draftProfile.temperature,
    });
  };

  const handleSaveDraftProfile = () => {
    if (!draftProfile) return;
    const trimmedName = draftProfile.name.trim() || t('未命名配置', 'Untitled Profile');
    const trimmedModel = draftProfile.model.trim();
    if (!trimmedModel) {
      onNotify('error', t('请填写或选择模型名称', 'Please enter or select a model ID'));
      return;
    }

    const saved: ProviderProfile = {
      ...draftProfile,
      name: trimmedName,
      model: trimmedModel,
      baseUrl:
        draftProfile.baseUrl.trim() ||
        (draftProfile.id === DEEPSEEK_DEFAULT_PROFILE_ID
          ? DEEPSEEK_PROTOCOL_URLS[draftProfile.protocol]
          : undefined) ||
        PROTOCOL_META[draftProfile.protocol].defaultBaseUrl,
      apiKey: draftProfile.apiKey.trim(),
      maxTokens: Math.min(
        MAX_OUTPUT_TOKENS_MAX,
        Math.max(
          MAX_OUTPUT_TOKENS_MIN,
          Math.round(draftProfile.maxTokens || DEFAULT_MAX_OUTPUT_TOKENS),
        ),
      ),
      contextWindow:
        draftProfile.contextWindow !== undefined && draftProfile.contextWindow > 0
          ? Math.min(
              CONTEXT_WINDOW_MAX,
              Math.max(CONTEXT_WINDOW_MIN, Math.round(draftProfile.contextWindow)),
            )
          : undefined,
      thinkingBudget:
        draftProfile.thinkingBudget !== undefined
          ? Math.min(131072, Math.max(1024, Math.round(draftProfile.thinkingBudget)))
          : undefined,
    };

    const profiles = settings.profiles.map((p) => (p.id === saved.id ? saved : p));
    onUpdateSettings({
      ...settings,
      profiles,
      activeProfileId: saved.id,
    });
    setDraftProfile(saved);
    onNotify('success', t('模型配置已保存', 'Profile saved'), `${saved.name} · ${saved.model}`);
  };

  const handleDeleteProfile = (id: string) => {
    if (settings.profiles.length <= 1) {
      onNotify('error', t('至少需要保留一个模型配置', 'At least one profile is required'));
      return;
    }
    const profiles = settings.profiles.filter((p) => p.id !== id);
    const activeProfileId =
      settings.activeProfileId === id ? profiles[0].id : settings.activeProfileId;
    if (expandedProfileId === id) {
      setExpandedProfileId(null);
      setDraftProfile(null);
      resetInlineProfileAux();
    }
    onUpdateSettings({ ...settings, profiles, activeProfileId });
    onNotify('info', t('已删除模型配置', 'Profile deleted'));
  };

  const handleFetchModels = async () => {
    if (!draftProfile) return;
    setFetchingModels(true);
    setFetchModelsError(null);
    setModelSearch('');

    try {
      let result: FetchModelsResult | undefined;
      try {
        result = (await chrome.runtime.sendMessage({
          type: 'ZEPHYR_FETCH_MODELS',
          profile: draftProfile,
        })) as FetchModelsResult | undefined;
      } catch {
        result = undefined;
      }

      // Fallback to direct fetch in side panel if service worker returned undefined (e.g. stale/restarting SW)
      if (!result || typeof result.ok !== 'boolean') {
        result = await fetchProviderModels(draftProfile);
      }

      if (result.ok) {
        const models = Array.isArray(result.models) ? result.models : [];
        setFetchedModels(models);
        setShowModelList(true);
        setDraftProfile((prev) => (prev ? { ...prev, availableModels: models } : prev));
        // Persist fetched models onto the profile immediately so bottom switcher can use them
        const updatedProfiles = settings.profiles.map((p) =>
          p.id === draftProfile.id ? { ...p, availableModels: models } : p,
        );
        onUpdateSettings({ ...settings, profiles: updatedProfiles });
        if (models.length === 0) {
          setFetchModelsError(
            t('接口连接成功，但未返回可用模型', 'Connected, but no models were returned'),
          );
        } else {
          onNotify(
            'success',
            isZh ? `已获取 ${models.length} 个可用模型` : `Fetched ${models.length} models`,
          );
        }
      } else {
        setFetchModelsError(result.message || t('获取模型列表失败', 'Failed to fetch models'));
      }
    } catch (err) {
      setFetchModelsError(err instanceof Error ? err.message : String(err));
    } finally {
      setFetchingModels(false);
    }
  };

  const handleTestConnection = async () => {
    if (!draftProfile) return;
    if (!draftProfile.model.trim()) {
      setTestResult({
        ok: false,
        latencyMs: 0,
        code: 'UNKNOWN',
        message: t(
          '请先填写或获取并选择模型后再测试连接',
          'Enter or select a model before testing connection',
        ),
      });
      return;
    }
    setTesting(true);
    setTestResult(null);
    try {
      let result: ConnectionTestResult | undefined;
      try {
        result = (await chrome.runtime.sendMessage({
          type: 'ZEPHYR_TEST_CONNECTION',
          profile: draftProfile,
        })) as ConnectionTestResult | undefined;
      } catch {
        result = undefined;
      }

      if (!result || typeof result.ok !== 'boolean') {
        result = await testProviderConnection(draftProfile);
      }

      setTestResult(result);
    } catch (err) {
      setTestResult({
        ok: false,
        latencyMs: 0,
        code: 'UNKNOWN',
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setTesting(false);
    }
  };

  // --- Prompt Template Handlers ---
  const openNewPrompt = () => {
    setEditingPrompt({
      id: `custom-${Date.now()}`,
      name: '',
      slashCommand: '',
      description: '',
      content: '',
      overrideSystem: '',
      isBuiltin: false,
      pinned: true,
      order: settings.customPrompts.length,
    });
  };

  const cloneBuiltinPrompt = (builtin: PromptTemplate) => {
    const display = localizePromptDisplay(builtin, locale);
    setEditingPrompt({
      ...builtin,
      id: `custom-${Date.now()}`,
      name: isZh ? `${display.name}（自定义）` : `${display.name} (Custom)`,
      description: display.description,
      slashCommand: builtin.slashCommand ? `${builtin.slashCommand}-custom` : '',
      isBuiltin: false,
      pinned: true,
      order: settings.customPrompts.length,
    });
  };

  const handleInsertVariable = (token: string) => {
    if (!editingPrompt) return;
    const el = promptTextareaRef.current;
    if (!el) {
      setEditingPrompt({ ...editingPrompt, content: `${editingPrompt.content}${token}` });
      return;
    }
    const start = el.selectionStart ?? editingPrompt.content.length;
    const end = el.selectionEnd ?? editingPrompt.content.length;
    const next =
      editingPrompt.content.slice(0, start) + token + editingPrompt.content.slice(end);
    setEditingPrompt({ ...editingPrompt, content: next });
    window.requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + token.length, start + token.length);
    });
  };

  const handleSavePrompt = () => {
    if (!editingPrompt) return;
    const name = editingPrompt.name.trim();
    const content = editingPrompt.content.trim();
    if (!name) {
      onNotify('error', t('请填写提示词名称', 'Please enter a prompt name'));
      return;
    }
    if (!content) {
      onNotify('error', t('请填写提示词正文内容', 'Please enter the prompt content'));
      return;
    }

    const slashCommand = normalizeSlashCommand(editingPrompt.slashCommand);
    if (slashCommand) {
      const conflict = allPrompts.find(
        (p) => p.id !== editingPrompt.id && p.slashCommand?.toLowerCase() === slashCommand,
      );
      if (conflict) {
        onNotify(
          'error',
          isZh
            ? `指令 /${slashCommand} 已被「${conflict.name}」占用`
            : `Command /${slashCommand} is already used by "${conflict.name}"`,
        );
        return;
      }
    }

    const saved: PromptTemplate = {
      ...editingPrompt,
      name,
      slashCommand,
      description: editingPrompt.description.trim(),
      content,
      overrideSystem: editingPrompt.overrideSystem?.trim() || undefined,
      isBuiltin: false,
    };

    const exists = settings.customPrompts.some((p) => p.id === saved.id);
    const customPrompts = exists
      ? settings.customPrompts.map((p) => (p.id === saved.id ? saved : p))
      : [...settings.customPrompts, saved];

    onUpdateSettings({ ...settings, customPrompts });
    setEditingPrompt(null);
    onNotify('success', t('自定义提示词已保存', 'Custom prompt saved'), saved.name);
  };

  const handleDeletePrompt = (id: string) => {
    const customPrompts = settings.customPrompts
      .filter((p) => p.id !== id)
      .map((p, idx) => ({ ...p, order: idx }));
    const defaultSummaryPromptId =
      settings.defaultSummaryPromptId === id
        ? BUILTIN_PROMPTS[0].id
        : settings.defaultSummaryPromptId;
    onUpdateSettings({ ...settings, customPrompts, defaultSummaryPromptId });
    onNotify('info', t('已删除自定义提示词', 'Custom prompt deleted'));
  };

  const handleTogglePin = (id: string) => {
    const customPrompts = settings.customPrompts.map((p) =>
      p.id === id ? { ...p, pinned: !p.pinned } : p,
    );
    onUpdateSettings({ ...settings, customPrompts });
  };

  const handleMoveCustomPrompt = (id: string, delta: -1 | 1) => {
    const sorted = [...settings.customPrompts].sort((a, b) => a.order - b.order);
    const idx = sorted.findIndex((p) => p.id === id);
    const targetIdx = idx + delta;
    if (idx === -1 || targetIdx < 0 || targetIdx >= sorted.length) return;
    [sorted[idx], sorted[targetIdx]] = [sorted[targetIdx], sorted[idx]];
    const reordered = sorted.map((p, i) => ({ ...p, order: i }));
    onUpdateSettings({ ...settings, customPrompts: reordered });
  };

  const handleExportPrompts = () => {
    const json = exportCustomPromptsJson(settings.customPrompts);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `zephyr-prompts-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify('success', t('已导出自定义提示词 JSON', 'Exported custom prompts JSON'));
  };

  const handleImportPrompts = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const imported = parseImportedPromptsJson(String(reader.result || ''));
        if (imported.length === 0) {
          onNotify('error', t('未在文件中发现有效提示词', 'No valid prompts found in file'));
          return;
        }
        const existingMap = new Map(settings.customPrompts.map((p) => [p.id, p]));
        for (const item of imported) {
          existingMap.set(item.id, item);
        }
        const merged = Array.from(existingMap.values()).map((p, i) => ({ ...p, order: i }));
        onUpdateSettings({ ...settings, customPrompts: merged });
        onNotify(
          'success',
          isZh
            ? `已导入 ${imported.length} 条自定义提示词`
            : `Imported ${imported.length} custom prompts`,
        );
      } catch (err) {
        onNotify(
          'error',
          t('导入失败', 'Import failed'),
          err instanceof Error ? err.message : t('JSON 解析错误', 'Invalid JSON format'),
        );
      } finally {
        e.target.value = '';
      }
    };
    reader.readAsText(file);
  };

  const openChromeShortcuts = () => {
    chrome.tabs.create({ url: 'chrome://extensions/shortcuts' }).catch(() => {
      onNotify(
        'info',
        t(
          '请在地址栏访问 chrome://extensions/shortcuts 自定义快捷键',
          'Open chrome://extensions/shortcuts in your address bar to customize shortcuts',
        ),
      );
    });
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="settings-overlay"
          variants={OVERLAY_VARIANTS}
          initial="initial"
          animate="animate"
          exit="exit"
          className="fixed inset-0 z-40 flex justify-end overflow-hidden"
        >
          <motion.div
            variants={BACKDROP_VARIANTS}
            onClick={onClose}
            className="absolute inset-0"
            style={{ backgroundColor: 'var(--backdrop-scrim)' }}
          />
          <motion.div
            variants={DRAWER_VARIANTS}
            className="relative w-full max-w-[460px] h-full flex flex-col overflow-hidden"
            style={{
              backgroundColor: 'var(--bg-canvas)',
              boxShadow: 'var(--shadow-drawer)',
            }}
          >
            {/* Base Layer */}
            <motion.div
              animate={{
                scale: hasNestedLayer ? 0.97 : 1,
                opacity: hasNestedLayer ? 0.55 : 1,
              }}
              transition={{ duration: 0.2, ease: EASE_FUNCTIONAL }}
              className="flex flex-col h-full origin-left"
            >
              {/* Header */}
              <div
                className="flex items-center justify-between px-3.5 py-2.5 border-b"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <div className="flex items-center gap-2">
                  <Settings2 strokeWidth={1.85} className="w-[18px] h-[18px]" style={{ color: 'var(--text-primary)' }} />
                  <span className="text-[13.5px] font-semibold">{t('设置', 'Settings')}</span>
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  title={t('收起设置并返回对话', 'Close settings')}
                  className="group/close fm-pressable inline-flex items-center justify-center w-8 h-8 rounded-[8px] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
                  style={{ color: 'var(--text-secondary)' }}
                  aria-label={t('收起设置并返回对话', 'Close settings')}
                >
                  <ChevronsRight
                    strokeWidth={1.85}
                    className="w-[19px] h-[19px] transition-transform duration-150 group-hover/close:translate-x-[2px]"
                  />
                </button>
              </div>

              {/* Segmented Tabs */}
              <div
                className="px-3 pt-2.5 pb-2 border-b"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <div
                  className="grid grid-cols-3 gap-1 p-1 rounded-[9px]"
                  style={{ backgroundColor: 'var(--bg-subtle)' }}
                >
                  {(
                    [
                      { id: 'providers', label: t('模型与协议', 'Models') },
                      { id: 'prompts', label: t('提示词', 'Prompts') },
                      { id: 'general', label: t('偏好', 'Preferences') },
                    ] as const
                  ).map((item) => {
                    const active = tab === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setTab(item.id)}
                        className="relative py-1 rounded-[7px] text-[12px] font-medium cursor-pointer transition-colors"
                        style={{
                          color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                        }}
                      >
                        {active && (
                          <motion.span
                            layoutId="settings-tab-pill"
                            transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                            className="absolute inset-0 rounded-[7px] shadow-xs border"
                            style={{
                              backgroundColor: 'var(--bg-surface)',
                              borderColor: 'var(--border-subtle)',
                            }}
                          />
                        )}
                        <span className="relative z-10">{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Tab Content */}
              <div className="flex-1 overflow-y-auto p-3 space-y-3">
                {tab === 'providers' && (
                  <>
                    <div className="flex items-center justify-between">
                      <span
                        className="text-[12px] font-medium"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        {isZh
                          ? `已保存配置 (${settings.profiles.length})`
                          : `Saved Profiles (${settings.profiles.length})`}
                      </span>
                      <button
                        type="button"
                        onClick={handleCreateProfile}
                        className="fm-pressable inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[8px] text-[12px] font-medium cursor-pointer hover:opacity-90"
                        style={{
                          backgroundColor: 'var(--btn-primary-bg)',
                          color: 'var(--btn-primary-fg)',
                        }}
                      >
                        <Plus strokeWidth={2} className="w-4 h-4" />
                        {t('新建配置', 'Add Profile')}
                      </button>
                    </div>

                    <div className="space-y-2.5">
                      <AnimatePresence initial={false}>
                        {settings.profiles.map((p) => {
                          const active = p.id === settings.activeProfileId;
                          const isExpanded = expandedProfileId === p.id && draftProfile?.id === p.id;
                          const hasModel = Boolean(p.model.trim());
                          const hasKey = Boolean(p.apiKey.trim());

                          return (
                            <motion.div
                              key={p.id}
                              variants={LIST_ITEM_VARIANTS}
                              initial="initial"
                              animate="animate"
                              exit="exit"
                              className="rounded-[11px] border overflow-hidden transition-[border-color,box-shadow] duration-200"
                              style={{
                                backgroundColor: 'var(--bg-surface)',
                                borderColor: active
                                  ? 'var(--card-active-border)'
                                  : isExpanded
                                    ? 'var(--border-strong)'
                                    : 'var(--border-subtle)',
                                boxShadow: active ? 'var(--card-active-shadow)' : 'none',
                              }}
                            >
                              {/* Card Summary Header */}
                              <div className="flex items-center justify-between gap-2 p-2.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    onUpdateSettings({ ...settings, activeProfileId: p.id })
                                  }
                                  className="min-w-0 flex-1 text-left cursor-pointer"
                                >
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <ModelIcon
                                      model={p.model}
                                      protocol={p.protocol}
                                      profileName={p.name}
                                      className="w-[18px] h-[18px] shrink-0"
                                    />
                                    <span
                                      className="text-[13px] font-semibold truncate"
                                      style={{ color: 'var(--text-primary)' }}
                                    >
                                      {p.name}
                                    </span>
                                    <span
                                      className="text-[10.5px] px-1.5 py-[1px] rounded font-mono-tabular"
                                      style={{
                                        backgroundColor: 'var(--bg-subtle)',
                                        color: 'var(--text-secondary)',
                                      }}
                                    >
                                      {PROTOCOL_META[p.protocol].shortLabel}
                                      {p.protocol === 'openai' && p.openaiApiMode === 'responses'
                                        ? ' · Responses'
                                        : ''}
                                    </span>
                                    {active && (
                                      <span
                                        className="inline-flex items-center gap-1 text-[10.5px] px-1.5 py-[1.5px] rounded-full font-medium"
                                        style={{
                                          backgroundColor: 'var(--btn-primary-bg)',
                                          color: 'var(--btn-primary-fg)',
                                        }}
                                      >
                                        <span
                                          className="w-1.5 h-1.5 rounded-full shrink-0"
                                          style={{ backgroundColor: '#4ade80' }}
                                        />
                                        {t('使用中', 'Active')}
                                      </span>
                                    )}
                                  </div>
                                  {hasModel && (
                                    <div
                                      className="mt-1 text-[11.5px] font-mono-tabular truncate pl-[26px]"
                                      style={{ color: 'var(--text-muted)' }}
                                    >
                                      {p.model} · {t('输出', 'Out')} {formatTokenPreset(p.maxTokens)} ·{' '}
                                      {t('窗口', 'Ctx')}{' '}
                                      {formatWindowLabel(
                                        p.contextWindow ||
                                          inferModelContextWindow(p.model, p.protocol),
                                      )}{' '}
                                      ·{' '}
                                      {hasKey
                                        ? t('Key 已填', 'Key set')
                                        : t('未填 Key', 'No key')}
                                    </div>
                                  )}
                                </button>

                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => toggleExpandProfile(p)}
                                    className="fm-pressable inline-flex items-center gap-1 px-2.5 py-1 rounded-[7px] text-[12px] font-medium border hover:bg-[var(--bg-subtle)] cursor-pointer"
                                    style={{
                                      borderColor: isExpanded
                                        ? 'var(--accent-border)'
                                        : 'var(--border-subtle)',
                                      color: 'var(--text-primary)',
                                      backgroundColor: isExpanded
                                        ? 'var(--accent-soft)'
                                        : 'transparent',
                                    }}
                                  >
                                    <span>
                                      {isExpanded ? t('收起', 'Done') : t('配置', 'Edit')}
                                    </span>
                                    <motion.span
                                      animate={{ rotate: isExpanded ? 180 : 0 }}
                                      transition={{ duration: 0.16, ease: EASE_FUNCTIONAL }}
                                    >
                                      <ChevronDown strokeWidth={1.85} className="w-3.5 h-3.5" />
                                    </motion.span>
                                  </button>

                                  {settings.profiles.length > 1 && (
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteProfile(p.id)}
                                      className="fm-pressable p-1.5 rounded-[7px] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)] cursor-pointer"
                                      style={{ color: 'var(--text-muted)' }}
                                      title={t('删除配置', 'Delete profile')}
                                    >
                                      <Trash2 strokeWidth={1.85} className="w-4 h-4" />
                                    </button>
                                  )}
                                </div>
                              </div>

                              {/* Inline Expanded Editor Form (Same Container Morphing) */}
                              <AnimatePresence initial={false}>
                                {isExpanded && draftProfile && (
                                  <motion.div
                                    key={`editor-${p.id}`}
                                    initial={{ height: 0, opacity: 0 }}
                                    animate={{
                                      height: 'auto',
                                      opacity: 1,
                                      transition: {
                                        height: { duration: 0.24, ease: EASE_FUNCTIONAL },
                                        opacity: { duration: 0.18, delay: 0.05 },
                                      },
                                    }}
                                    exit={{
                                      height: 0,
                                      opacity: 0,
                                      transition: {
                                        opacity: { duration: 0.12 },
                                        height: {
                                          duration: 0.2,
                                          delay: 0.04,
                                          ease: EASE_FUNCTIONAL,
                                        },
                                      },
                                    }}
                                    className="overflow-hidden border-t"
                                    style={{
                                      borderColor: 'var(--border-subtle)',
                                      backgroundColor: 'var(--bg-canvas)',
                                    }}
                                  >
                                    <div className="p-3 space-y-3">
                                      {/* Profile Name */}
                                      <div className="space-y-1">
                                        <label
                                          className="text-[11.5px] font-medium"
                                          style={{ color: 'var(--text-secondary)' }}
                                        >
                                          {t('配置名称', 'Profile Name')}
                                        </label>
                                        <input
                                          type="text"
                                          value={draftProfile.name}
                                          onChange={(e) =>
                                            setDraftProfile({
                                              ...draftProfile,
                                              name: e.target.value,
                                            })
                                          }
                                          placeholder={t(
                                            '如：主力 Gemini / 深读 Claude',
                                            'e.g. Primary OpenRouter / Claude',
                                          )}
                                          className="w-full rounded-[8px] border px-2.5 py-1.5 text-[12.5px] outline-none focus:border-[var(--accent)]"
                                          style={{
                                            backgroundColor: 'var(--bg-surface)',
                                            borderColor: 'var(--border-subtle)',
                                          }}
                                        />
                                      </div>

                                      {/* Protocol Selector */}
                                      <div className="space-y-1">
                                        <label
                                          className="text-[11.5px] font-medium"
                                          style={{ color: 'var(--text-secondary)' }}
                                        >
                                          {t('接口协议', 'Protocol')}
                                        </label>
                                        {(() => {
                                          const baseProtocols = getAllowedProtocolsForProfile(
                                            draftProfile.id,
                                          );
                                          const protocols = baseProtocols.includes(
                                            draftProfile.protocol,
                                          )
                                            ? baseProtocols
                                            : [...baseProtocols, draftProfile.protocol];

                                          if (protocols.length === 1) {
                                            const onlyProto = protocols[0];
                                            return (
                                              <div
                                                className="px-2.5 py-1.5 rounded-[8px] border text-[12px] font-medium"
                                                style={{
                                                  backgroundColor: 'var(--accent-soft)',
                                                  borderColor: 'var(--accent-border)',
                                                  color: 'var(--text-primary)',
                                                }}
                                              >
                                                {isZh
                                                  ? PROTOCOL_META[onlyProto].label
                                                  : PROTOCOL_META[onlyProto].labelEn}
                                              </div>
                                            );
                                          }

                                          return (
                                            <div
                                              className={`grid gap-1.5 ${
                                                protocols.length === 2
                                                  ? 'grid-cols-2'
                                                  : 'grid-cols-3'
                                              }`}
                                            >
                                              {protocols.map((proto) => {
                                                const isProto = draftProfile.protocol === proto;
                                                return (
                                                  <button
                                                    key={proto}
                                                    type="button"
                                                    onClick={() => handleProtocolChange(proto)}
                                                    className="fm-pressable py-1.5 rounded-[8px] border text-[12px] cursor-pointer"
                                                    style={{
                                                      backgroundColor: isProto
                                                        ? 'var(--accent-soft)'
                                                        : 'var(--bg-surface)',
                                                      borderColor: isProto
                                                        ? 'var(--accent-border)'
                                                        : 'var(--border-subtle)',
                                                      color: isProto
                                                        ? 'var(--text-primary)'
                                                        : 'var(--text-secondary)',
                                                      fontWeight: isProto ? 600 : 500,
                                                    }}
                                                  >
                                                    {PROTOCOL_META[proto].shortLabel}
                                                  </button>
                                                );
                                              })}
                                            </div>
                                          );
                                        })()}
                                      </div>

                                      {/* OpenAI API Wire Mode (Chat Completions vs Responses API) */}
                                      {draftProfile.protocol === 'openai' && (
                                        <div className="space-y-1">
                                          <div className="flex items-center justify-between gap-2">
                                            <label
                                              className="text-[11.5px] font-medium"
                                              style={{ color: 'var(--text-secondary)' }}
                                            >
                                              {t('接口模式', 'API Mode')}
                                            </label>
                                            <span
                                              className="text-[10.5px] font-mono-tabular"
                                              style={{ color: 'var(--text-muted)' }}
                                            >
                                              {(draftProfile.openaiApiMode || 'chat') === 'responses'
                                                ? 'POST /responses'
                                                : 'POST /chat/completions'}
                                            </span>
                                          </div>
                                          <div className="grid grid-cols-2 gap-1.5">
                                            {(
                                              [
                                                {
                                                  id: 'chat',
                                                  label: 'Chat Completions',
                                                },
                                                {
                                                  id: 'responses',
                                                  label: 'Responses API',
                                                },
                                              ] as ReadonlyArray<{ id: OpenAIApiMode; label: string }>
                                            ).map((opt) => {
                                              const active =
                                                (draftProfile.openaiApiMode || 'chat') === opt.id;
                                              return (
                                                <button
                                                  key={opt.id}
                                                  type="button"
                                                  onClick={() => {
                                                    setTestResult(null);
                                                    setDraftProfile({
                                                      ...draftProfile,
                                                      openaiApiMode: opt.id,
                                                    });
                                                  }}
                                                  className="fm-pressable py-1.5 rounded-[8px] border text-[12px] cursor-pointer"
                                                  style={{
                                                    backgroundColor: active
                                                      ? 'var(--accent-soft)'
                                                      : 'var(--bg-surface)',
                                                    borderColor: active
                                                      ? 'var(--accent-border)'
                                                      : 'var(--border-subtle)',
                                                    color: active
                                                      ? 'var(--text-primary)'
                                                      : 'var(--text-secondary)',
                                                    fontWeight: active ? 600 : 500,
                                                  }}
                                                >
                                                  {opt.label}
                                                </button>
                                              );
                                            })}
                                          </div>
                                        </div>
                                      )}

                                      {/* Base URL */}
                                      <div className="space-y-1">
                                        <label
                                          className="text-[11.5px] font-medium"
                                          style={{ color: 'var(--text-secondary)' }}
                                        >
                                          Base URL
                                        </label>
                                        <input
                                          type="url"
                                          value={draftProfile.baseUrl}
                                          onChange={(e) =>
                                            setDraftProfile({
                                              ...draftProfile,
                                              baseUrl: e.target.value,
                                            })
                                          }
                                          placeholder={
                                            (draftProfile.id === DEEPSEEK_DEFAULT_PROFILE_ID
                                              ? DEEPSEEK_PROTOCOL_URLS[draftProfile.protocol]
                                              : undefined) ||
                                            PROTOCOL_META[draftProfile.protocol].defaultBaseUrl
                                          }
                                          className="w-full rounded-[8px] border px-2.5 py-1.5 text-[12px] font-mono-tabular outline-none focus:border-[var(--accent)]"
                                          style={{
                                            backgroundColor: 'var(--bg-surface)',
                                            borderColor: 'var(--border-subtle)',
                                          }}
                                        />
                                      </div>

                                      {/* API Key */}
                                      <div className="space-y-1">
                                        <label
                                          className="text-[11.5px] font-medium inline-flex items-center gap-1.5"
                                          style={{ color: 'var(--text-secondary)' }}
                                        >
                                          <KeyRound strokeWidth={1.85} className="w-3.5 h-3.5" />
                                          {t(
                                            'API Key（仅保存在本机浏览器）',
                                            'API Key (stored locally in browser only)',
                                          )}
                                        </label>
                                        <div className="relative">
                                          <input
                                            type={showKey ? 'text' : 'password'}
                                            value={draftProfile.apiKey}
                                            onChange={(e) =>
                                              setDraftProfile({
                                                ...draftProfile,
                                                apiKey: e.target.value,
                                              })
                                            }
                                            placeholder={
                                              PROTOCOL_META[draftProfile.protocol].placeholderKey
                                            }
                                            className="w-full rounded-[8px] border pl-2.5 pr-9 py-1.5 text-[12px] font-mono-tabular outline-none focus:border-[var(--accent-border)]"
                                            style={{
                                              backgroundColor: 'var(--bg-surface)',
                                              borderColor: 'var(--border-subtle)',
                                            }}
                                          />
                                          <button
                                            type="button"
                                            onClick={() => setShowKey((v) => !v)}
                                            className="absolute right-2 top-1/2 -translate-y-1/2 p-1 cursor-pointer"
                                            style={{ color: 'var(--text-muted)' }}
                                          >
                                            {showKey ? (
                                              <EyeOff strokeWidth={1.85} className="w-4 h-4" />
                                            ) : (
                                              <Eye strokeWidth={1.85} className="w-4 h-4" />
                                            )}
                                          </button>
                                        </div>
                                      </div>

                                      {/* Model Selector + Fetch Remote Models */}
                                      <div className="space-y-1.5">
                                        <div className="flex items-center justify-between">
                                          <label
                                            className="text-[11.5px] font-medium"
                                            style={{ color: 'var(--text-secondary)' }}
                                          >
                                            {t('模型（Model ID）', 'Model ID')}
                                          </label>
                                          {fetchedModels.length > 0 && (
                                            <button
                                              type="button"
                                              onClick={() => setShowModelList((v) => !v)}
                                              className="text-[11.5px] font-medium cursor-pointer hover:underline"
                                              style={{ color: 'var(--text-primary)' }}
                                            >
                                              {showModelList
                                                ? t('收起列表', 'Hide list')
                                                : isZh
                                                  ? `展开列表 (${fetchedModels.length})`
                                                  : `Show list (${fetchedModels.length})`}
                                            </button>
                                          )}
                                        </div>

                                        <div className="flex items-center gap-1.5">
                                          <input
                                            type="text"
                                            value={draftProfile.model}
                                            onChange={(e) =>
                                              setDraftProfile({
                                                ...draftProfile,
                                                model: e.target.value,
                                              })
                                            }
                                            placeholder={t(
                                              '输入模型 ID 或点击右侧「获取模型」',
                                              'Enter Model ID or click Fetch Models',
                                            )}
                                            className="min-w-0 flex-1 rounded-[8px] border px-2.5 py-1.5 text-[12px] font-mono-tabular outline-none focus:border-[var(--accent-border)]"
                                            style={{
                                              backgroundColor: 'var(--bg-surface)',
                                              borderColor: 'var(--border-subtle)',
                                            }}
                                          />
                                          <button
                                            type="button"
                                            onClick={handleFetchModels}
                                            disabled={fetchingModels}
                                            className="fm-pressable inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[8px] border text-[12px] font-medium hover:bg-[var(--bg-subtle)] shrink-0 cursor-pointer disabled:opacity-55"
                                            style={{
                                              backgroundColor: 'var(--bg-surface)',
                                              borderColor: 'var(--border-strong)',
                                              color: 'var(--text-primary)',
                                            }}
                                          >
                                            <RefreshCw
                                              strokeWidth={1.85}
                                              className={`w-4 h-4 ${
                                                fetchingModels ? 'animate-spin' : ''
                                              }`}
                                            />
                                            <span>
                                              {fetchingModels
                                                ? t('获取中', 'Fetching')
                                                : t('获取模型', 'Fetch Models')}
                                            </span>
                                          </button>
                                        </div>

                                        {fetchModelsError && (
                                          <div
                                            className="rounded-[7px] px-2.5 py-1.5 text-[11.5px] break-words border"
                                            style={{
                                              backgroundColor: 'var(--danger-soft)',
                                              borderColor: 'var(--border-subtle)',
                                              color: 'var(--danger)',
                                            }}
                                          >
                                            {fetchModelsError}
                                          </div>
                                        )}

                                        {/* Remote Fetched Selectable Model List */}
                                        <AnimatePresence initial={false}>
                                          {showModelList && fetchedModels.length > 0 && (
                                            <motion.div
                                              key="fetched-model-picker"
                                              initial={{ height: 0, opacity: 0 }}
                                              animate={{
                                                height: 'auto',
                                                opacity: 1,
                                                transition: {
                                                  height: { duration: 0.2, ease: EASE_FUNCTIONAL },
                                                  opacity: { duration: 0.14, delay: 0.04 },
                                                },
                                              }}
                                              exit={{
                                                height: 0,
                                                opacity: 0,
                                                transition: { duration: 0.15 },
                                              }}
                                              className="overflow-hidden rounded-[9px] border"
                                              style={{
                                                backgroundColor: 'var(--bg-surface)',
                                                borderColor: 'var(--border-strong)',
                                              }}
                                            >
                                              {fetchedModels.length > 6 && (
                                                <div
                                                  className="flex items-center gap-2 px-2.5 py-1.5 border-b"
                                                  style={{ borderColor: 'var(--border-subtle)' }}
                                                >
                                                  <Search
                                                    strokeWidth={1.85}
                                                    className="w-4 h-4 shrink-0"
                                                    style={{ color: 'var(--text-muted)' }}
                                                  />
                                                  <input
                                                    type="text"
                                                    value={modelSearch}
                                                    onChange={(e) => setModelSearch(e.target.value)}
                                                    placeholder={
                                                      isZh
                                                        ? `搜索 ${fetchedModels.length} 个模型...`
                                                        : `Search ${fetchedModels.length} models...`
                                                    }
                                                    className="w-full bg-transparent text-[12px] outline-none placeholder:text-[var(--text-muted)]"
                                                  />
                                                  {modelSearch && (
                                                    <button
                                                      type="button"
                                                      onClick={() => setModelSearch('')}
                                                      className="p-0.5 cursor-pointer"
                                                      style={{ color: 'var(--text-muted)' }}
                                                    >
                                                      <X strokeWidth={1.85} className="w-3.5 h-3.5" />
                                                    </button>
                                                  )}
                                                </div>
                                              )}

                                              <div className="max-h-44 overflow-y-auto p-1 space-y-0.5">
                                                {filteredFetchedModels.length === 0 ? (
                                                  <div
                                                    className="py-3 text-center text-[11.5px]"
                                                    style={{ color: 'var(--text-muted)' }}
                                                  >
                                                    {t('无匹配模型', 'No matching models')}
                                                  </div>
                                                ) : (
                                                  filteredFetchedModels.map((item) => {
                                                    const selected = draftProfile.model === item.id;
                                                    return (
                                                      <button
                                                        key={item.id}
                                                        type="button"
                                                        onClick={() => {
                                                          setDraftProfile({
                                                            ...draftProfile,
                                                            model: item.id,
                                                          });
                                                          setShowModelList(false);
                                                        }}
                                                        className="w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-[7px] text-left hover:bg-[var(--bg-subtle)] cursor-pointer"
                                                        style={{
                                                          backgroundColor: selected
                                                            ? 'var(--accent-soft)'
                                                            : 'transparent',
                                                        }}
                                                      >
                                                        <div className="flex items-center gap-2 min-w-0 flex-1">
                                                          <ModelIcon
                                                            model={item.id}
                                                            protocol={draftProfile.protocol}
                                                            profileName={draftProfile.name}
                                                            className="w-[17px] h-[17px] shrink-0"
                                                          />
                                                          <div className="min-w-0 flex-1">
                                                            <div
                                                              className="font-mono-tabular text-[12px] truncate"
                                                              style={{
                                                                color: 'var(--text-primary)',
                                                                fontWeight: selected ? 600 : 400,
                                                              }}
                                                            >
                                                              {item.id}
                                                            </div>
                                                            {item.label && (
                                                              <div
                                                                className="text-[10.5px] truncate"
                                                                style={{
                                                                  color: 'var(--text-muted)',
                                                                }}
                                                              >
                                                                {item.label}
                                                              </div>
                                                            )}
                                                          </div>
                                                        </div>
                                                        {selected && (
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
                                            </motion.div>
                                          )}
                                        </AnimatePresence>
                                      </div>

                                      {/* Generation Parameters */}
                                      <div
                                        className="rounded-[9px] border p-2.5 space-y-2.5"
                                        style={{
                                          backgroundColor: 'var(--bg-surface)',
                                          borderColor: 'var(--border-subtle)',
                                        }}
                                      >
                                        <div className="text-[11.5px] font-semibold">
                                          {t('默认生成参数', 'Default Parameters')}
                                        </div>

                                        <div>
                                          <div className="flex justify-between text-[11.5px] mb-1">
                                            <span style={{ color: 'var(--text-secondary)' }}>
                                              Temperature
                                            </span>
                                            <span className="font-mono-tabular font-semibold">
                                              {draftProfile.temperature.toFixed(1)}
                                            </span>
                                          </div>
                                          <input
                                            type="range"
                                            min={0}
                                            max={draftProfile.protocol === 'anthropic' ? 1 : 2}
                                            step={0.1}
                                            value={draftProfile.temperature}
                                            onChange={(e) =>
                                              setDraftProfile({
                                                ...draftProfile,
                                                temperature: Number(e.target.value),
                                              })
                                            }
                                            className="zephyr-slider"
                                          />
                                        </div>

                                        {/* Context Window (Context Ring ceiling, auto-inferred by default) */}
                                        <div className="space-y-1.5">
                                          <div className="flex items-center justify-between gap-2 text-[11.5px]">
                                            <div className="flex items-center gap-1.5 min-w-0">
                                              <span style={{ color: 'var(--text-secondary)' }}>
                                                {t('上下文窗口', 'Context Window')}
                                              </span>
                                              {draftProfile.contextWindow ? (
                                                <button
                                                  type="button"
                                                  onClick={() =>
                                                    setDraftProfile({
                                                      ...draftProfile,
                                                      contextWindow: undefined,
                                                    })
                                                  }
                                                  className="text-[10.5px] px-1.5 py-[0.5px] rounded hover:bg-[var(--bg-subtle)] cursor-pointer"
                                                  style={{ color: 'var(--text-muted)' }}
                                                  title={t('恢复按模型自动推断', 'Reset to auto-inferred')}
                                                >
                                                  {t('恢复自动', 'Auto')}
                                                </button>
                                              ) : (
                                                <span
                                                  className="text-[10px] px-1.5 py-[0.5px] rounded font-mono-tabular"
                                                  style={{
                                                    backgroundColor: 'var(--bg-subtle)',
                                                    color: 'var(--text-muted)',
                                                  }}
                                                >
                                                  {t('自动', 'Auto')}{' '}
                                                  {formatWindowLabel(
                                                    inferModelContextWindow(
                                                      draftProfile.model,
                                                      draftProfile.protocol,
                                                    ),
                                                  )}
                                                </span>
                                              )}
                                            </div>
                                            <input
                                              type="number"
                                              min={CONTEXT_WINDOW_MIN}
                                              max={CONTEXT_WINDOW_MAX}
                                              step={8192}
                                              value={draftProfile.contextWindow ?? ''}
                                              placeholder={`${t('自动', 'Auto')} (${formatWindowLabel(
                                                inferModelContextWindow(
                                                  draftProfile.model,
                                                  draftProfile.protocol,
                                                ),
                                              )})`}
                                              onChange={(e) => {
                                                const raw = e.target.value.trim();
                                                if (!raw) {
                                                  setDraftProfile({
                                                    ...draftProfile,
                                                    contextWindow: undefined,
                                                  });
                                                  return;
                                                }
                                                const n = Number(raw);
                                                if (!Number.isNaN(n)) {
                                                  setDraftProfile({
                                                    ...draftProfile,
                                                    contextWindow: n,
                                                  });
                                                }
                                              }}
                                              onBlur={() => {
                                                if (draftProfile.contextWindow === undefined) return;
                                                setDraftProfile({
                                                  ...draftProfile,
                                                  contextWindow: Math.min(
                                                    CONTEXT_WINDOW_MAX,
                                                    Math.max(
                                                      CONTEXT_WINDOW_MIN,
                                                      Math.round(draftProfile.contextWindow),
                                                    ),
                                                  ),
                                                });
                                              }}
                                              className="w-24 text-right rounded border px-1.5 py-0.5 font-mono-tabular text-[11.5px] outline-none placeholder:text-[var(--text-muted)] focus:border-[var(--accent-border)]"
                                              style={{
                                                backgroundColor: 'var(--bg-canvas)',
                                                borderColor: 'var(--border-subtle)',
                                              }}
                                            />
                                          </div>
                                          <div className="grid grid-cols-4 gap-1">
                                            {CONTEXT_WINDOW_PRESETS.map((val) => {
                                              const isSelected = draftProfile.contextWindow === val;
                                              return (
                                                <button
                                                  key={val}
                                                  type="button"
                                                  onClick={() =>
                                                    setDraftProfile({
                                                      ...draftProfile,
                                                      contextWindow: isSelected ? undefined : val,
                                                    })
                                                  }
                                                  className="fm-pressable py-1 rounded-[7px] font-mono-tabular text-[11.5px] border cursor-pointer"
                                                  style={{
                                                    backgroundColor: isSelected
                                                      ? 'var(--accent-soft)'
                                                      : 'var(--bg-subtle)',
                                                    borderColor: isSelected
                                                      ? 'var(--accent-border)'
                                                      : 'transparent',
                                                    color: isSelected
                                                      ? 'var(--text-primary)'
                                                      : 'var(--text-secondary)',
                                                    fontWeight: isSelected ? 600 : 400,
                                                  }}
                                                >
                                                  {formatTokenPreset(val)}
                                                </button>
                                              );
                                            })}
                                          </div>
                                        </div>

                                        <div className="space-y-1.5">
                                          <div className="flex items-center justify-between text-[11.5px]">
                                            <span style={{ color: 'var(--text-secondary)' }}>
                                              {t('Max Output Tokens（单次输出）', 'Max Output Tokens')}
                                            </span>
                                            <input
                                              type="number"
                                              min={MAX_OUTPUT_TOKENS_MIN}
                                              max={MAX_OUTPUT_TOKENS_MAX}
                                              step={1024}
                                              value={draftProfile.maxTokens}
                                              onChange={(e) => {
                                                const n = Number(e.target.value);
                                                if (!Number.isNaN(n)) {
                                                  setDraftProfile({
                                                    ...draftProfile,
                                                    maxTokens: n,
                                                  });
                                                }
                                              }}
                                              onBlur={() =>
                                                setDraftProfile({
                                                  ...draftProfile,
                                                  maxTokens: Math.min(
                                                    MAX_OUTPUT_TOKENS_MAX,
                                                    Math.max(
                                                      MAX_OUTPUT_TOKENS_MIN,
                                                      Math.round(
                                                        draftProfile.maxTokens ||
                                                          DEFAULT_MAX_OUTPUT_TOKENS,
                                                      ),
                                                    ),
                                                  ),
                                                })
                                              }
                                              className="w-24 text-right rounded border px-1.5 py-0.5 font-mono-tabular text-[11.5px] outline-none focus:border-[var(--accent-border)]"
                                              style={{
                                                backgroundColor: 'var(--bg-canvas)',
                                                borderColor: 'var(--border-subtle)',
                                              }}
                                            />
                                          </div>
                                          <div className="grid grid-cols-4 gap-1">
                                            {MAX_OUTPUT_TOKEN_PRESETS.map((val) => {
                                              const isSelected = draftProfile.maxTokens === val;
                                              return (
                                                <button
                                                  key={val}
                                                  type="button"
                                                  onClick={() =>
                                                    setDraftProfile({
                                                      ...draftProfile,
                                                      maxTokens: val,
                                                    })
                                                  }
                                                  className="fm-pressable py-1 rounded-[7px] font-mono-tabular text-[11.5px] border cursor-pointer"
                                                  style={{
                                                    backgroundColor: isSelected
                                                      ? 'var(--accent-soft)'
                                                      : 'var(--bg-subtle)',
                                                    borderColor: isSelected
                                                      ? 'var(--accent-border)'
                                                      : 'transparent',
                                                    color: isSelected
                                                      ? 'var(--text-primary)'
                                                      : 'var(--text-secondary)',
                                                    fontWeight: isSelected ? 600 : 400,
                                                  }}
                                                >
                                                  {formatTokenPreset(val)}
                                                </button>
                                              );
                                            })}
                                          </div>
                                        </div>

                                        <div
                                          className="pt-2 border-t space-y-2"
                                          style={{ borderColor: 'var(--border-subtle)' }}
                                        >
                                          <div className="flex items-center justify-between">
                                            <div>
                                              <div className="text-[11.5px] font-medium">
                                                {t('启用深度思考（Thinking）', 'Enable Deep Thinking')}
                                              </div>
                                              <div
                                                className="text-[10.5px]"
                                                style={{ color: 'var(--text-muted)' }}
                                              >
                                                {t(
                                                  '默认关闭，支持 DeepSeek、Claude 与 Gemini 思考模型',
                                                  'Off by default; supports reasoning models across providers',
                                                )}
                                              </div>
                                            </div>
                                            <button
                                              type="button"
                                              role="switch"
                                              aria-checked={draftProfile.thinkingEnabled}
                                              onClick={() =>
                                                setDraftProfile({
                                                  ...draftProfile,
                                                  thinkingEnabled: !draftProfile.thinkingEnabled,
                                                })
                                              }
                                              className="fm-switch fm-switch-sm relative w-8 h-[18px] rounded-full cursor-pointer"
                                              style={{
                                                backgroundColor: draftProfile.thinkingEnabled
                                                  ? 'var(--switch-on-bg)'
                                                  : 'var(--switch-off-bg)',
                                              }}
                                            >
                                              <span
                                                className="fm-switch-thumb block w-3.5 h-3.5 rounded-full shadow"
                                                style={{
                                                  backgroundColor: draftProfile.thinkingEnabled
                                                    ? 'var(--switch-on-thumb)'
                                                    : 'var(--switch-off-thumb)',
                                                  transform: draftProfile.thinkingEnabled
                                                    ? 'translateX(16px)'
                                                    : 'translateX(2px)',
                                                }}
                                              />
                                            </button>
                                          </div>

                                          {draftProfile.thinkingEnabled &&
                                            draftProfile.protocol !== 'openai' && (
                                              <div className="flex items-center justify-between text-[11.5px]">
                                                <span style={{ color: 'var(--text-secondary)' }}>
                                                  Thinking Budget (tokens)
                                                </span>
                                                <input
                                                  type="number"
                                                  min={1024}
                                                  max={131072}
                                                  step={1024}
                                                  value={draftProfile.thinkingBudget ?? 2048}
                                                  onChange={(e) => {
                                                    const n = Number(e.target.value);
                                                    if (!Number.isNaN(n)) {
                                                      setDraftProfile({
                                                        ...draftProfile,
                                                        thinkingBudget: n,
                                                      });
                                                    }
                                                  }}
                                                  onBlur={() =>
                                                    setDraftProfile({
                                                      ...draftProfile,
                                                      thinkingBudget: Math.min(
                                                        131072,
                                                        Math.max(
                                                          1024,
                                                          Math.round(
                                                            draftProfile.thinkingBudget || 2048,
                                                          ),
                                                        ),
                                                      ),
                                                    })
                                                  }
                                                  className="w-24 text-right rounded border px-1.5 py-0.5 font-mono-tabular text-[11.5px] outline-none focus:border-[var(--accent-border)]"
                                                  style={{
                                                    backgroundColor: 'var(--bg-canvas)',
                                                    borderColor: 'var(--border-subtle)',
                                                  }}
                                                />
                                              </div>
                                            )}
                                        </div>
                                      </div>

                                      {/* Test Result Banner */}
                                      {testResult && (
                                        <div
                                          className="rounded-[8px] px-2.5 py-1.5 text-[11.5px] break-words border"
                                          style={{
                                            backgroundColor: testResult.ok
                                              ? 'var(--success-soft)'
                                              : 'var(--danger-soft)',
                                            borderColor: 'var(--border-subtle)',
                                            color: testResult.ok
                                              ? 'var(--success)'
                                              : 'var(--danger)',
                                          }}
                                        >
                                          {testResult.message}
                                        </div>
                                      )}

                                      {/* Inline Action Footer */}
                                      <div className="flex items-center gap-2 pt-0.5">
                                        <button
                                          type="button"
                                          onClick={handleTestConnection}
                                          disabled={testing}
                                          className="fm-pressable flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 rounded-[8px] border text-[12px] font-medium hover:bg-[var(--bg-subtle)] cursor-pointer disabled:opacity-60"
                                          style={{
                                            backgroundColor: 'var(--bg-surface)',
                                            borderColor: 'var(--border-strong)',
                                            color: 'var(--text-primary)',
                                          }}
                                        >
                                          <Wifi
                                            strokeWidth={1.85}
                                            className={`w-4 h-4 ${
                                              testing ? 'animate-pulse' : ''
                                            }`}
                                          />
                                          {testing
                                            ? t('测试中...', 'Testing...')
                                            : t('测试连通性', 'Test Connection')}
                                        </button>

                                        <button
                                          type="button"
                                          onClick={handleSaveDraftProfile}
                                          className="fm-pressable flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 rounded-[8px] text-[12px] font-medium cursor-pointer hover:opacity-90"
                                          style={{
                                            backgroundColor: 'var(--btn-primary-bg)',
                                            color: 'var(--btn-primary-fg)',
                                          }}
                                        >
                                          <Check strokeWidth={2.2} className="w-4 h-4" />
                                          {t('保存配置', 'Save Profile')}
                                        </button>
                                      </div>
                                    </div>
                                  </motion.div>
                                )}
                              </AnimatePresence>
                            </motion.div>
                          );
                        })}
                      </AnimatePresence>
                    </div>
                  </>
                )}

                {tab === 'prompts' && (
                  <>
                    {/* Global System Prompt */}
                    <div
                      className="rounded-[10px] border overflow-hidden"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => setShowSystemEditor((v) => !v)}
                        className="w-full flex items-center justify-between px-3 py-2 text-left cursor-pointer"
                      >
                        <div>
                          <div className="text-[12.5px] font-semibold">
                            {t('全局 System Prompt', 'Global System Prompt')}
                          </div>
                          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                            {t(
                              '定义角色约束与引用角标规范，对所有总结与追问生效',
                              'Defines persona and citation rules for all summaries and chats',
                            )}
                          </div>
                        </div>
                        <span
                          className="text-[11.5px] font-medium"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          {showSystemEditor ? t('收起', 'Hide') : t('编辑', 'Edit')}
                        </span>
                      </button>

                      <AnimatePresence initial={false}>
                        {showSystemEditor && (
                          <motion.div
                            initial={{ height: 0, opacity: 0 }}
                            animate={{ height: 'auto', opacity: 1 }}
                            exit={{ height: 0, opacity: 0 }}
                            transition={{ duration: 0.2, ease: EASE_FUNCTIONAL }}
                            className="overflow-hidden border-t"
                            style={{ borderColor: 'var(--border-subtle)' }}
                          >
                            <div className="p-2.5 space-y-2">
                              <textarea
                                rows={5}
                                value={settings.globalSystemPrompt}
                                onChange={(e) =>
                                  onUpdateSettings({
                                    ...settings,
                                    globalSystemPrompt: e.target.value,
                                  })
                                }
                                className="w-full rounded-[8px] border p-2 text-[12px] leading-relaxed outline-none focus:border-[var(--accent)]"
                                style={{
                                  backgroundColor: 'var(--bg-canvas)',
                                  borderColor: 'var(--border-subtle)',
                                  color: 'var(--text-primary)',
                                }}
                              />
                              <div className="flex justify-end">
                                <button
                                  type="button"
                                  onClick={() => {
                                    onUpdateSettings({
                                      ...settings,
                                      globalSystemPrompt: DEFAULT_GLOBAL_SYSTEM_PROMPT,
                                    });
                                    onNotify(
                                      'info',
                                      t(
                                        '已恢复默认全局 System Prompt',
                                        'Restored default global System Prompt',
                                      ),
                                    );
                                  }}
                                  className="fm-pressable inline-flex items-center gap-1 px-2 py-1 rounded-[6px] text-[11.5px] hover:bg-[var(--bg-subtle)] cursor-pointer"
                                  style={{ color: 'var(--text-secondary)' }}
                                >
                                  <RotateCcw strokeWidth={1.85} className="w-3.5 h-3.5" />
                                  {t('恢复默认', 'Reset default')}
                                </button>
                              </div>
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>

                    {/* Custom Prompts Section */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className="text-[12px] font-medium"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          {isZh
                            ? `自定义提示词 (${settings.customPrompts.length})`
                            : `Custom Prompts (${settings.customPrompts.length})`}
                        </span>
                        <div className="flex items-center gap-1">
                          <input
                            ref={importInputRef}
                            type="file"
                            accept="application/json"
                            className="hidden"
                            onChange={handleImportPrompts}
                          />
                          <button
                            type="button"
                            onClick={() => importInputRef.current?.click()}
                            title={t('导入 JSON', 'Import JSON')}
                            className="fm-pressable inline-flex items-center justify-center w-8 h-8 rounded-[8px] border hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
                            style={{
                              borderColor: 'var(--border-subtle)',
                              color: 'var(--text-secondary)',
                            }}
                          >
                            <Upload strokeWidth={1.85} className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={handleExportPrompts}
                            disabled={settings.customPrompts.length === 0}
                            title={t('导出 JSON', 'Export JSON')}
                            className="fm-pressable inline-flex items-center justify-center w-8 h-8 rounded-[8px] border hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer disabled:opacity-40"
                            style={{
                              borderColor: 'var(--border-subtle)',
                              color: 'var(--text-secondary)',
                            }}
                          >
                            <Download strokeWidth={1.85} className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={openNewPrompt}
                            className="fm-pressable inline-flex items-center gap-1.5 px-2.5 h-8 rounded-[8px] text-[12px] font-medium cursor-pointer hover:opacity-90"
                            style={{
                              backgroundColor: 'var(--btn-primary-bg)',
                              color: 'var(--btn-primary-fg)',
                            }}
                          >
                            <Plus strokeWidth={2} className="w-4 h-4" />
                            {t('新建', 'New')}
                          </button>
                        </div>
                      </div>

                      {settings.customPrompts.length === 0 ? (
                        <div
                          className="rounded-[10px] border border-dashed p-4 text-center text-[12px]"
                          style={{
                            borderColor: 'var(--border-strong)',
                            color: 'var(--text-muted)',
                          }}
                        >
                          {isZh ? (
                            <>
                              暂无自定义提示词。点击右上角「新建」或克隆下方内置模板即可创建，支持通过{' '}
                              <code className="font-mono-tabular">/指令</code> 随时触发或设为默认总结。
                            </>
                          ) : (
                            <>
                              No custom prompts yet. Click New or clone a built-in template below, then trigger anytime via{' '}
                              <code className="font-mono-tabular">/command</code>.
                            </>
                          )}
                        </div>
                      ) : (
                        <div className="space-y-2.5">
                          <AnimatePresence initial={false}>
                            {[...settings.customPrompts]
                              .sort((a, b) => a.order - b.order)
                              .map((tpl, idx, arr) => {
                                const isDefault = settings.defaultSummaryPromptId === tpl.id;
                                return (
                                  <motion.div
                                    key={tpl.id}
                                    variants={LIST_ITEM_VARIANTS}
                                    initial="initial"
                                    animate="animate"
                                    exit="exit"
                                    className="rounded-[10px] border p-2.5 transition-[border-color,box-shadow] duration-200"
                                    style={{
                                      backgroundColor: 'var(--bg-surface)',
                                      borderColor: isDefault
                                        ? 'var(--card-active-border)'
                                        : 'var(--border-subtle)',
                                      boxShadow: isDefault ? 'var(--card-active-shadow)' : 'none',
                                    }}
                                  >
                                    <div className="flex items-start justify-between gap-2">
                                      <div className="min-w-0 flex-1">
                                        <div className="flex items-center gap-2 flex-wrap">
                                          <PromptIcon template={tpl} className="w-[17px] h-[17px] shrink-0" />
                                          <span className="text-[12.5px] font-semibold truncate">
                                            {tpl.name}
                                          </span>
                                          {tpl.slashCommand && (
                                            <span
                                              className="font-mono-tabular text-[10.5px] px-1.5 py-[1px] rounded"
                                              style={{
                                                backgroundColor: 'var(--bg-subtle)',
                                                color: 'var(--text-secondary)',
                                              }}
                                            >
                                              /{tpl.slashCommand}
                                            </span>
                                          )}
                                          {isDefault && (
                                            <span
                                              className="text-[10px] px-1.5 py-[1.5px] rounded-full font-medium"
                                              style={{
                                                backgroundColor: 'var(--btn-primary-bg)',
                                                color: 'var(--btn-primary-fg)',
                                              }}
                                            >
                                              {t('默认总结', 'Default')}
                                            </span>
                                          )}
                                        </div>
                                        {tpl.description && (
                                          <div
                                            className="mt-0.5 text-[11.5px] truncate"
                                            style={{ color: 'var(--text-muted)' }}
                                          >
                                            {tpl.description}
                                          </div>
                                        )}
                                      </div>

                                      <div className="flex items-center gap-0.5 shrink-0">
                                        <button
                                          type="button"
                                          onClick={() => handleMoveCustomPrompt(tpl.id, -1)}
                                          disabled={idx === 0}
                                          title={t('上移', 'Move up')}
                                          className="p-1.5 rounded-[6px] hover:bg-[var(--bg-subtle)] disabled:opacity-30 cursor-pointer"
                                          style={{ color: 'var(--text-muted)' }}
                                        >
                                          <ArrowUp strokeWidth={1.85} className="w-3.5 h-3.5" />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => handleMoveCustomPrompt(tpl.id, 1)}
                                          disabled={idx === arr.length - 1}
                                          title={t('下移', 'Move down')}
                                          className="p-1.5 rounded-[6px] hover:bg-[var(--bg-subtle)] disabled:opacity-30 cursor-pointer"
                                          style={{ color: 'var(--text-muted)' }}
                                        >
                                          <ArrowDown strokeWidth={1.85} className="w-3.5 h-3.5" />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => handleTogglePin(tpl.id)}
                                          title={
                                            tpl.pinned
                                              ? t('取消快捷置顶', 'Unpin')
                                              : t('置顶到快捷区', 'Pin to top')
                                          }
                                          className="p-1.5 rounded-[6px] hover:bg-[var(--bg-subtle)] cursor-pointer"
                                          style={{
                                            color: tpl.pinned
                                              ? 'var(--text-primary)'
                                              : 'var(--text-muted)',
                                          }}
                                        >
                                          <Pin strokeWidth={1.85} className="w-4 h-4" />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            onUpdateSettings({
                                              ...settings,
                                              defaultSummaryPromptId: tpl.id,
                                            })
                                          }
                                          title={t('设为默认总结提示词', 'Set as default summary prompt')}
                                          className="p-1.5 rounded-[6px] hover:bg-[var(--bg-subtle)] cursor-pointer"
                                          style={{
                                            color: isDefault
                                              ? 'var(--text-primary)'
                                              : 'var(--text-muted)',
                                          }}
                                        >
                                          <Star
                                            strokeWidth={1.85}
                                            className={`w-4 h-4 ${isDefault ? 'fill-current' : ''}`}
                                          />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => setEditingPrompt({ ...tpl })}
                                          className="fm-pressable px-2 py-1 ml-0.5 rounded-[6px] text-[11.5px] border hover:bg-[var(--bg-subtle)] cursor-pointer"
                                          style={{
                                            borderColor: 'var(--border-subtle)',
                                            color: 'var(--text-primary)',
                                          }}
                                        >
                                          {t('编辑', 'Edit')}
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => handleDeletePrompt(tpl.id)}
                                          title={t('删除', 'Delete')}
                                          className="p-1.5 rounded-[6px] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)] cursor-pointer"
                                          style={{ color: 'var(--text-muted)' }}
                                        >
                                          <Trash2 strokeWidth={1.85} className="w-4 h-4" />
                                        </button>
                                      </div>
                                    </div>
                                  </motion.div>
                                );
                              })}
                          </AnimatePresence>
                        </div>
                      )}
                    </div>

                    {/* Built-in Prompts Section */}
                    <div className="space-y-2 pt-1">
                      <span
                        className="text-[12px] font-medium block"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        {t('内置提示词（只读，可克隆微调）', 'Built-in Prompts (read-only, clone to edit)')}
                      </span>
                      <div className="space-y-2.5">
                        {BUILTIN_PROMPTS.map((tpl) => {
                          const isDefault = settings.defaultSummaryPromptId === tpl.id;
                          const display = localizePromptDisplay(tpl, locale);
                          return (
                            <div
                              key={tpl.id}
                              className="rounded-[10px] border p-2.5 flex items-start justify-between gap-2 transition-[border-color,box-shadow] duration-200"
                              style={{
                                backgroundColor: 'var(--bg-surface)',
                                borderColor: isDefault
                                  ? 'var(--card-active-border)'
                                  : 'var(--border-subtle)',
                                boxShadow: isDefault ? 'var(--card-active-shadow)' : 'none',
                              }}
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <PromptIcon template={tpl} className="w-[17px] h-[17px] shrink-0" />
                                  <span className="text-[12.5px] font-semibold">{display.name}</span>
                                  {tpl.slashCommand && (
                                    <span
                                      className="font-mono-tabular text-[10.5px] px-1.5 py-[1px] rounded"
                                      style={{
                                        backgroundColor: 'var(--bg-subtle)',
                                        color: 'var(--text-muted)',
                                      }}
                                    >
                                      /{tpl.slashCommand}
                                    </span>
                                  )}
                                  {isDefault && (
                                    <span
                                      className="text-[10px] px-1.5 py-[1.5px] rounded-full font-medium"
                                      style={{
                                        backgroundColor: 'var(--btn-primary-bg)',
                                        color: 'var(--btn-primary-fg)',
                                      }}
                                    >
                                      {t('默认总结', 'Default')}
                                    </span>
                                  )}
                                </div>
                                <div
                                  className="mt-0.5 text-[11.5px]"
                                  style={{ color: 'var(--text-muted)' }}
                                >
                                  {display.description}
                                </div>
                              </div>

                              <div className="flex items-center gap-1 shrink-0">
                                {!isDefault && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onUpdateSettings({
                                        ...settings,
                                        defaultSummaryPromptId: tpl.id,
                                      })
                                    }
                                    title={t('设为默认总结', 'Set as default')}
                                    className="fm-pressable p-1.5 rounded-[7px] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
                                    style={{ color: 'var(--text-muted)' }}
                                  >
                                    <Star strokeWidth={1.85} className="w-4 h-4" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => cloneBuiltinPrompt(tpl)}
                                  title={t('克隆为自定义提示词', 'Clone to custom prompt')}
                                  className="fm-pressable inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[7px] text-[11.5px] border hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
                                  style={{
                                    borderColor: 'var(--border-subtle)',
                                    color: 'var(--text-secondary)',
                                  }}
                                >
                                  <Copy strokeWidth={1.85} className="w-3.5 h-3.5" />
                                  {t('克隆', 'Clone')}
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </>
                )}

                {tab === 'general' && (
                  <div className="space-y-3">
                    {/* Interface Language (Follow Browser by default) */}
                    <div
                      className="rounded-[10px] border p-3 space-y-2"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[12.5px] font-semibold">
                          {t('界面语言', 'Interface Language')}
                        </span>
                        <span
                          className="text-[11px] truncate"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          {isZh
                            ? `浏览器默认：${getBrowserLanguageBadge()}`
                            : `Browser: ${getBrowserLanguageBadge()}`}
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-1.5">
                        {UI_LANGUAGE_OPTIONS.map((opt) => {
                          const active = (settings.uiLanguage || 'system') === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() =>
                                onUpdateSettings({ ...settings, uiLanguage: opt.id })
                              }
                              className="fm-pressable inline-flex items-center justify-center gap-1.5 py-1.5 rounded-[7px] text-[12px] border cursor-pointer"
                              style={{
                                backgroundColor: active
                                  ? 'var(--accent-soft)'
                                  : 'var(--bg-subtle)',
                                borderColor: active ? 'var(--accent-border)' : 'transparent',
                                color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                                fontWeight: active ? 600 : 500,
                              }}
                            >
                              {opt.id === 'system' && (
                                <Globe strokeWidth={1.85} className="w-3.5 h-3.5 shrink-0" />
                              )}
                              <span className="truncate">{isZh ? opt.label : opt.labelEn}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Display Mode (Side Panel default vs Centered Floating Modal) */}
                    <div
                      className="rounded-[10px] border p-3 space-y-2"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[12.5px] font-semibold">
                          {t('显示方式', 'Display Mode')}
                        </span>
                        <span
                          className="text-[11px]"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          {t('切换后立即生效', 'Switches immediately')}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        {DISPLAY_MODE_OPTIONS.map((opt) => {
                          const active = (settings.displayMode || 'sidepanel') === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => onChangeDisplayMode(opt.id)}
                              className="fm-pressable inline-flex items-center justify-center gap-1.5 py-1.5 rounded-[7px] text-[12px] border cursor-pointer"
                              style={{
                                backgroundColor: active
                                  ? 'var(--accent-soft)'
                                  : 'var(--bg-subtle)',
                                borderColor: active ? 'var(--accent-border)' : 'transparent',
                                color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                                fontWeight: active ? 600 : 500,
                              }}
                            >
                              {opt.id === 'sidepanel' ? (
                                <PanelRight strokeWidth={1.85} className="w-3.5 h-3.5 shrink-0" />
                              ) : (
                                <AppWindow strokeWidth={1.85} className="w-3.5 h-3.5 shrink-0" />
                              )}
                              <span>{isZh ? opt.label : opt.labelEn}</span>
                            </button>
                          );
                        })}
                      </div>
                      <div className="text-[11px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                        {t(
                          '默认使用浏览器侧边栏；切换为「居中悬浮」后将在网页中央弹出浮层（按 Esc 或点空白处关闭，受限页面自动回退侧边栏）。',
                          'Side panel by default. Centered modal floats over the page (Esc or click backdrop to close; falls back to side panel on restricted pages).',
                        )}
                      </div>
                    </div>

                    {/* Appearance / Theme Mode */}
                    <div
                      className="rounded-[10px] border p-3 space-y-2"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[12.5px] font-semibold">
                          {t('外观主题', 'Appearance')}
                        </span>
                        <span
                          className="text-[11px]"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          {t('默认跟随浏览器明暗模式', 'Follows browser theme by default')}
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-1.5">
                        {THEME_MODE_OPTIONS.map((opt) => {
                          const active = (settings.themeMode || 'system') === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() =>
                                onUpdateSettings({ ...settings, themeMode: opt.id })
                              }
                              className="fm-pressable inline-flex items-center justify-center gap-1.5 py-1.5 rounded-[7px] text-[12px] border cursor-pointer"
                              style={{
                                backgroundColor: active
                                  ? 'var(--accent-soft)'
                                  : 'var(--bg-subtle)',
                                borderColor: active ? 'var(--accent-border)' : 'transparent',
                                color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                                fontWeight: active ? 600 : 500,
                              }}
                            >
                              {opt.id === 'system' ? (
                                <Monitor strokeWidth={1.85} className="w-3.5 h-3.5" />
                              ) : opt.id === 'light' ? (
                                <Sun strokeWidth={1.85} className="w-3.5 h-3.5" />
                              ) : (
                                <Moon strokeWidth={1.85} className="w-3.5 h-3.5" />
                              )}
                              <span>{isZh ? opt.label : opt.labelEn}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Output Language */}
                    <div
                      className="rounded-[10px] border p-3 space-y-2"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <div className="text-[12.5px] font-semibold">
                        {t('默认输出语言', 'Default Summary Language')}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {LANGUAGE_OPTIONS.map((lang) => {
                          const active = settings.summaryLanguage === lang;
                          return (
                            <button
                              key={lang}
                              type="button"
                              onClick={() =>
                                onUpdateSettings({ ...settings, summaryLanguage: lang })
                              }
                              className="fm-pressable px-2.5 py-1 rounded-[7px] text-[12px] border cursor-pointer"
                              style={{
                                backgroundColor: active
                                  ? 'var(--accent-soft)'
                                  : 'var(--bg-subtle)',
                                borderColor: active ? 'var(--accent-border)' : 'transparent',
                                color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                                fontWeight: active ? 600 : 400,
                              }}
                            >
                              {lang}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Reading Font Size */}
                    <div
                      className="rounded-[10px] border p-3 space-y-2"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[12.5px] font-semibold">
                          {t('阅读字体大小', 'Reading Font Size')}
                        </span>
                        <span
                          className="font-mono-tabular text-[11.5px]"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          {(
                            FONT_SIZE_OPTIONS.find((o) => o.id === settings.fontSize) ||
                            FONT_SIZE_OPTIONS[1]
                          ).px}
                          px
                        </span>
                      </div>
                      <div className="grid grid-cols-4 gap-1.5">
                        {FONT_SIZE_OPTIONS.map((opt) => {
                          const active = settings.fontSize === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() =>
                                onUpdateSettings({ ...settings, fontSize: opt.id })
                              }
                              className="fm-pressable py-1.5 rounded-[7px] text-[12px] border cursor-pointer"
                              style={{
                                backgroundColor: active
                                  ? 'var(--accent-soft)'
                                  : 'var(--bg-subtle)',
                                borderColor: active ? 'var(--accent-border)' : 'transparent',
                                color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                                fontWeight: active ? 600 : 500,
                              }}
                            >
                              {isZh ? opt.label : opt.labelEn}
                            </button>
                          );
                        })}
                      </div>
                      <div
                        className="rounded-[7px] px-2.5 py-1.5 border leading-relaxed"
                        style={{
                          fontSize: 'var(--zephyr-content-font-size, 13.5px)',
                          backgroundColor: 'var(--bg-canvas)',
                          borderColor: 'var(--border-subtle)',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        {t(
                          '预览：这是一段网页总结正文效果，点击上方档位即可实时调整字号。',
                          'Preview: Sample summary body text. Pick a preset above to resize.',
                        )}
                      </div>
                    </div>

                    {/* Web Search Settings (Default ON, BYOK Exa/Tavily + Native Fallback) */}
                    <div
                      className="rounded-[10px] border p-3 space-y-2.5"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 text-[12.5px] font-semibold">
                            <Globe strokeWidth={1.85} className="w-3.5 h-3.5 shrink-0" />
                            <span>{t('联网搜索（事实核查与追问）', 'Web Search (Fact-Checking)')}</span>
                          </div>
                          <div className="text-[11.5px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                            {t(
                              '默认开启，可随时在输入栏 🌐 按钮开关；支持 Exa 免 Key 免费检索、Tavily 及模型原生联网',
                              'Enabled by default (toggle via 🌐 in composer). Supports keyless Exa, Tavily & native search.',
                            )}
                          </div>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={settings.webSearch.enabled}
                          onClick={() =>
                            onUpdateSettings({
                              ...settings,
                              webSearch: {
                                ...settings.webSearch,
                                enabled: !settings.webSearch.enabled,
                              },
                            })
                          }
                          className="fm-switch relative w-9 h-5 rounded-full shrink-0 cursor-pointer"
                          style={{
                            backgroundColor: settings.webSearch.enabled
                              ? 'var(--switch-on-bg)'
                              : 'var(--switch-off-bg)',
                          }}
                        >
                          <span
                            className="fm-switch-thumb block w-4 h-4 rounded-full shadow"
                            style={{
                              backgroundColor: settings.webSearch.enabled
                                ? 'var(--switch-on-thumb)'
                                : 'var(--switch-off-thumb)',
                              transform: settings.webSearch.enabled
                                ? 'translateX(18px)'
                                : 'translateX(2px)',
                            }}
                          />
                        </button>
                      </div>

                      {/* Search Engine Route Selector */}
                      <div className="space-y-1">
                        <div
                          className="text-[11.5px] font-medium"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          {t('搜索引擎策略', 'Search Engine')}
                        </div>
                        <div className="grid grid-cols-4 gap-1.5">
                          {(
                            [
                              { id: 'auto', zh: '自动', en: 'Auto' },
                              { id: 'exa', zh: 'Exa', en: 'Exa' },
                              { id: 'tavily', zh: 'Tavily', en: 'Tavily' },
                              { id: 'native', zh: '原生', en: 'Native' },
                            ] as ReadonlyArray<{ id: WebSearchProvider; zh: string; en: string }>
                          ).map((opt) => {
                            const active = settings.webSearch.provider === opt.id;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() =>
                                  onUpdateSettings({
                                    ...settings,
                                    webSearch: { ...settings.webSearch, provider: opt.id },
                                  })
                                }
                                className="fm-pressable py-1.5 rounded-[7px] text-[12px] border cursor-pointer"
                                style={{
                                  backgroundColor: active
                                    ? 'var(--accent-soft)'
                                    : 'var(--bg-subtle)',
                                  borderColor: active ? 'var(--accent-border)' : 'transparent',
                                  color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                                  fontWeight: active ? 600 : 500,
                                }}
                              >
                                {isZh ? opt.zh : opt.en}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Exa API Key */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2 text-[11.5px]">
                          <span style={{ color: 'var(--text-secondary)' }} className="font-medium">
                            Exa API Key{' '}
                            <span className="font-normal" style={{ color: 'var(--text-muted)' }}>
                              ({t('可选 · 留空默认免 Key 免费', 'Optional · Keyless free by default')})
                            </span>
                          </span>
                          <a
                            href="https://dashboard.exa.ai/api-keys"
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-0.5 text-[11px] hover:underline shrink-0"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            <span>{t('获取高额度 Key', 'Get key')}</span>
                            <ExternalLink strokeWidth={1.85} className="w-3 h-3" />
                          </a>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <div className="relative min-w-0 flex-1">
                            <input
                              type={showExaKey ? 'text' : 'password'}
                              value={settings.webSearch.exaApiKey}
                              onChange={(e) =>
                                onUpdateSettings({
                                  ...settings,
                                  webSearch: { ...settings.webSearch, exaApiKey: e.target.value },
                                })
                              }
                              placeholder={t(
                                'exa-...（留空自动使用 Exa 免 Key 检索）',
                                'exa-... (empty = keyless free Exa MCP)',
                              )}
                              className="w-full rounded-[8px] border pl-2.5 pr-8 py-1.5 text-[12px] font-mono-tabular outline-none focus:border-[var(--accent-border)]"
                              style={{
                                backgroundColor: 'var(--bg-canvas)',
                                borderColor: 'var(--border-subtle)',
                              }}
                            />
                            <button
                              type="button"
                              onClick={() => setShowExaKey((v) => !v)}
                              className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 cursor-pointer"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              {showExaKey ? (
                                <EyeOff strokeWidth={1.85} className="w-3.5 h-3.5" />
                              ) : (
                                <Eye strokeWidth={1.85} className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>
                          <button
                            type="button"
                            disabled={testingSearchEngine !== null}
                            onClick={() => handleTestWebSearch('exa')}
                            className="fm-pressable inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[8px] border text-[11.5px] font-medium hover:bg-[var(--bg-subtle)] shrink-0 cursor-pointer disabled:opacity-45"
                            style={{
                              borderColor: 'var(--border-strong)',
                              color: 'var(--text-primary)',
                            }}
                          >
                            <Wifi strokeWidth={1.85} className="w-3.5 h-3.5" />
                            <span>
                              {testingSearchEngine === 'exa'
                                ? t('测试中', 'Testing')
                                : t('测试', 'Test')}
                            </span>
                          </button>
                        </div>
                        {searchTestResult.exa && (
                          <div
                            className="text-[11px]"
                            style={{
                              color: searchTestResult.exa.ok ? 'var(--success)' : 'var(--danger)',
                            }}
                          >
                            {searchTestResult.exa.message}
                          </div>
                        )}
                      </div>

                      {/* Tavily API Key */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2 text-[11.5px]">
                          <span style={{ color: 'var(--text-secondary)' }} className="font-medium">
                            Tavily API Key{' '}
                            <span className="font-normal" style={{ color: 'var(--text-muted)' }}>
                              ({t('每月 1,000 次免费 · 免卡', '1,000/mo free · no card')})
                            </span>
                          </span>
                          <a
                            href="https://app.tavily.com/home"
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-0.5 text-[11px] hover:underline shrink-0"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            <span>{t('免费获取', 'Get key')}</span>
                            <ExternalLink strokeWidth={1.85} className="w-3 h-3" />
                          </a>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <div className="relative min-w-0 flex-1">
                            <input
                              type={showTavilyKey ? 'text' : 'password'}
                              value={settings.webSearch.tavilyApiKey}
                              onChange={(e) =>
                                onUpdateSettings({
                                  ...settings,
                                  webSearch: {
                                    ...settings.webSearch,
                                    tavilyApiKey: e.target.value,
                                  },
                                })
                              }
                              placeholder="tvly-..."
                              className="w-full rounded-[8px] border pl-2.5 pr-8 py-1.5 text-[12px] font-mono-tabular outline-none focus:border-[var(--accent-border)]"
                              style={{
                                backgroundColor: 'var(--bg-canvas)',
                                borderColor: 'var(--border-subtle)',
                              }}
                            />
                            <button
                              type="button"
                              onClick={() => setShowTavilyKey((v) => !v)}
                              className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 cursor-pointer"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              {showTavilyKey ? (
                                <EyeOff strokeWidth={1.85} className="w-3.5 h-3.5" />
                              ) : (
                                <Eye strokeWidth={1.85} className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>
                          <button
                            type="button"
                            disabled={
                              testingSearchEngine !== null ||
                              !settings.webSearch.tavilyApiKey.trim()
                            }
                            onClick={() => handleTestWebSearch('tavily')}
                            className="fm-pressable inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[8px] border text-[11.5px] font-medium hover:bg-[var(--bg-subtle)] shrink-0 cursor-pointer disabled:opacity-45"
                            style={{
                              borderColor: 'var(--border-strong)',
                              color: 'var(--text-primary)',
                            }}
                          >
                            <Wifi strokeWidth={1.85} className="w-3.5 h-3.5" />
                            <span>
                              {testingSearchEngine === 'tavily'
                                ? t('测试中', 'Testing')
                                : t('测试', 'Test')}
                            </span>
                          </button>
                        </div>
                        {searchTestResult.tavily && (
                          <div
                            className="text-[11px]"
                            style={{
                              color: searchTestResult.tavily.ok
                                ? 'var(--success)'
                                : 'var(--danger)',
                            }}
                          >
                            {searchTestResult.tavily.message}
                          </div>
                        )}
                      </div>

                      <div className="text-[11px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                        {t(
                          '外部搜索（Exa / Tavily）仅在手动追问时触发以节省额度；自动策略下未填 Key 时，支持原生联网的模型优先走原生，其余模型自动走 Exa 免 Key 官方托管检索。所有密钥仅存于本机浏览器。',
                          'External search runs on follow-up questions to conserve quota. In Auto mode without keys, native-search models use native search while other models automatically use keyless Exa MCP. Keys stay strictly local.',
                        )}
                      </div>
                    </div>

                    {/* Intelligent UI Toggle */}
                    <div
                      className="rounded-[10px] border p-3 flex items-center justify-between gap-3"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <div>
                        <div className="text-[12.5px] font-semibold">
                          {t('智能视图（Intelligent UI）', 'Intelligent UI')}
                        </div>
                        <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                          {t(
                            '总结时按内容自动穿插指标卡、对比表、时间线、图表与清单',
                            'Mixes metric cards, tables, timelines, charts & checklists into summaries',
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={settings.intelligentUIEnabled}
                        onClick={() =>
                          onUpdateSettings({
                            ...settings,
                            intelligentUIEnabled: !settings.intelligentUIEnabled,
                          })
                        }
                        className="fm-switch relative w-9 h-5 rounded-full shrink-0 cursor-pointer"
                        style={{
                          backgroundColor: settings.intelligentUIEnabled
                            ? 'var(--switch-on-bg)'
                            : 'var(--switch-off-bg)',
                        }}
                      >
                        <span
                          className="fm-switch-thumb block w-4 h-4 rounded-full shadow"
                          style={{
                            backgroundColor: settings.intelligentUIEnabled
                              ? 'var(--switch-on-thumb)'
                              : 'var(--switch-off-thumb)',
                            transform: settings.intelligentUIEnabled
                              ? 'translateX(18px)'
                              : 'translateX(2px)',
                          }}
                        />
                      </button>
                    </div>

                    {/* Show Thinking Trace Toggle */}
                    <div
                      className="rounded-[10px] border p-3 flex items-center justify-between gap-3"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <div>
                        <div className="text-[12.5px] font-semibold">
                          {t('展示思考轨迹', 'Show Thought Process')}
                        </div>
                        <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                          {t(
                            '默认隐藏，开启后在回复上方显示可折叠的推理过程',
                            'Hidden by default; shows collapsible reasoning trace above replies',
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={settings.showThinkingTrace}
                        onClick={() =>
                          onUpdateSettings({
                            ...settings,
                            showThinkingTrace: !settings.showThinkingTrace,
                          })
                        }
                        className="fm-switch relative w-9 h-5 rounded-full shrink-0 cursor-pointer"
                        style={{
                          backgroundColor: settings.showThinkingTrace
                            ? 'var(--switch-on-bg)'
                            : 'var(--switch-off-bg)',
                        }}
                      >
                        <span
                          className="fm-switch-thumb block w-4 h-4 rounded-full shadow"
                          style={{
                            backgroundColor: settings.showThinkingTrace
                              ? 'var(--switch-on-thumb)'
                              : 'var(--switch-off-thumb)',
                            transform: settings.showThinkingTrace
                              ? 'translateX(18px)'
                              : 'translateX(2px)',
                          }}
                        />
                      </button>
                    </div>

                    {/* Auto Summarize on Open */}
                    <div
                      className="rounded-[10px] border p-3 flex items-center justify-between gap-3"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <div>
                        <div className="text-[12.5px] font-semibold">
                          {t('打开面板自动总结', 'Auto-Summarize on Open')}
                        </div>
                        <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                          {t(
                            '唤起空白会话时自动调用默认总结提示词',
                            'Automatically runs the default summary prompt on fresh pages',
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={settings.autoSummarizeOnOpen}
                        onClick={() =>
                          onUpdateSettings({
                            ...settings,
                            autoSummarizeOnOpen: !settings.autoSummarizeOnOpen,
                          })
                        }
                        className="fm-switch relative w-9 h-5 rounded-full shrink-0 cursor-pointer"
                        style={{
                          backgroundColor: settings.autoSummarizeOnOpen
                            ? 'var(--switch-on-bg)'
                            : 'var(--switch-off-bg)',
                        }}
                      >
                        <span
                          className="fm-switch-thumb block w-4 h-4 rounded-full shadow"
                          style={{
                            backgroundColor: settings.autoSummarizeOnOpen
                              ? 'var(--switch-on-thumb)'
                              : 'var(--switch-off-thumb)',
                            transform: settings.autoSummarizeOnOpen
                              ? 'translateX(18px)'
                              : 'translateX(2px)',
                          }}
                        />
                      </button>
                    </div>

                    {/* Context Max Chars */}
                    <div
                      className="rounded-[10px] border p-3 space-y-2"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[12.5px] font-semibold">
                          {t('网页正文提取上限', 'Page Extraction Limit')}
                        </span>
                        <span
                          className="font-mono-tabular text-[12px] font-semibold"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          {formatCharPreset(settings.contextMaxChars)} {t('字', 'chars')}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={CONTEXT_CHAR_MIN}
                        max={CONTEXT_CHAR_MAX}
                        step={10000}
                        value={Math.min(CONTEXT_CHAR_MAX, Math.max(CONTEXT_CHAR_MIN, settings.contextMaxChars))}
                        onChange={(e) =>
                          onUpdateSettings({
                            ...settings,
                            contextMaxChars: Number(e.target.value),
                          })
                        }
                        className="zephyr-slider"
                      />
                      <div className="grid grid-cols-4 gap-1.5">
                        {CONTEXT_CHAR_PRESETS.map((val) => {
                          const active = settings.contextMaxChars === val;
                          return (
                            <button
                              key={val}
                              type="button"
                              onClick={() =>
                                onUpdateSettings({ ...settings, contextMaxChars: val })
                              }
                              className="fm-pressable py-1 rounded-[7px] font-mono-tabular text-[11.5px] border cursor-pointer"
                              style={{
                                backgroundColor: active
                                  ? 'var(--accent-soft)'
                                  : 'var(--bg-subtle)',
                                borderColor: active ? 'var(--accent-border)' : 'transparent',
                                color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                                fontWeight: active ? 600 : 400,
                              }}
                            >
                              {formatCharPreset(val)}
                            </button>
                          );
                        })}
                      </div>
                      <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        {t(
                          '支持最高 500k 字符提取，超出上限将在段落边界平滑截断。',
                          'Supports up to 500k chars; trims cleanly at paragraph boundaries.',
                        )}
                      </div>
                    </div>

                    {/* Keyboard Shortcuts */}
                    <div
                      className="rounded-[10px] border p-3 space-y-2"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[12.5px] font-semibold">
                            {t('快捷键唤起', 'Keyboard Shortcuts')}
                          </span>
                          <span
                            className="text-[10.5px] font-mono-tabular px-1.5 py-[1px] rounded"
                            style={{
                              backgroundColor: 'var(--bg-subtle)',
                              color: 'var(--text-muted)',
                            }}
                          >
                            {shortcuts.osLabel}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={openChromeShortcuts}
                          className="fm-pressable inline-flex items-center gap-1 text-[12px] font-medium cursor-pointer hover:underline"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          {t('自定义快捷键', 'Customize')}
                          <ExternalLink strokeWidth={1.85} className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div
                        className="space-y-2 text-[12px]"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        {(
                          [
                            {
                              label: t('打开 / 关闭面板', 'Toggle panel'),
                              keys: shortcuts.togglePanel,
                            },
                            {
                              label: t('唤起并立即总结当前页', 'Open & summarize page'),
                              keys: shortcuts.summarizePage,
                            },
                          ] as const
                        ).map((row) => (
                          <div key={row.label} className="flex items-center justify-between gap-2">
                            <span>{row.label}</span>
                            {row.keys && row.keys.length > 0 ? (
                              <span className="inline-flex items-center gap-1">
                                {row.keys.map((key, kIdx) => (
                                  <React.Fragment key={`${key}-${kIdx}`}>
                                    {shortcuts.os !== 'mac' && kIdx > 0 && (
                                      <span
                                        className="text-[10.5px]"
                                        style={{ color: 'var(--text-muted)' }}
                                      >
                                        +
                                      </span>
                                    )}
                                    <kbd
                                      className="font-mono-tabular text-[11.5px] min-w-[22px] text-center px-1.5 py-0.5 rounded-[6px] border"
                                      style={{
                                        backgroundColor: 'var(--bg-subtle)',
                                        borderColor: 'var(--border-strong)',
                                        color: 'var(--text-primary)',
                                      }}
                                    >
                                      {key}
                                    </kbd>
                                  </React.Fragment>
                                ))}
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={openChromeShortcuts}
                                title={t(
                                  '默认快捷键可能与其他扩展冲突，点击前往 Chrome 快捷方式设置',
                                  'Default shortcut may conflict with another extension; click to assign in Chrome',
                                )}
                                className="fm-pressable inline-flex items-center gap-1 px-2 py-0.5 rounded-[6px] border text-[11px] hover:bg-[var(--bg-subtle)] cursor-pointer"
                                style={{
                                  borderColor: 'var(--border-strong)',
                                  color: 'var(--text-secondary)',
                                }}
                              >
                                <span>{t('未绑定 · 去设置', 'Unbound · Set')}</span>
                              </button>
                            )}
                          </div>
                        ))}
                        {(!shortcuts.togglePanel || !shortcuts.summarizePage) && (
                          <div className="text-[11px] pt-0.5" style={{ color: 'var(--text-muted)' }}>
                            {t(
                              '若默认快捷键已被其他扩展占用，Chrome 会自动跳过绑定，点击右侧即可手动指定。',
                              'Chrome skips default shortcuts if another extension already uses them. Click to assign manually.',
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </motion.div>

            {/* Nested Layer: Custom Prompt Editor */}
            <AnimatePresence>
              {editingPrompt && (
                <motion.div
                  key="prompt-editor"
                  variants={DRAWER_VARIANTS}
                  initial="initial"
                  animate="animate"
                  exit="exit"
                  className="absolute inset-0 z-20 flex flex-col"
                  style={{ backgroundColor: 'var(--bg-canvas)' }}
                >
                  <div
                    className="flex items-center justify-between px-3 py-2.5 border-b"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => setEditingPrompt(null)}
                      className="fm-pressable inline-flex items-center gap-1.5 text-[13px] font-semibold cursor-pointer"
                    >
                      <ArrowLeft strokeWidth={1.85} className="w-[18px] h-[18px]" />
                      {t('编辑自定义提示词', 'Edit Custom Prompt')}
                    </button>
                    <button
                      type="button"
                      onClick={handleSavePrompt}
                      className="fm-pressable inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[8px] text-[12px] font-medium cursor-pointer hover:opacity-90"
                      style={{
                        backgroundColor: 'var(--btn-primary-bg)',
                        color: 'var(--btn-primary-fg)',
                      }}
                    >
                      <Check strokeWidth={2.2} className="w-4 h-4" />
                      {t('保存', 'Save')}
                    </button>
                  </div>

                  <div className="flex-1 overflow-y-auto p-3 space-y-3">
                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <label
                          className="text-[11.5px] font-medium"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          {t('提示词名称', 'Prompt Name')}
                        </label>
                        <input
                          type="text"
                          value={editingPrompt.name}
                          onChange={(e) =>
                            setEditingPrompt({ ...editingPrompt, name: e.target.value })
                          }
                          placeholder={t('如：论文精读', 'e.g. Paper Digest')}
                          className="w-full rounded-[8px] border px-2.5 py-1.5 text-[12.5px] outline-none focus:border-[var(--accent)]"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            borderColor: 'var(--border-subtle)',
                          }}
                        />
                      </div>

                      <div className="space-y-1">
                        <label
                          className="text-[11.5px] font-medium"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          {t('/ 快捷指令（可选）', '/ Slash Command (optional)')}
                        </label>
                        <div className="relative">
                          <span
                            className="absolute left-2.5 top-1/2 -translate-y-1/2 font-mono-tabular text-[12px]"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            /
                          </span>
                          <input
                            type="text"
                            value={editingPrompt.slashCommand || ''}
                            onChange={(e) =>
                              setEditingPrompt({ ...editingPrompt, slashCommand: e.target.value })
                            }
                            placeholder="paper"
                            className="w-full rounded-[8px] border pl-5 pr-2.5 py-1.5 text-[12.5px] font-mono-tabular outline-none focus:border-[var(--accent)]"
                            style={{
                              backgroundColor: 'var(--bg-surface)',
                              borderColor: 'var(--border-subtle)',
                            }}
                          />
                        </div>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <label
                        className="text-[11.5px] font-medium"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        {t('简短说明（用于指令面板预览）', 'Short Description')}
                      </label>
                      <input
                        type="text"
                        value={editingPrompt.description}
                        onChange={(e) =>
                          setEditingPrompt({ ...editingPrompt, description: e.target.value })
                        }
                        placeholder={t(
                          '提炼研究问题、实验方法与核心结论',
                          'Extract research question, methodology & key findings',
                        )}
                        className="w-full rounded-[8px] border px-2.5 py-1.5 text-[12.5px] outline-none focus:border-[var(--accent)]"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border-subtle)',
                        }}
                      />
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <label
                          className="text-[11.5px] font-medium"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          {t('提示词正文', 'Prompt Content')}
                        </label>
                        <span className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                          {t('点击变量插入光标处', 'Click variable to insert')}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {PROMPT_VARIABLES.map((v) => (
                          <button
                            key={v.token}
                            type="button"
                            onClick={() => handleInsertVariable(v.token)}
                            className="fm-pressable inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[6px] text-[11px] border hover:bg-[var(--bg-subtle)] cursor-pointer"
                            style={{
                              backgroundColor: 'var(--bg-surface)',
                              borderColor: 'var(--border-subtle)',
                              color: 'var(--text-secondary)',
                            }}
                          >
                            <Sparkles strokeWidth={1.85} className="w-3 h-3" style={{ color: 'var(--text-primary)' }} />
                            <span className="font-mono-tabular">{v.token}</span>
                            <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                              {isZh ? v.label : v.labelEn}
                            </span>
                          </button>
                        ))}
                      </div>
                      <textarea
                        ref={promptTextareaRef}
                        rows={7}
                        value={editingPrompt.content}
                        onChange={(e) =>
                          setEditingPrompt({ ...editingPrompt, content: e.target.value })
                        }
                        placeholder={t(
                          '直接写自然语言提示词即可。若未包含 {{content}}，系统会自动附带当前网页正文作为上下文。',
                          'Write your prompt in plain language. If {{content}} is omitted, the current webpage content is attached automatically.',
                        )}
                        className="w-full rounded-[8px] border p-2.5 text-[12.5px] leading-relaxed outline-none focus:border-[var(--accent)]"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border-subtle)',
                        }}
                      />
                    </div>

                    <div className="space-y-1">
                      <label
                        className="text-[11.5px] font-medium"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        {t(
                          '覆盖全局 System Prompt（可选，留空沿用全局）',
                          'Override Global System Prompt (optional)',
                        )}
                      </label>
                      <textarea
                        rows={3}
                        value={editingPrompt.overrideSystem || ''}
                        onChange={(e) =>
                          setEditingPrompt({ ...editingPrompt, overrideSystem: e.target.value })
                        }
                        placeholder={t(
                          '仅当该提示词需要特殊角色设定时填写...',
                          'Leave blank to inherit the global System Prompt...',
                        )}
                        className="w-full rounded-[8px] border p-2 text-[12px] leading-relaxed outline-none focus:border-[var(--accent)]"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border-subtle)',
                        }}
                      />
                    </div>

                    <div
                      className="rounded-[10px] border p-2.5 flex items-center justify-between"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <div>
                        <div className="text-[12px] font-medium">
                          {t('置顶到快捷提示词', 'Pin Prompt')}
                        </div>
                        <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                          {t('优先展示在 / 指令列表顶部', 'Shown first in the / command menu')}
                        </div>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={editingPrompt.pinned}
                        onClick={() =>
                          setEditingPrompt({ ...editingPrompt, pinned: !editingPrompt.pinned })
                        }
                        className="fm-switch fm-switch-sm relative w-8 h-[18px] rounded-full cursor-pointer"
                        style={{
                          backgroundColor: editingPrompt.pinned
                            ? 'var(--switch-on-bg)'
                            : 'var(--switch-off-bg)',
                        }}
                      >
                        <span
                          className="fm-switch-thumb block w-3.5 h-3.5 rounded-full shadow"
                          style={{
                            backgroundColor: editingPrompt.pinned
                              ? 'var(--switch-on-thumb)'
                              : 'var(--switch-off-thumb)',
                            transform: editingPrompt.pinned
                              ? 'translateX(16px)'
                              : 'translateX(2px)',
                          }}
                        />
                      </button>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
