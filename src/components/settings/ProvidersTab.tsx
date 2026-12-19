import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, m } from 'motion/react';
import {
  Check,
  ChevronDown,
  KeyRound,
  Plus,
  Plug,
  RefreshCw,
  Search,
  Trash2,
  Wifi,
  X,
} from 'lucide-react';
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
import { EASE_FUNCTIONAL, LIST_ITEM_VARIANTS } from '../../lib/motion';
import { ModelIcon } from '../ModelIcon';
import { Segmented, SecretInput, Switch } from './primitives';
import { callBackgroundOrLocal, confirmDiscardProfileDraft, type NotifyFn } from './shared';

interface ProvidersTabProps {
  open: boolean;
  settings: AppSettings;
  onUpdateSettings: (next: AppSettings) => void;
  onNotify: NotifyFn;
  onDirtyChange: (dirty: boolean) => void;
}

export function ProvidersTab({
  open,
  settings,
  onUpdateSettings,
  onNotify,
  onDirtyChange,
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

  useEffect(() => {
    onDirtyChange(isDraftDirty);
    return () => onDirtyChange(false);
  }, [isDraftDirty, onDirtyChange]);

  const confirmDiscardDraft = () => {
    if (!isDraftDirty) return true;
    return confirmDiscardProfileDraft(isZh);
  };

  const toggleExpandProfile = (profile: ProviderProfile) => {
    if (expandedProfileId === profile.id) {
      if (!confirmDiscardDraft()) return;
      setExpandedProfileId(null);
      setDraftProfile(null);
      resetInlineProfileAux();
      return;
    }
    if (draftProfile && !confirmDiscardDraft()) return;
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
    if (draftProfile && !confirmDiscardDraft()) return;
    // Kept as a local draft only: persisted (and listed) once the user saves it
    resetInlineProfileAux();
    setExpandedProfileId(newProfile.id);
    setDraftProfile({ ...newProfile });
  };

  // Show an unsaved new profile in the list while it is being edited
  const displayProfiles = useMemo(
    () =>
      draftProfile && !settings.profiles.some((p) => p.id === draftProfile.id)
        ? [...settings.profiles, draftProfile]
        : settings.profiles,
    [draftProfile, settings.profiles],
  );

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
        // Persist against the latest settings, keyed by the profile the request was made for
        const latest = settingsRef.current;
        if (latest.profiles.some((p) => p.id === requestProfileId)) {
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

  const expandedProfile =
    expandedProfileId && draftProfile?.id === expandedProfileId
      ? displayProfiles.find((p) => p.id === expandedProfileId) ?? draftProfile
      : null;

  if (expandedProfile && draftProfile) {
    const active = expandedProfile.id === settings.activeProfileId;
    const isSaved = settings.profiles.some((sp) => sp.id === expandedProfile.id);
    const hasModel = Boolean(draftProfile.model.trim());
    const hasKey = Boolean(draftProfile.apiKey.trim());
    const isLocal = isLocalEndpoint(draftProfile.baseUrl);
    const isMagpie = isMagpieProfile(draftProfile);

    return (
      <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
        {/* Fixed Profile Editor Header (flush directly beneath Settings tabs, zero scroll bleed) */}
        <div
          className="shrink-0 flex items-center justify-between gap-2 px-3.5 py-2.5 border-b"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <button
            type="button"
            disabled={!isSaved || active}
            onClick={() =>
              isSaved && !active && onUpdateSettings({ ...settings, activeProfileId: expandedProfile.id })
            }
            className={`min-w-0 flex-1 text-left ${isSaved && !active ? 'cursor-pointer' : 'cursor-default'}`}
          >
            <div className="flex items-center gap-2 flex-wrap">
              <ModelIcon
                model={draftProfile.model}
                protocol={draftProfile.protocol}
                profileName={draftProfile.name}
                providerKind={isMagpie ? 'magpie' : draftProfile.providerKind}
                preferProviderIcon={isMagpie}
                className="w-[18px] h-[18px] shrink-0"
              />
              <span
                className="text-[13px] font-semibold truncate"
                style={{ color: 'var(--text-primary)' }}
              >
                {draftProfile.name.trim() || expandedProfile.name}
              </span>
              <span
                className="text-[10.5px] px-1.5 py-[1px] rounded font-mono-tabular"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  color: 'var(--text-secondary)',
                }}
              >
                {PROTOCOL_META[draftProfile.protocol].shortLabel}
                {draftProfile.protocol === 'openai' && draftProfile.openaiApiMode === 'responses'
                  ? ' · Responses'
                  : ''}
              </span>
              {isMagpie && magpieProbe && (
                <span
                  className="inline-flex items-center gap-1 text-[10.5px] px-1.5 py-[1px] rounded font-mono-tabular"
                  style={{
                    backgroundColor: magpieProbe.ok
                      ? 'color-mix(in srgb, var(--success) 12%, transparent)'
                      : 'var(--bg-subtle)',
                    color: magpieProbe.ok ? 'var(--success)' : 'var(--text-muted)',
                  }}
                >
                  <span
                    className="w-1.5 h-1.5 rounded-full shrink-0"
                    style={{
                      backgroundColor: magpieProbe.ok ? 'var(--success)' : 'var(--text-muted)',
                    }}
                  />
                  {magpieProbe.ok
                    ? magpieProbe.version
                      ? `v${magpieProbe.version}`
                      : t('在线', 'Online')
                    : t('未运行', 'Offline')}
                </span>
              )}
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
                    style={{ backgroundColor: 'var(--active-dot)' }}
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
                {draftProfile.model} · {t('输出', 'Out')} {formatTokenPreset(draftProfile.maxTokens)}{' '}
                · {t('窗口', 'Ctx')}{' '}
                {formatWindowLabel(
                  draftProfile.contextWindow ||
                    inferModelContextWindow(
                      draftProfile.model,
                      draftProfile.protocol,
                      draftAvailableModels,
                    ),
                )}{' '}
                ·{' '}
                {hasKey
                  ? t('Key 已填', 'Key set')
                  : isLocal
                    ? t('本地免 Key', 'Local · No key')
                    : t('未填 Key', 'No key')}
              </div>
            )}
          </button>

          <div className="flex items-center gap-1 shrink-0">
            {isDraftDirty && (
              <span
                className="text-[10px] px-1.5 py-0.5 rounded font-medium"
                style={{
                  backgroundColor: 'color-mix(in srgb, var(--warning) 12%, transparent)',
                  color: 'var(--warning)',
                }}
              >
                {t('未保存', 'Unsaved')}
              </span>
            )}
            <button
              type="button"
              onClick={() => toggleExpandProfile(expandedProfile)}
              className="fm-pressable inline-flex items-center gap-1 px-2.5 py-1 rounded-[7px] text-[12px] font-medium border hover:bg-[var(--bg-subtle)] cursor-pointer"
              style={{
                borderColor: 'var(--accent-border)',
                color: 'var(--text-primary)',
                backgroundColor: 'var(--accent-soft)',
              }}
            >
              <span>{t('收起', 'Collapse')}</span>
              <ChevronDown strokeWidth={1.85} className="w-3.5 h-3.5 rotate-180" />
            </button>

            {isSaved && settings.profiles.length > 1 && (
              <button
                type="button"
                onClick={() => handleDeleteProfile(expandedProfile.id)}
                className="fm-pressable p-1.5 rounded-[7px] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)] cursor-pointer"
                style={{ color: 'var(--text-muted)' }}
                title={t('删除配置', 'Delete profile')}
              >
                <Trash2 strokeWidth={1.85} className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Scrollable Editor Form */}
        <div
          className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3"
          style={{ backgroundColor: 'var(--bg-canvas)' }}
        >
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
                                            <Segmented
                                              tone="surface"
                                              className={`grid gap-1.5 ${
                                                protocols.length === 2
                                                  ? 'grid-cols-2'
                                                  : 'grid-cols-3'
                                              }`}
                                              buttonClassName="fm-pressable py-1.5 rounded-[8px] border text-[12px] cursor-pointer"
                                              value={draftProfile.protocol}
                                              onChange={handleProtocolChange}
                                              options={protocols.map((proto) => ({
                                                value: proto,
                                                label: PROTOCOL_META[proto].shortLabel,
                                              }))}
                                            />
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
                                          <Segmented<OpenAIApiMode>
                                            tone="surface"
                                            className="grid grid-cols-2 gap-1.5"
                                            buttonClassName="fm-pressable py-1.5 rounded-[8px] border text-[12px] cursor-pointer"
                                            value={draftProfile.openaiApiMode || 'chat'}
                                            onChange={(openaiApiMode) => {
                                              setTestResult(null);
                                              setDraftProfile({ ...draftProfile, openaiApiMode });
                                            }}
                                            options={[
                                              { value: 'chat', label: 'Chat Completions' },
                                              { value: 'responses', label: 'Responses API' },
                                            ]}
                                          />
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
                                        <div
                                          className="text-[10.5px] font-mono-tabular break-all leading-snug"
                                          style={{ color: 'var(--text-muted)' }}
                                          title={t('实际请求地址', 'Actual request URL')}
                                        >
                                          → {describeChatEndpoint(draftProfile)}
                                        </div>
                                      </div>

                                      {/* API Key (omitted for local Magpie gateway) */}
                                      {!isMagpieProfile(draftProfile) && (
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
                                          <SecretInput
                                            value={draftProfile.apiKey}
                                            onChange={(apiKey) =>
                                              setDraftProfile({ ...draftProfile, apiKey })
                                            }
                                            placeholder={
                                              PROTOCOL_META[draftProfile.protocol].placeholderKey
                                            }
                                            revealed={showKey}
                                            onToggleReveal={() => setShowKey((v) => !v)}
                                          />
                                        </div>
                                      )}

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
                                            <m.div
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
                                                          applySelectedModelToDraft(item.id);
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
                                            </m.div>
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
                                        <div className="flex items-center justify-between gap-2">
                                          <div className="text-[11.5px] font-semibold">
                                            {t('默认生成参数', 'Default Parameters')}
                                          </div>
                                          {draftModelSpec && draftProfile.model.trim() && (() => {
                                            const recommendedCtxSetting =
                                              draftModelSpec.recommendedContextWindow <
                                              draftModelSpec.contextWindow
                                                ? draftModelSpec.recommendedContextWindow
                                                : undefined;
                                            const effectiveCtx =
                                              draftProfile.contextWindow ??
                                              draftModelSpec.contextWindow;
                                            const isUsingRecommended =
                                              effectiveCtx ===
                                                draftModelSpec.recommendedContextWindow &&
                                              draftProfile.maxTokens ===
                                                draftModelSpec.recommendedMaxOutput;
                                            return isUsingRecommended ? (
                                              <span
                                                className="text-[10.5px] px-1.5 py-[1px] rounded font-medium"
                                                style={{
                                                  backgroundColor: 'var(--bg-subtle)',
                                                  color: 'var(--text-muted)',
                                                }}
                                              >
                                                {t('已应用推荐', 'Recommended')}
                                              </span>
                                            ) : (
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  setDraftProfile({
                                                    ...draftProfile,
                                                    contextWindow: recommendedCtxSetting,
                                                    maxTokens: draftModelSpec.recommendedMaxOutput,
                                                  })
                                                }
                                                className="fm-pressable text-[10.5px] px-2 py-[1.5px] rounded-[6px] border font-medium hover:bg-[var(--bg-subtle)] cursor-pointer"
                                                style={{
                                                  borderColor: 'var(--border-strong)',
                                                  color: 'var(--text-primary)',
                                                  backgroundColor: 'var(--bg-canvas)',
                                                }}
                                              >
                                                {t('应用推荐', 'Apply Recommended')}
                                              </button>
                                            );
                                          })()}
                                        </div>

                                        {draftModelSpec && draftProfile.model.trim() && (
                                          <div
                                            className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 rounded-[7px] px-2 py-1 text-[10.5px] font-mono-tabular"
                                            style={{
                                              backgroundColor: 'var(--bg-subtle)',
                                              color: 'var(--text-secondary)',
                                            }}
                                            title={
                                              isZh
                                                ? `模型上限 ${formatWindowLabel(draftModelSpec.contextWindow)} / ${formatTokenPreset(draftModelSpec.maxOutputLimit)} · 稳妥推荐 ${formatWindowLabel(draftModelSpec.recommendedContextWindow)} / ${formatTokenPreset(draftModelSpec.recommendedMaxOutput)}`
                                                : `Limit ${formatWindowLabel(draftModelSpec.contextWindow)} / ${formatTokenPreset(draftModelSpec.maxOutputLimit)} · Safe ${formatWindowLabel(draftModelSpec.recommendedContextWindow)} / ${formatTokenPreset(draftModelSpec.recommendedMaxOutput)}`
                                            }
                                          >
                                            <span className="leading-snug">
                                              {isZh
                                                ? `上限 ${formatWindowLabel(draftModelSpec.contextWindow)} / ${formatTokenPreset(draftModelSpec.maxOutputLimit)} · 推荐 ${formatWindowLabel(draftModelSpec.recommendedContextWindow)} / ${formatTokenPreset(draftModelSpec.recommendedMaxOutput)}`
                                                : `Max ${formatWindowLabel(draftModelSpec.contextWindow)} / ${formatTokenPreset(draftModelSpec.maxOutputLimit)} · Safe ${formatWindowLabel(draftModelSpec.recommendedContextWindow)} / ${formatTokenPreset(draftModelSpec.recommendedMaxOutput)}`}
                                            </span>
                                            <span
                                              className="shrink-0 text-[10px]"
                                              style={{ color: 'var(--text-muted)' }}
                                            >
                                              {draftModelSpec.source === 'api'
                                                ? t('接口规格', 'API')
                                                : draftModelSpec.source === 'catalog'
                                                  ? t('内置规格', 'Built-in')
                                                  : t('协议估算', 'Est.')}
                                            </span>
                                          </div>
                                        )}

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
                                                    draftModelSpec?.contextWindow ??
                                                      inferModelContextWindow(
                                                        draftProfile.model,
                                                        draftProfile.protocol,
                                                        draftAvailableModels,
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
                                                draftModelSpec?.contextWindow ??
                                                  inferModelContextWindow(
                                                    draftProfile.model,
                                                    draftProfile.protocol,
                                                    draftAvailableModels,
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
                                          <Segmented
                                            className="grid grid-cols-4 gap-1"
                                            buttonClassName="fm-pressable py-1 rounded-[7px] font-mono-tabular text-[11.5px] border cursor-pointer"
                                            inactiveWeight={400}
                                            value={draftProfile.contextWindow}
                                            onChange={(val) =>
                                              setDraftProfile({
                                                ...draftProfile,
                                                contextWindow:
                                                  draftProfile.contextWindow === val ? undefined : val,
                                              })
                                            }
                                            options={CONTEXT_WINDOW_PRESETS.map((val) => ({
                                              value: val,
                                              label: formatTokenPreset(val),
                                            }))}
                                          />
                                        </div>

                                        <div className="space-y-1.5">
                                          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[11.5px]">
                                            <div className="flex items-center gap-1.5 min-w-0">
                                              <span
                                                className="truncate"
                                                style={{ color: 'var(--text-secondary)' }}
                                              >
                                                {t('单次输出上限', 'Max Output Tokens')}
                                              </span>
                                              {draftModelSpec &&
                                                (draftProfile.maxTokens ===
                                                draftModelSpec.recommendedMaxOutput ? (
                                                  <span
                                                    className="text-[10px] px-1.5 py-[0.5px] rounded font-mono-tabular shrink-0"
                                                    style={{
                                                      backgroundColor: 'var(--bg-subtle)',
                                                      color: 'var(--text-muted)',
                                                    }}
                                                  >
                                                    {t('推荐', 'Rec')}{' '}
                                                    {formatTokenPreset(
                                                      draftModelSpec.recommendedMaxOutput,
                                                    )}
                                                  </span>
                                                ) : (
                                                  <button
                                                    type="button"
                                                    onClick={() =>
                                                      setDraftProfile({
                                                        ...draftProfile,
                                                        maxTokens:
                                                          draftModelSpec.recommendedMaxOutput,
                                                      })
                                                    }
                                                    className="text-[10.5px] px-1.5 py-[0.5px] rounded hover:bg-[var(--bg-subtle)] cursor-pointer shrink-0"
                                                    style={{ color: 'var(--text-muted)' }}
                                                    title={t(
                                                      '恢复为该模型的稳妥推荐值',
                                                      'Reset to safe recommended output tokens',
                                                    )}
                                                  >
                                                    {t('推荐', 'Rec')}{' '}
                                                    {formatTokenPreset(
                                                      draftModelSpec.recommendedMaxOutput,
                                                    )}
                                                  </button>
                                                ))}
                                            </div>
                                            <input
                                              type="number"
                                              min={MAX_OUTPUT_TOKENS_MIN}
                                              max={MAX_OUTPUT_TOKENS_MAX}
                                              step={1024}
                                              value={draftProfile.maxTokens || ''}
                                              onChange={(e) => {
                                                const raw = e.target.value.trim();
                                                if (!raw) {
                                                  setDraftProfile({
                                                    ...draftProfile,
                                                    maxTokens: 0,
                                                  });
                                                  return;
                                                }
                                                const n = Number(raw);
                                                if (!Number.isNaN(n) && n >= 0) {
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
                                          <Segmented
                                            className="grid grid-cols-4 gap-1"
                                            buttonClassName="fm-pressable py-1 rounded-[7px] font-mono-tabular text-[11.5px] border cursor-pointer"
                                            inactiveWeight={400}
                                            value={draftProfile.maxTokens}
                                            onChange={(maxTokens) =>
                                              setDraftProfile({ ...draftProfile, maxTokens })
                                            }
                                            options={(draftModelSpec?.outputPresets ?? []).map(
                                              (val) => ({ value: val, label: formatTokenPreset(val) }),
                                            )}
                                          />
                                          {draftModelSpec &&
                                            draftModelSpec.outputSource !== 'inferred' &&
                                            draftProfile.maxTokens >
                                              draftModelSpec.maxOutputLimit && (
                                              <div
                                                className="flex items-center justify-between gap-2 rounded-[7px] px-2 py-1 text-[10.5px] border"
                                                style={{
                                                  backgroundColor:
                                                    'color-mix(in srgb, var(--warning) 8%, transparent)',
                                                  borderColor:
                                                    'color-mix(in srgb, var(--warning) 28%, transparent)',
                                                  color: 'var(--warning)',
                                                }}
                                              >
                                                <span>
                                                  {isZh
                                                    ? `超出该模型输出上限（${formatTokenPreset(draftModelSpec.maxOutputLimit)}），请求可能报错`
                                                    : `Exceeds model limit (${formatTokenPreset(draftModelSpec.maxOutputLimit)}); API may reject`}
                                                </span>
                                                <button
                                                  type="button"
                                                  onClick={() =>
                                                    setDraftProfile({
                                                      ...draftProfile,
                                                      maxTokens:
                                                        draftModelSpec.recommendedMaxOutput,
                                                    })
                                                  }
                                                  className="shrink-0 font-medium underline cursor-pointer"
                                                >
                                                  {isZh
                                                    ? `改为 ${formatTokenPreset(draftModelSpec.recommendedMaxOutput)}`
                                                    : `Use ${formatTokenPreset(draftModelSpec.recommendedMaxOutput)}`}
                                                </button>
                                              </div>
                                            )}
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
                                            <Switch
                                              size="sm"
                                              checked={draftProfile.thinkingEnabled}
                                              onChange={(thinkingEnabled) =>
                                                setDraftProfile({ ...draftProfile, thinkingEnabled })
                                              }
                                            />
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

        </div>

        {/* Fixed Action Footer */}
        <div
          className="shrink-0 px-3 py-2.5 border-t space-y-2"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          {testResult && (
            <div
              className="rounded-[8px] px-2.5 py-1.5 text-[11.5px] break-words border max-h-20 overflow-y-auto"
              style={{
                backgroundColor: testResult.ok ? 'var(--success-soft)' : 'var(--danger-soft)',
                borderColor: 'var(--border-subtle)',
                color: testResult.ok ? 'var(--success)' : 'var(--danger)',
              }}
            >
              {testResult.message}
            </div>
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleTestConnection}
              disabled={testing}
              className="fm-pressable flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 rounded-[8px] border text-[12px] font-medium hover:bg-[var(--bg-subtle)] cursor-pointer disabled:opacity-60"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            >
              <Wifi strokeWidth={1.85} className={`w-4 h-4 ${testing ? 'animate-pulse' : ''}`} />
              {testing ? t('测试中...', 'Testing...') : t('测试连通性', 'Test Connection')}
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
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
          {isZh
            ? `已保存配置 (${settings.profiles.length})`
            : `Saved Profiles (${settings.profiles.length})`}
        </span>
        <div className="flex items-center gap-1.5">
          {!hasMagpieProfile && !magpieProbe?.ok && (
            <button
              type="button"
              onClick={() => setShowCustomMagpiePort((v) => !v)}
              className="fm-pressable inline-flex items-center gap-1 px-2 py-1.5 rounded-[8px] border text-[11.5px] font-medium hover:bg-[var(--bg-subtle)] cursor-pointer"
              style={{
                borderColor: 'var(--border-strong)',
                color: 'var(--text-secondary)',
              }}
            >
              <Plug strokeWidth={1.85} className="w-3.5 h-3.5" />
              <span>{t('连接 Magpie', 'Magpie')}</span>
            </button>
          )}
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
      </div>

      {!hasMagpieProfile && showCustomMagpiePort && !magpieProbe?.ok && (
        <div
          className="rounded-[11px] border p-2.5 space-y-2"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-strong)',
          }}
        >
          <div className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
            {t(
              '若已修改 Magpie 端口，请输入端口号（如 8765）或地址一键探测连接：',
              'Using a custom Magpie port? Enter port (e.g. 8765) or URL to connect:',
            )}
          </div>
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={customMagpiePort}
              onChange={(e) => setCustomMagpiePort(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleConnectMagpie(customMagpiePort || String(3425));
                }
              }}
              placeholder="3425 / http://127.0.0.1:8765"
              className="min-w-0 flex-1 rounded-[8px] border px-2.5 py-1.5 text-[12px] font-mono-tabular outline-none focus:border-[var(--accent-border)]"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-subtle)',
              }}
            />
            <button
              type="button"
              disabled={connectingMagpie}
              onClick={() => handleConnectMagpie(customMagpiePort || String(3425))}
              className="fm-pressable inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[8px] text-[12px] font-medium shrink-0 cursor-pointer hover:opacity-90 disabled:opacity-55"
              style={{
                backgroundColor: 'var(--btn-primary-bg)',
                color: 'var(--btn-primary-fg)',
              }}
            >
              <Plug strokeWidth={1.9} className="w-3.5 h-3.5" />
              <span>{connectingMagpie ? t('探测中...', 'Probing...') : t('连接', 'Connect')}</span>
            </button>
          </div>
        </div>
      )}

      {!hasMagpieProfile && magpieProbe?.ok && (
        <div
          className="rounded-[11px] border p-2.5 flex items-center justify-between gap-2.5"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--accent-border)',
          }}
        >
          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: 'var(--success)' }}
              />
              <span
                className="text-[12.5px] font-semibold"
                style={{ color: 'var(--text-primary)' }}
              >
                {t('检测到本地 Magpie 网关', 'Local Magpie Gateway Detected')}
              </span>
              {magpieProbe.version && (
                <span
                  className="text-[10.5px] px-1.5 py-[0.5px] rounded font-mono-tabular"
                  style={{
                    backgroundColor: 'var(--bg-subtle)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  v{magpieProbe.version}
                </span>
              )}
              <span
                className="text-[10.5px] font-mono-tabular"
                style={{ color: 'var(--text-muted)' }}
              >
                {magpieProbe.origin.replace(/^https?:\/\//, '')}
                {typeof magpieProbe.modelCount === 'number' && magpieProbe.modelCount > 0
                  ? isZh
                    ? ` · ${magpieProbe.modelCount} 个模型`
                    : ` · ${magpieProbe.modelCount} models`
                  : ''}
              </span>
            </div>
            <div className="text-[11px] leading-snug" style={{ color: 'var(--text-muted)' }}>
              {t(
                '免填 API Key 直接复用 Magpie 中的模型与订阅，不影响现有配置',
                'Reuse your Magpie models & subscriptions without keys; keeps existing profiles untouched',
              )}
            </div>
          </div>
          <button
            type="button"
            disabled={connectingMagpie}
            onClick={() => handleConnectMagpie()}
            className="fm-pressable inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[8px] text-[12px] font-medium shrink-0 cursor-pointer hover:opacity-90 disabled:opacity-55"
            style={{
              backgroundColor: 'var(--btn-primary-bg)',
              color: 'var(--btn-primary-fg)',
            }}
          >
            <Plug strokeWidth={1.9} className="w-3.5 h-3.5" />
            <span>{connectingMagpie ? t('连接中...', 'Connecting...') : t('一键连接', 'Connect')}</span>
          </button>
        </div>
      )}

      <div className="space-y-2.5">
        <AnimatePresence initial={false}>
          {displayProfiles.map((p) => {
            const active = p.id === settings.activeProfileId;
            const hasModel = Boolean(p.model.trim());
            const hasKey = Boolean(p.apiKey.trim());
            const isLocal = isLocalEndpoint(p.baseUrl);
            const isMagpie = isMagpieProfile(p);

            return (
              <m.div
                key={p.id}
                variants={LIST_ITEM_VARIANTS}
                initial="initial"
                animate="animate"
                exit="exit"
                className="rounded-[11px] border overflow-hidden transition-[border-color,box-shadow] duration-200"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: active ? 'var(--card-active-border)' : 'var(--border-subtle)',
                  boxShadow: active ? 'var(--card-active-shadow)' : 'none',
                }}
              >
                <div className="flex items-center justify-between gap-2 p-2.5">
                  <button
                    type="button"
                    onClick={() =>
                      settings.profiles.some((sp) => sp.id === p.id) &&
                      onUpdateSettings({ ...settings, activeProfileId: p.id })
                    }
                    className="min-w-0 flex-1 text-left cursor-pointer"
                  >
                    <div className="flex items-center gap-2 flex-wrap">
                      <ModelIcon
                        model={p.model}
                        protocol={p.protocol}
                        profileName={p.name}
                        providerKind={isMagpie ? 'magpie' : p.providerKind}
                        preferProviderIcon={isMagpie}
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
                      {isMagpie && magpieProbe && (
                        <span
                          className="inline-flex items-center gap-1 text-[10.5px] px-1.5 py-[1px] rounded font-mono-tabular"
                          style={{
                            backgroundColor: magpieProbe.ok
                              ? 'color-mix(in srgb, var(--success) 12%, transparent)'
                              : 'var(--bg-subtle)',
                            color: magpieProbe.ok ? 'var(--success)' : 'var(--text-muted)',
                          }}
                        >
                          <span
                            className="w-1.5 h-1.5 rounded-full shrink-0"
                            style={{
                              backgroundColor: magpieProbe.ok
                                ? 'var(--success)'
                                : 'var(--text-muted)',
                            }}
                          />
                          {magpieProbe.ok
                            ? magpieProbe.version
                              ? `v${magpieProbe.version}`
                              : t('在线', 'Online')
                            : t('未运行', 'Offline')}
                        </span>
                      )}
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
                            style={{ backgroundColor: 'var(--active-dot)' }}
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
                            inferModelContextWindow(p.model, p.protocol, p.availableModels),
                        )}{' '}
                        ·{' '}
                        {hasKey
                          ? t('Key 已填', 'Key set')
                          : isLocal
                            ? t('本地免 Key', 'Local · No key')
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
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-primary)',
                        backgroundColor: 'transparent',
                      }}
                    >
                      <span>{t('配置', 'Edit')}</span>
                      <ChevronDown strokeWidth={1.85} className="w-3.5 h-3.5" />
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
              </m.div>
            );
          })}
        </AnimatePresence>
      </div>
    </div>
  );
}
