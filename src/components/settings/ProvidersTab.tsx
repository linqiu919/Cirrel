import { useEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { AnimatePresence, m } from 'motion/react';
import { Check, ChevronDown, ChevronRight, Search, Trash2 } from 'lucide-react';
import type {
  AppSettings,
  ConnectionTestResult,
  FetchedModelItem,
  FetchModelsResult,
  LLMProtocol,
  MagpieProbeResult,
  OpenAIApiMode,
  ProviderProfile,
} from '../../types';
import {
  CONTEXT_WINDOW_MAX,
  CONTEXT_WINDOW_MIN,
  CONTEXT_WINDOW_PRESETS,
  DEEPSEEK_DEFAULT_PROFILE_ID,
  DEEPSEEK_PROTOCOL_URLS,
  DEFAULT_MAX_OUTPUT_TOKENS,
  MAX_OUTPUT_TOKENS_MAX,
  MAX_OUTPUT_TOKENS_MIN,
  PROTOCOL_META,
  formatTokenPreset,
  getAllowedProtocolsForProfile,
  isDeepSeekOfficialUrl,
  isLocalEndpoint,
  isProfileConfigured,
} from '../../lib/defaults';
import {
  MAGPIE_DEFAULT_ORIGIN,
  MAGPIE_LOCAL_PROFILE_ID,
  buildMagpieProfile,
  discoverLocalMagpie,
  extractMagpieOrigin,
  getMagpieBaseUrl,
  isMagpieProfile,
  normalizeMagpieOriginInput,
  probeLocalMagpie,
  rememberMagpieOrigin,
} from '../../lib/magpie';
import { formatWindowLabel, inferModelContextWindow } from '../../lib/contextUsage';
import { scoreFuzzyModelMatch } from '../../lib/fuzzyMatch';
import { getModelSpecRecommendation, resolveModelSwitchPatch } from '../../lib/modelSpecs';
import { useI18n } from '../../lib/i18n';
import { describeChatEndpoint } from '../../lib/llm/endpoints';
import { DRAWER_VARIANTS } from '../../lib/motion';
import { LayerHeader } from '../LayerHeader';
import { ModelIcon } from '../ModelIcon';
import {
  DisclosureRow,
  RowText,
  Segmented,
  SecretInput,
  SettingsToggleRow,
} from './primitives';
import { callBackgroundOrLocal, confirmDiscardProfileDraft, type NotifyFn } from './shared';

interface ProvidersTabProps {
  open: boolean;
  settings: AppSettings;
  onUpdateSettings: (next: AppSettings) => void;
  onNotify: NotifyFn;
  /** Filled with a "back to the list" handler while a profile is open, so Escape goes back one layer */
  closeEditorRef: RefObject<(() => void) | null>;
}

type ParamKey = 'temperature' | 'maxTokens' | 'contextWindow';

const THINKING_BUDGET_MIN = 1024;
const THINKING_BUDGET_MAX = 131072;

const NUMBER_FIELD_CLASS = 'ui-input !w-28 !h-9 shrink-0 !rounded-[10px] text-right font-mono-tabular';

export function ProvidersTab({
  open,
  settings,
  onUpdateSettings,
  onNotify,
  closeEditorRef,
}: ProvidersTabProps) {
  const { isZh, t } = useI18n();
  const [expandedProfileId, setExpandedProfileId] = useState<string | null>(null);
  const [draftProfile, setDraftProfile] = useState<ProviderProfile | null>(null);
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<ConnectionTestResult | null>(null);
  const [fetchedModels, setFetchedModels] = useState<FetchedModelItem[]>([]);
  const [fetchingModels, setFetchingModels] = useState(false);
  const [fetchModelsError, setFetchModelsError] = useState<string | null>(null);
  const [modelSearch, setModelSearch] = useState('');
  const [showModelList, setShowModelList] = useState(false);
  const [magpieProbe, setMagpieProbe] = useState<MagpieProbeResult | null>(null);
  const [connectingMagpie, setConnectingMagpie] = useState(false);
  const [showCustomMagpiePort, setShowCustomMagpiePort] = useState(false);
  const [customMagpiePort, setCustomMagpiePort] = useState('');
  const [openParam, setOpenParam] = useState<ParamKey | null>(null);
  // Latest values for async callbacks (fetch models / test connection may resolve after the user moved on)
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const expandedIdRef = useRef(expandedProfileId);
  expandedIdRef.current = expandedProfileId;

  const resetInlineProfileAux = () => {
    setShowKey(false);
    setTesting(false);
    setTestResult(null);
    setFetchedModels([]);
    setFetchingModels(false);
    setFetchModelsError(null);
    setModelSearch('');
    setShowModelList(false);
    setOpenParam(null);
  };

  useEffect(() => {
    if (!open) return;
    resetInlineProfileAux();
    setExpandedProfileId(null);
    setDraftProfile(null);

    let cancelled = false;
    // Defer local Magpie probe until after the drawer slide-in spring settles (~260ms)
    // so fast localhost responses do not trigger layout/settings re-renders mid-animation.
    const probeTimer = window.setTimeout(() => {
      if (cancelled) return;
      const existingMagpie = settingsRef.current.profiles.find((p) => isMagpieProfile(p));
      const probeOrigin = existingMagpie
        ? extractMagpieOrigin(existingMagpie.baseUrl)
        : undefined;
      const probeKey = existingMagpie?.apiKey || '';

      callBackgroundOrLocal<MagpieProbeResult>(
        {
          type: 'ZEPHYR_PROBE_MAGPIE',
          origin: probeOrigin,
          apiKey: probeKey,
          includeModels: true,
          explicitOnly: Boolean(existingMagpie),
        },
        async () =>
          existingMagpie && probeOrigin
            ? probeLocalMagpie({
                origin: probeOrigin,
                apiKey: probeKey,
                includeModels: true,
              })
            : discoverLocalMagpie({
                preferredOrigin: probeOrigin,
                apiKey: probeKey,
                includeModels: true,
              }),
      )
        .then((res) => {
          if (cancelled) return;
          setMagpieProbe(res);
          if (res.ok && Array.isArray(res.models) && res.models.length > 0) {
            const latest = settingsRef.current;
            const currentMagpie = latest.profiles.find((p) => isMagpieProfile(p));
            if (currentMagpie) {
              const changed =
                JSON.stringify(currentMagpie.availableModels || []) !== JSON.stringify(res.models);
              if (changed) {
                const nextProfiles = latest.profiles.map((p) =>
                  p.id === currentMagpie.id ? { ...p, availableModels: res.models } : p,
                );
                onUpdateSettings({ ...latest, profiles: nextProfiles });
              }
              if (expandedIdRef.current === currentMagpie.id) {
                setFetchedModels(res.models);
                setDraftProfile((prev) =>
                  prev && prev.id === currentMagpie.id
                    ? { ...prev, availableModels: res.models }
                    : prev,
                );
              }
            }
          }
        })
        .catch(() => {
          if (!cancelled) setMagpieProbe({ ok: false, origin: probeOrigin || MAGPIE_DEFAULT_ORIGIN });
        });
    }, 260);

    return () => {
      cancelled = true;
      window.clearTimeout(probeTimer);
    };
  }, [open]);

  const hasMagpieProfile = useMemo(
    () => settings.profiles.some((p) => isMagpieProfile(p)),
    [settings.profiles],
  );

  // Keep expanded Magpie editor model list in sync when background focus-sync updates availableModels
  const savedMagpieModels = useMemo(
    () => settings.profiles.find((p) => isMagpieProfile(p))?.availableModels,
    [settings.profiles],
  );
  useEffect(() => {
    if (!open || !expandedProfileId || !savedMagpieModels || savedMagpieModels.length === 0) return;
    const expanded = settingsRef.current.profiles.find((p) => p.id === expandedProfileId);
    if (!expanded || !isMagpieProfile(expanded)) return;
    setFetchedModels((prev) =>
      JSON.stringify(prev) === JSON.stringify(savedMagpieModels) ? prev : savedMagpieModels,
    );
    setDraftProfile((prev) => {
      if (!prev || prev.id !== expanded.id) return prev;
      if (JSON.stringify(prev.availableModels || []) === JSON.stringify(savedMagpieModels)) {
        return prev;
      }
      return { ...prev, availableModels: savedMagpieModels };
    });
  }, [open, expandedProfileId, savedMagpieModels]);

  const handleConnectMagpie = async (explicitInput?: string) => {
    if (connectingMagpie) return;
    const hasCustomInput = typeof explicitInput === 'string' && explicitInput.trim().length > 0;
    const targetOrigin = hasCustomInput
      ? normalizeMagpieOriginInput(explicitInput)
      : magpieProbe?.origin || MAGPIE_DEFAULT_ORIGIN;
    if (!targetOrigin) {
      onNotify(
        'error',
        t('端口或地址格式无效', 'Invalid port or address'),
        t('请输入有效端口号（如 3425）或完整地址', 'Enter a valid port (e.g. 3425) or URL'),
      );
      return;
    }
    setConnectingMagpie(true);
    try {
      const result =
        !hasCustomInput && magpieProbe?.ok && Array.isArray(magpieProbe.models)
          ? magpieProbe
          : await callBackgroundOrLocal<MagpieProbeResult>(
              {
                type: 'ZEPHYR_PROBE_MAGPIE',
                origin: targetOrigin,
                includeModels: true,
                explicitOnly: hasCustomInput,
              },
              async () =>
                hasCustomInput
                  ? probeLocalMagpie({ origin: targetOrigin, includeModels: true })
                  : discoverLocalMagpie({ preferredOrigin: targetOrigin, includeModels: true }),
            );

      setMagpieProbe(result);
      if (!result.ok) {
        onNotify(
          'error',
          t('未检测到本地 Magpie 网关', 'Local Magpie gateway not found'),
          isZh
            ? `未能连接到 ${targetOrigin}，请确认 Magpie 已启动且端口正确`
            : `Could not reach ${targetOrigin}. Check that Magpie is running on this port.`,
        );
        return;
      }

      const latest = settingsRef.current;
      const existing = latest.profiles.find((p) => isMagpieProfile(p));
      const nextMagpie = buildMagpieProfile({
        origin: result.origin,
        models: result.models || [],
        existing,
      });

      const nextProfiles = existing
        ? latest.profiles.map((p) => (p.id === existing.id ? nextMagpie : p))
        : [nextMagpie, ...latest.profiles];
      const currentActive = latest.profiles.find((p) => p.id === latest.activeProfileId);
      const shouldActivate = !currentActive || !isProfileConfigured(currentActive);

      onUpdateSettings({
        ...latest,
        profiles: nextProfiles,
        activeProfileId: shouldActivate ? nextMagpie.id : latest.activeProfileId,
      });
      setShowCustomMagpiePort(false);
      setCustomMagpiePort('');

      const count = nextMagpie.availableModels?.length || 0;
      onNotify(
        'success',
        t('已连接本地 Magpie', 'Connected to local Magpie'),
        count > 0
          ? isZh
            ? `已同步 ${count} 个可用模型${shouldActivate ? `，当前使用 ${nextMagpie.model}` : '，可在底部模型列表随时切换'}`
            : `Synced ${count} models${shouldActivate ? ` · active: ${nextMagpie.model}` : ' · available in model picker'}`
          : t(
              '连接成功，但 Magpie 尚未启用任何模型',
              'Connected, but no models are enabled in Magpie yet',
            ),
      );
    } finally {
      setConnectingMagpie(false);
    }
  };

  const filteredFetchedModels = useMemo(() => {
    const q = modelSearch.trim();
    if (!q) return fetchedModels;
    return fetchedModels
      .map((item) => ({
        item,
        score: scoreFuzzyModelMatch(q, { id: item.id, label: item.label }),
      }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score)
      .map((entry) => entry.item);
  }, [fetchedModels, modelSearch]);

  const draftAvailableModels = useMemo(
    () => (fetchedModels.length > 0 ? fetchedModels : draftProfile?.availableModels),
    [fetchedModels, draftProfile?.availableModels],
  );

  const draftModelSpec = useMemo(() => {
    if (!draftProfile) return null;
    return getModelSpecRecommendation(draftProfile.model, draftProfile.protocol, {
      availableModels: draftAvailableModels,
      thinkingEnabled: draftProfile.thinkingEnabled,
    });
  }, [draftProfile?.model, draftProfile?.protocol, draftProfile?.thinkingEnabled, draftAvailableModels]);

  const applySelectedModelToDraft = (nextModelId: string) => {
    setDraftProfile((prev) => {
      if (!prev) return prev;
      const patch = resolveModelSwitchPatch(prev, nextModelId, fetchedModels);
      return { ...prev, ...patch };
    });
  };

  const isDraftDirty = useMemo(() => {
    if (!draftProfile) return false;
    const saved = settings.profiles.find((p) => p.id === draftProfile.id);
    if (!saved) return true;
    return (
      draftProfile.name !== saved.name ||
      draftProfile.protocol !== saved.protocol ||
      (draftProfile.openaiApiMode || 'chat') !== (saved.openaiApiMode || 'chat') ||
      draftProfile.baseUrl !== saved.baseUrl ||
      draftProfile.apiKey !== saved.apiKey ||
      draftProfile.model !== saved.model ||
      draftProfile.temperature !== saved.temperature ||
      draftProfile.maxTokens !== saved.maxTokens ||
      draftProfile.contextWindow !== saved.contextWindow ||
      draftProfile.thinkingEnabled !== saved.thinkingEnabled ||
      draftProfile.thinkingBudget !== saved.thinkingBudget
    );
  }, [draftProfile, settings.profiles]);

  const closeEditor = () => {
    if (isDraftDirty && !confirmDiscardProfileDraft(isZh)) return;
    setExpandedProfileId(null);
    setDraftProfile(null);
    resetInlineProfileAux();
  };

  useEffect(() => {
    closeEditorRef.current = draftProfile ? closeEditor : null;
    return () => {
      closeEditorRef.current = null;
    };
  });

  const openEditor = (profile: ProviderProfile) => {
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
      name: t(`新模型 ${settings.profiles.length + 1}`, `New model ${settings.profiles.length + 1}`),
      protocol: 'openai',
      baseUrl: PROTOCOL_META.openai.defaultBaseUrl,
      apiKey: '',
      model: '',
      temperature: 0.3,
      maxTokens: DEFAULT_MAX_OUTPUT_TOKENS,
      thinkingEnabled: false,
      thinkingBudget: 2048,
    };
    // Kept as a local draft only: persisted (and listed) once the user saves it
    openEditor(newProfile);
  };

  const handleProtocolChange = (protocol: LLMProtocol) => {
    if (!draftProfile) return;
    const prevMeta = PROTOCOL_META[draftProfile.protocol];
    const nextMeta = PROTOCOL_META[protocol];
    const isDeepSeek =
      draftProfile.id === DEEPSEEK_DEFAULT_PROFILE_ID ||
      isDeepSeekOfficialUrl(draftProfile.baseUrl);
    const isMagpie = isMagpieProfile(draftProfile);
    const trimmedUrl = draftProfile.baseUrl.trim().replace(/\/+$/, '');
    const deepseekPrevUrl = DEEPSEEK_PROTOCOL_URLS[draftProfile.protocol];
    const deepseekNextUrl = DEEPSEEK_PROTOCOL_URLS[protocol];

    let nextBaseUrl = draftProfile.baseUrl;
    if (isMagpie) {
      nextBaseUrl = getMagpieBaseUrl(extractMagpieOrigin(draftProfile.baseUrl), protocol);
    } else if (isDeepSeek && deepseekNextUrl) {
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

    const keepModels = (isDeepSeek && Boolean(deepseekNextUrl)) || isMagpie;
    setTestResult(null);
    if (!keepModels) {
      setFetchedModels([]);
      setShowModelList(false);
    }
    setFetchModelsError(null);
    setModelSearch('');
    setDraftProfile({
      ...draftProfile,
      protocol,
      baseUrl: nextBaseUrl,
      availableModels: keepModels ? draftProfile.availableModels : undefined,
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
        (draftProfile.id === MAGPIE_LOCAL_PROFILE_ID
          ? getMagpieBaseUrl(MAGPIE_DEFAULT_ORIGIN, draftProfile.protocol)
          : draftProfile.id === DEEPSEEK_DEFAULT_PROFILE_ID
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

    const exists = settings.profiles.some((p) => p.id === saved.id);
    const profiles = exists
      ? settings.profiles.map((p) => (p.id === saved.id ? saved : p))
      : [...settings.profiles, saved];
    // Saving must not silently switch the active model (it may be mid-conversation on another protocol);
    // only adopt the saved profile when the current active one is unusable.
    const currentActive = settings.profiles.find((p) => p.id === settings.activeProfileId);
    onUpdateSettings({
      ...settings,
      profiles,
      activeProfileId:
        currentActive && isProfileConfigured(currentActive) ? settings.activeProfileId : saved.id,
    });
    setDraftProfile(saved);
    if (isMagpieProfile(saved)) {
      void rememberMagpieOrigin(extractMagpieOrigin(saved.baseUrl));
    }
    onNotify('success', t('模型配置已保存', 'Profile saved'), `${saved.name} · ${saved.model}`);
  };

  const handleDeleteProfile = (id: string) => {
    if (!settings.profiles.some((p) => p.id === id)) {
      // Unsaved new profile: just discard the draft
      setExpandedProfileId(null);
      setDraftProfile(null);
      resetInlineProfileAux();
      return;
    }
    if (settings.profiles.length <= 1) {
      onNotify('error', t('至少需要保留一个模型配置', 'At least one profile is required'));
      return;
    }
    const target = settings.profiles.find((p) => p.id === id);
    if (
      !window.confirm(
        isZh
          ? `确定删除模型配置「${target?.name || id}」吗？其 API Key 将一并删除且无法恢复。`
          : `Delete profile "${target?.name || id}"? Its API key will be removed permanently.`,
      )
    ) {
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
    const requestProfileId = draftProfile.id;
    setFetchingModels(true);
    setFetchModelsError(null);
    setModelSearch('');

    try {
      const result = await callBackgroundOrLocal<FetchModelsResult>(
        { type: 'ZEPHYR_FETCH_MODELS', profile: draftProfile },
        async () => {
          const { fetchProviderModels } = await import('../../lib/llm');
          return fetchProviderModels(draftProfile);
        },
      );

      if (result.ok) {
        const models = Array.isArray(result.models) ? result.models : [];
        // Persist against the latest settings, unless the list belongs to an address or key not saved yet
        const latest = settingsRef.current;
        const isSavedEndpoint = latest.profiles.some(
          (p) =>
            p.id === requestProfileId &&
            p.protocol === draftProfile.protocol &&
            p.baseUrl === draftProfile.baseUrl &&
            p.apiKey === draftProfile.apiKey,
        );
        if (isSavedEndpoint) {
          onUpdateSettings({
            ...latest,
            profiles: latest.profiles.map((p) =>
              p.id === requestProfileId ? { ...p, availableModels: models } : p,
            ),
          });
        }
        // User switched to another profile meanwhile: don't leak this list into its editor
        if (expandedIdRef.current !== requestProfileId) return;
        setFetchedModels(models);
        setShowModelList(true);
        setDraftProfile((prev) =>
          prev && prev.id === requestProfileId ? { ...prev, availableModels: models } : prev,
        );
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
      } else if (expandedIdRef.current === requestProfileId) {
        setFetchModelsError(result.message || t('获取模型列表失败', 'Failed to fetch models'));
      }
    } catch (err) {
      if (expandedIdRef.current === requestProfileId) {
        setFetchModelsError(err instanceof Error ? err.message : String(err));
      }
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
    const requestProfileId = draftProfile.id;
    setTesting(true);
    setTestResult(null);
    try {
      const result = await callBackgroundOrLocal<ConnectionTestResult>(
        { type: 'ZEPHYR_TEST_CONNECTION', profile: draftProfile },
        async () => {
          const { testProviderConnection } = await import('../../lib/llm');
          return testProviderConnection(draftProfile);
        },
      );

      if (expandedIdRef.current !== requestProfileId) return;
      setTestResult(result);
    } catch (err) {
      if (expandedIdRef.current !== requestProfileId) return;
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

  const patchDraft = (patch: Partial<ProviderProfile>) =>
    setDraftProfile((prev) => (prev ? { ...prev, ...patch } : prev));

  const describeProfile = (p: ProviderProfile): string =>
    [
      p.model.trim() || t('还没选模型', 'No model yet'),
      !p.apiKey.trim() && !isLocalEndpoint(p.baseUrl) && t('未填 Key', 'No key'),
      isMagpieProfile(p) &&
        magpieProbe &&
        (magpieProbe.ok
          ? magpieProbe.version && `v${magpieProbe.version}`
          : t('未运行', 'Not running')),
    ]
      .filter(Boolean)
      .join(' · ');

  const renderEditor = (draft: ProviderProfile) => {
    const isSaved = settings.profiles.some((p) => p.id === draft.id);
    const active = draft.id === settings.activeProfileId;
    const isMagpie = isMagpieProfile(draft);
    const hasModel = Boolean(draft.model.trim());
    const baseProtocols = getAllowedProtocolsForProfile(draft.id);
    const protocols = baseProtocols.includes(draft.protocol)
      ? baseProtocols
      : [...baseProtocols, draft.protocol];
    const inferredWindow =
      draftModelSpec?.contextWindow ??
      inferModelContextWindow(draft.model, draft.protocol, draftAvailableModels);
    const autoWindowLabel = t(
      `自动，${formatWindowLabel(inferredWindow)}`,
      `Auto, ${formatWindowLabel(inferredWindow)}`,
    );
    const isUsingRecommended =
      draftModelSpec &&
      (draft.contextWindow ?? draftModelSpec.contextWindow) ===
        draftModelSpec.recommendedContextWindow &&
      draft.maxTokens === draftModelSpec.recommendedMaxOutput;
    const exceedsOutputLimit =
      draftModelSpec &&
      draftModelSpec.outputSource !== 'inferred' &&
      draft.maxTokens > draftModelSpec.maxOutputLimit;
    const maxTemperature = draft.protocol === 'anthropic' ? 1 : 2;
    const toggleParam = (key: ParamKey) => setOpenParam((prev) => (prev === key ? null : key));

    return (
      <m.div
        key="profile-editor"
        variants={DRAWER_VARIANTS}
        initial="initial"
        animate="animate"
        exit="exit"
        className="absolute inset-0 z-10 flex flex-col"
        style={{ backgroundColor: 'var(--bg-canvas)' }}
      >
        <LayerHeader
          title={draft.name.trim() || t('未命名', 'Untitled')}
          onBack={closeEditor}
        >
          {isDraftDirty && (
            <span className="ui-sub shrink-0 px-2">{t('未保存', 'Not saved')}</span>
          )}
          {isSaved && settings.profiles.length > 1 && (
            <button
              type="button"
              onClick={() => handleDeleteProfile(draft.id)}
              title={t('删除', 'Delete')}
              aria-label={t('删除', 'Delete')}
              className="ui-ib ui-ib-danger fm-pressable"
            >
              <Trash2 strokeWidth={1.6} className="w-[18px] h-[18px]" />
            </button>
          )}
        </LayerHeader>

        <div className="flex-1 min-h-0 overflow-y-auto px-5 pt-4 pb-6 space-y-4">
          <div className="ui-group">
            <label className="ui-row">
              <span className="shrink-0 font-medium">{t('名称', 'Name')}</span>
              <input
                type="text"
                value={draft.name}
                onChange={(e) => patchDraft({ name: e.target.value })}
                placeholder={t('例如：日常用', 'e.g. Everyday')}
                className="min-w-0 flex-1 bg-transparent text-right outline-none placeholder:text-[var(--text-muted)]"
              />
            </label>
            <div className="ui-row">
              <RowText title={t('协议', 'Format')} />
              {protocols.length === 1 ? (
                <span style={{ color: 'var(--text-muted)' }}>
                  {PROTOCOL_META[protocols[0]].shortLabel}
                </span>
              ) : (
                <Segmented
                  label={t('协议', 'Format')}
                  value={draft.protocol}
                  onChange={handleProtocolChange}
                  options={protocols.map((proto) => ({
                    value: proto,
                    label: PROTOCOL_META[proto].shortLabel,
                  }))}
                />
              )}
            </div>
            {draft.protocol === 'openai' && (
              <div className="ui-row">
                <RowText title={t('接口模式', 'API')} />
                <Segmented<OpenAIApiMode>
                  label={t('接口模式', 'API')}
                  value={draft.openaiApiMode || 'chat'}
                  onChange={(openaiApiMode) => {
                    setTestResult(null);
                    patchDraft({ openaiApiMode });
                  }}
                  options={[
                    { value: 'chat', label: 'Chat' },
                    { value: 'responses', label: 'Responses' },
                  ]}
                />
              </div>
            )}
            {isSaved && (
              <div className="ui-row">
                <RowText title={t('当前使用', 'In use')} />
                {active ? (
                  <Check strokeWidth={2.2} className="w-[18px] h-[18px]" style={{ color: 'var(--ac)' }} />
                ) : (
                  <button
                    type="button"
                    onClick={() => onUpdateSettings({ ...settings, activeProfileId: draft.id })}
                    className="ui-link"
                  >
                    {t('换成这个', 'Use this one')}
                  </button>
                )}
              </div>
            )}
          </div>

          <label className="block">
            <span className="ui-label">{t('接口地址', 'API address')}</span>
            <input
              type="url"
              value={draft.baseUrl}
              onChange={(e) => patchDraft({ baseUrl: e.target.value })}
              placeholder={
                (draft.id === DEEPSEEK_DEFAULT_PROFILE_ID
                  ? DEEPSEEK_PROTOCOL_URLS[draft.protocol]
                  : undefined) || PROTOCOL_META[draft.protocol].defaultBaseUrl
              }
              className="ui-input"
            />
            <span className="ui-sub block mt-1.5 break-all">
              {t('实际请求', 'Requests go to')} {describeChatEndpoint(draft)}
            </span>
          </label>

          {!isMagpie && (
            <div>
              <div className="ui-label">
                <span>API Key</span>
                <span className="ui-sub">{t('只存在本机', 'Stored on this device')}</span>
              </div>
              <SecretInput
                value={draft.apiKey}
                onChange={(apiKey) => patchDraft({ apiKey })}
                placeholder={PROTOCOL_META[draft.protocol].placeholderKey}
                revealed={showKey}
                onToggleReveal={() => setShowKey((v) => !v)}
              />
            </div>
          )}

          <div>
            <div className="ui-label">
              <span>{t('模型', 'Model')}</span>
              <button
                type="button"
                onClick={handleFetchModels}
                disabled={fetchingModels}
                className="ui-link"
              >
                {fetchingModels ? t('获取中', 'Loading') : t('获取列表', 'Load list')}
              </button>
            </div>
            <div className="relative">
              <input
                type="text"
                aria-label={t('模型', 'Model')}
                value={draft.model}
                onChange={(e) => patchDraft({ model: e.target.value })}
                placeholder={t('填写模型 ID，或获取列表来选', 'Type a model ID, or load the list')}
                className={`ui-input ${fetchedModels.length > 0 ? '!pr-11' : ''}`}
              />
              {fetchedModels.length > 0 && (
                <button
                  type="button"
                  aria-expanded={showModelList}
                  onClick={() => setShowModelList((v) => !v)}
                  title={t('选择模型', 'Choose a model')}
                  aria-label={t('选择模型', 'Choose a model')}
                  className="ui-ib ui-ib-sm absolute right-1.5 top-[5px] hover:!bg-[var(--bg-hover)]"
                >
                  <ChevronDown
                    strokeWidth={1.6}
                    className={`w-4 h-4 transition-transform duration-150 ${
                      showModelList ? 'rotate-180' : ''
                    }`}
                  />
                </button>
              )}
            </div>

            {fetchModelsError && (
              <div className="ui-note ui-note-error mt-2 break-words">{fetchModelsError}</div>
            )}

            {showModelList && fetchedModels.length > 0 && (
              <div className="ui-pop mt-2 p-1.5">
                {fetchedModels.length > 6 && (
                  <label className="ui-find mb-1">
                    <Search strokeWidth={1.6} className="w-4 h-4 shrink-0" />
                    <input
                      type="text"
                      value={modelSearch}
                      onChange={(e) => setModelSearch(e.target.value)}
                      placeholder={t(
                        `搜索 ${fetchedModels.length} 个模型`,
                        `Search ${fetchedModels.length} models`,
                      )}
                    />
                  </label>
                )}
                <div className="max-h-56 overflow-y-auto">
                  {filteredFetchedModels.length === 0 ? (
                    <p className="ui-sub py-4 text-center">{t('没有找到', 'Nothing found')}</p>
                  ) : (
                    filteredFetchedModels.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          applySelectedModelToDraft(item.id);
                          setShowModelList(false);
                        }}
                        className="ui-mi"
                      >
                        <ModelIcon
                          model={item.id}
                          protocol={draft.protocol}
                          profileName={draft.name}
                          className="w-[18px] h-[18px] shrink-0"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate">{item.id}</span>
                          {item.label && item.label !== item.id && (
                            <span className="ui-sub block truncate">{item.label}</span>
                          )}
                        </span>
                        {draft.model === item.id && (
                          <Check
                            strokeWidth={2.2}
                            className="w-4 h-4"
                            style={{ color: 'var(--ac)' }}
                          />
                        )}
                      </button>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          <section>
            <div className="ui-cap">
              <span>{t('默认参数', 'Defaults')}</span>
              {draftModelSpec &&
                hasModel &&
                (isUsingRecommended ? (
                  <span className="ui-sub">{t('已是推荐值', 'Recommended values')}</span>
                ) : (
                  <button
                    type="button"
                    onClick={() =>
                      patchDraft({
                        contextWindow:
                          draftModelSpec.recommendedContextWindow < draftModelSpec.contextWindow
                            ? draftModelSpec.recommendedContextWindow
                            : undefined,
                        maxTokens: draftModelSpec.recommendedMaxOutput,
                      })
                    }
                    className="ui-link"
                  >
                    {t('用推荐值', 'Use recommended')}
                  </button>
                ))}
            </div>
            <div className="ui-group">
              <div>
                <DisclosureRow
                  title={t('温度', 'Temperature')}
                  status={draft.temperature.toFixed(1)}
                  open={openParam === 'temperature'}
                  onToggle={() => toggleParam('temperature')}
                />
                {openParam === 'temperature' && (
                  <div className="pt-1.5 pb-4">
                    <input
                      type="range"
                      aria-label={t('温度', 'Temperature')}
                      min={0}
                      max={maxTemperature}
                      step={0.1}
                      value={draft.temperature}
                      onChange={(e) => patchDraft({ temperature: Number(e.target.value) })}
                      className="zephyr-slider"
                      style={
                        {
                          '--pct': `${(draft.temperature / maxTemperature) * 100}%`,
                        } as CSSProperties
                      }
                    />
                    <div className="ui-sub mt-2.5 flex justify-between">
                      <span>{t('更稳定', 'Steadier')}</span>
                      <span>{t('更发散', 'Freer')}</span>
                    </div>
                  </div>
                )}
              </div>

              <div>
                <DisclosureRow
                  title={t('单次最大输出', 'Longest answer')}
                  status={draft.maxTokens ? formatTokenPreset(draft.maxTokens) : ''}
                  open={openParam === 'maxTokens'}
                  onToggle={() => toggleParam('maxTokens')}
                />
                {openParam === 'maxTokens' && (
                  <div className="pb-3.5 space-y-2.5">
                    {draftModelSpec && draftModelSpec.outputPresets.length > 0 && (
                      <Segmented<number>
                        label={t('单次最大输出', 'Longest answer')}
                        value={draft.maxTokens}
                        onChange={(maxTokens) => patchDraft({ maxTokens })}
                        options={draftModelSpec.outputPresets.map((val) => ({
                          value: val,
                          label: formatTokenPreset(val),
                        }))}
                      />
                    )}
                    <label className="flex items-center justify-between gap-3">
                      <span className="ui-sub">{t('自己填，单位 token', 'Custom, in tokens')}</span>
                      <input
                        type="number"
                        min={MAX_OUTPUT_TOKENS_MIN}
                        max={MAX_OUTPUT_TOKENS_MAX}
                        step={1024}
                        value={draft.maxTokens || ''}
                        onChange={(e) => {
                          const n = Number(e.target.value.trim() || 0);
                          if (!Number.isNaN(n) && n >= 0) patchDraft({ maxTokens: n });
                        }}
                        onBlur={() =>
                          patchDraft({
                            maxTokens: Math.min(
                              MAX_OUTPUT_TOKENS_MAX,
                              Math.max(
                                MAX_OUTPUT_TOKENS_MIN,
                                Math.round(draft.maxTokens || DEFAULT_MAX_OUTPUT_TOKENS),
                              ),
                            ),
                          })
                        }
                        className={NUMBER_FIELD_CLASS}
                      />
                    </label>
                  </div>
                )}
                {exceedsOutputLimit && (
                  <div className="ui-note ui-note-warn mb-3.5">
                    <span className="min-w-0 flex-1">
                      {t(
                        `这个模型最多输出 ${formatTokenPreset(draftModelSpec.maxOutputLimit)}，请求可能报错。`,
                        `This model stops at ${formatTokenPreset(draftModelSpec.maxOutputLimit)}, so requests may fail.`,
                      )}
                    </span>
                    <button
                      type="button"
                      onClick={() => patchDraft({ maxTokens: draftModelSpec.recommendedMaxOutput })}
                      className="ui-link !text-inherit"
                    >
                      {t('改为', 'Use')} {formatTokenPreset(draftModelSpec.recommendedMaxOutput)}
                    </button>
                  </div>
                )}
              </div>

              <div>
                <DisclosureRow
                  title={t('上下文窗口', 'Context window')}
                  status={
                    draft.contextWindow ? formatWindowLabel(draft.contextWindow) : autoWindowLabel
                  }
                  open={openParam === 'contextWindow'}
                  onToggle={() => toggleParam('contextWindow')}
                />
                {openParam === 'contextWindow' && (
                  <div className="pb-3.5 space-y-2.5">
                    {/* 0 stands for "infer from the model" */}
                    <Segmented<number>
                      label={t('上下文窗口', 'Context window')}
                      value={draft.contextWindow ?? 0}
                      onChange={(val) => patchDraft({ contextWindow: val || undefined })}
                      options={[
                        { value: 0, label: t('自动', 'Auto') },
                        ...CONTEXT_WINDOW_PRESETS.map((val) => ({
                          value: val as number,
                          label: formatTokenPreset(val),
                        })),
                      ]}
                    />
                    <label className="flex items-center justify-between gap-3">
                      <span className="ui-sub">{t('自己填，单位 token', 'Custom, in tokens')}</span>
                      <input
                        type="number"
                        min={CONTEXT_WINDOW_MIN}
                        max={CONTEXT_WINDOW_MAX}
                        step={8192}
                        value={draft.contextWindow ?? ''}
                        placeholder={autoWindowLabel}
                        onChange={(e) => {
                          const raw = e.target.value.trim();
                          const n = Number(raw);
                          if (!raw) patchDraft({ contextWindow: undefined });
                          else if (!Number.isNaN(n)) patchDraft({ contextWindow: n });
                        }}
                        onBlur={() => {
                          if (draft.contextWindow === undefined) return;
                          patchDraft({
                            contextWindow: Math.min(
                              CONTEXT_WINDOW_MAX,
                              Math.max(CONTEXT_WINDOW_MIN, Math.round(draft.contextWindow)),
                            ),
                          });
                        }}
                        className={NUMBER_FIELD_CLASS}
                      />
                    </label>
                  </div>
                )}
              </div>

              <SettingsToggleRow
                title={t('深度思考', 'Deep thinking')}
                description={t(
                  '需要模型支持，回答会更慢',
                  'Needs a model that supports it; answers take longer',
                )}
                checked={draft.thinkingEnabled}
                onChange={(thinkingEnabled) => patchDraft({ thinkingEnabled })}
              />
              {draft.thinkingEnabled && draft.protocol !== 'openai' && (
                <label className="ui-row">
                  <RowText title={t('思考预算', 'Thinking budget')} description="token" />
                  <input
                    type="number"
                    min={THINKING_BUDGET_MIN}
                    max={THINKING_BUDGET_MAX}
                    step={1024}
                    value={draft.thinkingBudget ?? 2048}
                    onChange={(e) => {
                      const n = Number(e.target.value);
                      if (!Number.isNaN(n)) patchDraft({ thinkingBudget: n });
                    }}
                    onBlur={() =>
                      patchDraft({
                        thinkingBudget: Math.min(
                          THINKING_BUDGET_MAX,
                          Math.max(THINKING_BUDGET_MIN, Math.round(draft.thinkingBudget || 2048)),
                        ),
                      })
                    }
                    className={NUMBER_FIELD_CLASS}
                  />
                </label>
              )}
            </div>
            {draftModelSpec && hasModel && (
              <p className="ui-sub mt-2">
                {t(
                  `模型上限：窗口 ${formatWindowLabel(draftModelSpec.contextWindow)}，输出 ${formatTokenPreset(draftModelSpec.maxOutputLimit)}。推荐：窗口 ${formatWindowLabel(draftModelSpec.recommendedContextWindow)}，输出 ${formatTokenPreset(draftModelSpec.recommendedMaxOutput)}。`,
                  `Model limit: ${formatWindowLabel(draftModelSpec.contextWindow)} window, ${formatTokenPreset(draftModelSpec.maxOutputLimit)} output. Recommended: ${formatWindowLabel(draftModelSpec.recommendedContextWindow)} and ${formatTokenPreset(draftModelSpec.recommendedMaxOutput)}.`,
                )}
                {draftModelSpec.source === 'api'
                  ? t('数据来自接口。', ' Reported by the API.')
                  : draftModelSpec.source === 'catalog'
                    ? t('数据来自内置资料。', ' From the built-in model list.')
                    : t('按协议估算。', ' Estimated from the protocol.')}
              </p>
            )}
          </section>
        </div>

        <div
          className="shrink-0 px-5 py-3 border-t space-y-2.5"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          {testResult && (
            <div
              role="status"
              className={`ui-note max-h-24 overflow-y-auto break-words ${testResult.ok ? '' : 'ui-note-error'}`}
              style={
                testResult.ok
                  ? { backgroundColor: 'var(--success-soft)', color: 'var(--success)' }
                  : undefined
              }
            >
              {testResult.message}
            </div>
          )}
          <div className="flex gap-2.5">
            <button
              type="button"
              onClick={handleTestConnection}
              disabled={testing}
              className="ui-btn fm-pressable flex-1"
            >
              {testing ? t('测试中', 'Testing') : t('测试连接', 'Test')}
            </button>
            <button
              type="button"
              onClick={handleSaveDraftProfile}
              className="ui-btn ui-btn-pri fm-pressable flex-1"
            >
              {t('保存', 'Save')}
            </button>
          </div>
        </div>
      </m.div>
    );
  };

  return (
    <>
      <section>
        <div className="ui-cap">
          <span>{t('我的模型', 'My models')}</span>
          <button type="button" onClick={handleCreateProfile} className="ui-link">
            {t('新建', 'New')}
          </button>
        </div>
        <div className="ui-group">
          {settings.profiles.map((p) => {
            const isMagpie = isMagpieProfile(p);
            return (
              <div key={p.id} className="group relative ui-row !gap-2 !py-0">
                <button
                  type="button"
                  onClick={() => openEditor(p)}
                  className="flex-1 min-w-0 flex items-center gap-3 py-[9px] text-left cursor-pointer rounded-[8px]"
                >
                  <ModelIcon
                    model={p.model}
                    protocol={p.protocol}
                    profileName={p.name}
                    providerKind={isMagpie ? 'magpie' : p.providerKind}
                    preferProviderIcon={isMagpie}
                    className="w-5 h-5 shrink-0"
                  />
                  <RowText
                    title={<span className="block truncate">{p.name}</span>}
                    description={<span className="block truncate">{describeProfile(p)}</span>}
                  />
                </button>
                {p.id === settings.activeProfileId ? (
                  <Check
                    strokeWidth={2.2}
                    className="w-[18px] h-[18px] shrink-0"
                    style={{ color: 'var(--ac)' }}
                    aria-label={t('当前使用', 'In use')}
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => onUpdateSettings({ ...settings, activeProfileId: p.id })}
                    className="ui-link shrink-0 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"
                  >
                    {t('使用', 'Use')}
                  </button>
                )}
                <ChevronRight
                  strokeWidth={1.6}
                  className="w-4 h-4 shrink-0"
                  style={{ color: 'var(--text-muted)' }}
                />
              </div>
            );
          })}
        </div>
      </section>

      {!hasMagpieProfile && (
        <section>
          <div className="ui-cap">{t('本机网关', 'Local gateway')}</div>
          <div className="ui-group">
            {magpieProbe?.ok ? (
              <div className="ui-row">
                <RowText
                  title="Magpie"
                  description={[
                    magpieProbe.origin.replace(/^https?:\/\//, ''),
                    magpieProbe.modelCount
                      ? t(`${magpieProbe.modelCount} 个模型`, `${magpieProbe.modelCount} models`)
                      : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                />
                <button
                  type="button"
                  disabled={connectingMagpie}
                  onClick={() => handleConnectMagpie()}
                  className="ui-link"
                >
                  {connectingMagpie ? t('连接中', 'Connecting') : t('连接', 'Connect')}
                </button>
              </div>
            ) : (
              <div>
                <DisclosureRow
                  title="Magpie"
                  description={t('用本机网关里的模型，不用填 Key', 'Use its models without a key')}
                  status={magpieProbe ? t('没有检测到', 'Not found') : undefined}
                  open={showCustomMagpiePort}
                  onToggle={() => setShowCustomMagpiePort((v) => !v)}
                />
                {showCustomMagpiePort && (
                  <div className="pb-3.5">
                    <div className="flex gap-2">
                      <input
                        type="text"
                        aria-label={t('端口或地址', 'Port or address')}
                        value={customMagpiePort}
                        onChange={(e) => setCustomMagpiePort(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleConnectMagpie(customMagpiePort || '3425');
                          }
                        }}
                        placeholder="3425"
                        className="ui-input min-w-0 flex-1"
                      />
                      <button
                        type="button"
                        disabled={connectingMagpie}
                        onClick={() => handleConnectMagpie(customMagpiePort || '3425')}
                        className="ui-btn ui-btn-pri fm-pressable !h-10"
                      >
                        {connectingMagpie ? t('连接中', 'Connecting') : t('连接', 'Connect')}
                      </button>
                    </div>
                    <p className="ui-sub mt-2">
                      {t(
                        '先启动 Magpie，再填端口或完整地址。',
                        'Start Magpie, then enter its port or full address.',
                      )}
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>
        </section>
      )}

      <AnimatePresence>{draftProfile && renderEditor(draftProfile)}</AnimatePresence>
    </>
  );
}
