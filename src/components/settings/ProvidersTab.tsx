import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, m } from 'motion/react';
import {
  Check,
  ChevronDown,
  KeyRound,
  Plus,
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
  isProfileConfigured,
} from '../../lib/defaults';
import { formatWindowLabel, inferModelContextWindow } from '../../lib/contextUsage';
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
  }, [open]);

  const filteredFetchedModels = useMemo(() => {
    const q = modelSearch.trim().toLowerCase();
    if (!q) return fetchedModels;
    return fetchedModels.filter(
      (item) =>
        item.id.toLowerCase().includes(q) ||
        (item.label && item.label.toLowerCase().includes(q)),
    );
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

  return (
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
                        {displayProfiles.map((p) => {
                          const active = p.id === settings.activeProfileId;
                          const isExpanded = expandedProfileId === p.id && draftProfile?.id === p.id;
                          const hasModel = Boolean(p.model.trim());
                          const hasKey = Boolean(p.apiKey.trim());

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
                                          inferModelContextWindow(
                                            p.model,
                                            p.protocol,
                                            p.availableModels,
                                          ),
                                      )}{' '}
                                      ·{' '}
                                      {hasKey
                                        ? t('Key 已填', 'Key set')
                                        : t('未填 Key', 'No key')}
                                    </div>
                                  )}
                                </button>

                                <div className="flex items-center gap-1 shrink-0">
                                  {isExpanded && isDraftDirty && (
                                    <span
                                      className="text-[10px] px-1.5 py-0.5 rounded font-medium"
                                      style={{
                                        backgroundColor:
                                          'color-mix(in srgb, var(--warning) 12%, transparent)',
                                        color: 'var(--warning)',
                                      }}
                                    >
                                      {t('未保存', 'Unsaved')}
                                    </span>
                                  )}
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
                                      {isExpanded ? t('收起', 'Collapse') : t('配置', 'Edit')}
                                    </span>
                                    <m.span
                                      animate={{ rotate: isExpanded ? 180 : 0 }}
                                      transition={{ duration: 0.16, ease: EASE_FUNCTIONAL }}
                                    >
                                      <ChevronDown strokeWidth={1.85} className="w-3.5 h-3.5" />
                                    </m.span>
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
                                  <m.div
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
                                  </m.div>
                                )}
                              </AnimatePresence>
                            </m.div>
                          );
                        })}
                      </AnimatePresence>
                    </div>
                  </>
  );
}
