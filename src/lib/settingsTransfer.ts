import type {
  AccentTheme,
  AppSettings,
  DisplayMode,
  FetchedModelItem,
  FontSizePreset,
  LLMProtocol,
  OpenAIApiMode,
  PromptTemplate,
  ProviderProfile,
  TelegraphSettings,
  ThemeMode,
  UILanguageMode,
  WebSearchProvider,
  WebSearchSettings,
} from '../types';
import {
  ACCENT_THEME_OPTIONS,
  BUILTIN_PROMPTS,
  CONTEXT_CHAR_MAX,
  CONTEXT_CHAR_MIN,
  CONTEXT_WINDOW_MAX,
  CONTEXT_WINDOW_MIN,
  DEFAULT_MAX_OUTPUT_TOKENS,
  DEFAULT_PROFILES,
  DEFAULT_SETTINGS,
  FONT_SIZE_OPTIONS,
  MAX_OUTPUT_TOKENS_MAX,
  MAX_OUTPUT_TOKENS_MIN,
} from './defaults';
import { rt } from './locale';

export const SETTINGS_BACKUP_FORMAT = 'cirrel-settings-v1' as const;

export interface CirrelSettingsBackupV1 {
  format: typeof SETTINGS_BACKUP_FORMAT;
  exportedAt: string;
  includesSecrets: boolean;
  settings: AppSettings;
}

export interface SettingsImportSummary {
  profileCount: number;
  secretCount: number;
  customPromptCount: number;
  includesSecrets: boolean;
}

export type ParseSettingsBackupResult =
  | {
      ok: true;
      settings: AppSettings;
      summary: SettingsImportSummary;
    }
  | {
      ok: false;
      error: string;
    };

const VALID_PROTOCOLS = new Set<LLMProtocol>(['openai', 'anthropic', 'gemini']);
const VALID_OPENAI_MODES = new Set<OpenAIApiMode>(['chat', 'responses']);
const VALID_UI_LANGUAGES = new Set<UILanguageMode>(['system', 'zh-CN', 'en']);
const VALID_FONT_SIZES = new Set<FontSizePreset>(FONT_SIZE_OPTIONS.map((o) => o.id));
const VALID_THEME_MODES = new Set<ThemeMode>(['system', 'light', 'dark']);
const VALID_ACCENT_THEMES = new Set<AccentTheme>(ACCENT_THEME_OPTIONS.map((o) => o.id));
const VALID_DISPLAY_MODES = new Set<DisplayMode>(['sidepanel', 'floating']);
const VALID_SEARCH_PROVIDERS = new Set<WebSearchProvider>(['auto', 'native', 'exa', 'tavily']);
const THINKING_BUDGET_MIN = 1024;
const THINKING_BUDGET_MAX = 131072;
const THINKING_BUDGET_DEFAULT = 8192;
const BUILTIN_PROMPT_IDS = new Set<string>(BUILTIN_PROMPTS.map((p) => p.id));

function isPlainRecord(val: unknown): val is Record<string, unknown> {
  return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
}

function clampNum(val: unknown, min: number, max: number, fallback: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.min(max, Math.max(min, val));
}

function sanitizeAvailableModels(raw: unknown): FetchedModelItem[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: FetchedModelItem[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!isPlainRecord(item) || typeof item.id !== 'string') continue;
    const id = item.id.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const cleaned: FetchedModelItem = { id };
    if (typeof item.label === 'string' && item.label.trim()) cleaned.label = item.label.trim();
    if (typeof item.contextWindow === 'number' && Number.isFinite(item.contextWindow) && item.contextWindow > 0) {
      cleaned.contextWindow = Math.round(item.contextWindow);
    }
    if (typeof item.maxOutputTokens === 'number' && Number.isFinite(item.maxOutputTokens) && item.maxOutputTokens > 0) {
      cleaned.maxOutputTokens = Math.round(item.maxOutputTokens);
    }
    out.push(cleaned);
    if (out.length >= 300) break;
  }
  return out;
}

const isSameBaseUrl = (a: string, b: string) =>
  a.trim().replace(/\/+$/, '') === b.trim().replace(/\/+$/, '');

function sanitizeProfile(
  raw: unknown,
  fallbackIndex: number,
  includesSecrets: boolean,
  existingProfiles: ProviderProfile[],
): ProviderProfile | null {
  if (!isPlainRecord(raw)) return null;
  const protocol = raw.protocol as LLMProtocol;
  if (!VALID_PROTOCOLS.has(protocol)) return null;

  const id =
    typeof raw.id === 'string' && raw.id.trim()
      ? raw.id.trim().slice(0, 128)
      : `imported-${protocol}-${fallbackIndex + 1}`;
  const name =
    typeof raw.name === 'string' && raw.name.trim()
      ? raw.name.trim().slice(0, 100)
      : `Profile ${fallbackIndex + 1}`;
  const baseUrl = typeof raw.baseUrl === 'string' ? raw.baseUrl.trim().slice(0, 512) : '';
  const model = typeof raw.model === 'string' ? raw.model.trim().slice(0, 200) : '';

  let apiKey: string = includesSecrets && typeof raw.apiKey === 'string' ? raw.apiKey.trim() : '';
  // When importing a keyless backup, keep any existing local API key for the matching profile
  if (!includesSecrets && !apiKey) {
    // Only for the same address: an imported file must not send the key to another server
    const candidates = existingProfiles.filter(
      (p) => p.protocol === protocol && isSameBaseUrl(p.baseUrl, baseUrl) && Boolean(p.apiKey),
    );
    apiKey = (candidates.find((p) => p.id === id) || candidates[0])?.apiKey ?? '';
  }

  const profile: ProviderProfile = {
    id,
    name,
    protocol,
    baseUrl,
    apiKey,
    model,
    temperature: clampNum(raw.temperature, 0, 2, 0.3),
    maxTokens: Math.round(
      clampNum(raw.maxTokens, MAX_OUTPUT_TOKENS_MIN, MAX_OUTPUT_TOKENS_MAX, DEFAULT_MAX_OUTPUT_TOKENS),
    ),
    thinkingEnabled: Boolean(raw.thinkingEnabled),
  };

  if (raw.providerKind === 'magpie') {
    profile.providerKind = 'magpie';
  }
  if (typeof raw.openaiApiMode === 'string' && VALID_OPENAI_MODES.has(raw.openaiApiMode as OpenAIApiMode)) {
    profile.openaiApiMode = raw.openaiApiMode as OpenAIApiMode;
  }
  if (
    typeof raw.contextWindow === 'number' &&
    Number.isFinite(raw.contextWindow) &&
    raw.contextWindow >= CONTEXT_WINDOW_MIN
  ) {
    profile.contextWindow = Math.round(Math.min(CONTEXT_WINDOW_MAX, raw.contextWindow));
  }
  if (typeof raw.thinkingBudget === 'number' && Number.isFinite(raw.thinkingBudget)) {
    profile.thinkingBudget = Math.round(
      clampNum(raw.thinkingBudget, THINKING_BUDGET_MIN, THINKING_BUDGET_MAX, THINKING_BUDGET_DEFAULT),
    );
  }
  const models = sanitizeAvailableModels(raw.availableModels);
  if (models && models.length > 0) {
    profile.availableModels = models;
  }

  return profile;
}

function sanitizeCustomPrompts(raw: unknown): PromptTemplate[] {
  if (!Array.isArray(raw)) return [];
  const out: PromptTemplate[] = [];
  const seen = new Set<string>(BUILTIN_PROMPT_IDS);

  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!isPlainRecord(item)) continue;
    const name = typeof item.name === 'string' ? item.name.trim() : '';
    const content = typeof item.content === 'string' ? item.content.trim() : '';
    if (!name || !content) continue;

    let id =
      typeof item.id === 'string' && item.id.trim()
        ? item.id.trim().slice(0, 128)
        : `custom-imported-${Date.now()}-${i}`;
    if (seen.has(id)) {
      id = `${id}-${i + 1}`;
    }
    seen.add(id);

    const prompt: PromptTemplate = {
      id,
      name: name.slice(0, 80),
      description: typeof item.description === 'string' ? item.description.trim().slice(0, 200) : '',
      content,
      isBuiltin: false,
      pinned: Boolean(item.pinned),
      order: typeof item.order === 'number' && Number.isFinite(item.order) ? item.order : 100 + i,
    };
    if (typeof item.slashCommand === 'string' && item.slashCommand.trim()) {
      prompt.slashCommand = item.slashCommand.trim().slice(0, 40);
    }
    if (typeof item.overrideSystem === 'string' && item.overrideSystem.trim()) {
      prompt.overrideSystem = item.overrideSystem.trim();
    }
    out.push(prompt);
    if (out.length >= 200) break;
  }
  return out;
}

function sanitizeWebSearch(
  raw: unknown,
  includesSecrets: boolean,
  existing: WebSearchSettings,
): WebSearchSettings {
  const rec = isPlainRecord(raw) ? raw : {};
  const provider =
    typeof rec.provider === 'string' && VALID_SEARCH_PROVIDERS.has(rec.provider as WebSearchProvider)
      ? (rec.provider as WebSearchProvider)
      : DEFAULT_SETTINGS.webSearch.provider;

  const exaApiKey =
    includesSecrets && typeof rec.exaApiKey === 'string'
      ? rec.exaApiKey.trim()
      : !includesSecrets
        ? existing.exaApiKey
        : '';
  const tavilyApiKey =
    includesSecrets && typeof rec.tavilyApiKey === 'string'
      ? rec.tavilyApiKey.trim()
      : !includesSecrets
        ? existing.tavilyApiKey
        : '';

  return {
    enabled: typeof rec.enabled === 'boolean' ? rec.enabled : DEFAULT_SETTINGS.webSearch.enabled,
    provider,
    exaApiKey,
    tavilyApiKey,
    maxResults: Math.round(clampNum(rec.maxResults, 1, 10, DEFAULT_SETTINGS.webSearch.maxResults)),
  };
}

function sanitizeTelegraph(
  raw: unknown,
  includesSecrets: boolean,
  existing: TelegraphSettings,
): TelegraphSettings {
  const rec = isPlainRecord(raw) ? raw : {};
  const accessToken =
    includesSecrets && typeof rec.accessToken === 'string'
      ? rec.accessToken.trim()
      : !includesSecrets
        ? existing.accessToken
        : '';
  const autoCreatedToken =
    includesSecrets
      ? Boolean(rec.autoCreatedToken)
      : !includesSecrets && existing.accessToken
        ? Boolean(existing.autoCreatedToken)
        : false;

  return {
    authorName:
      typeof rec.authorName === 'string' && rec.authorName.trim()
        ? rec.authorName.trim().slice(0, 128)
        : DEFAULT_SETTINGS.telegraph.authorName,
    authorUrl: typeof rec.authorUrl === 'string' ? rec.authorUrl.trim().slice(0, 512) : '',
    accessToken,
    autoCreatedToken,
  };
}

/**
 * Serialize full AppSettings into a portable JSON backup string.
 * By default `includeSecrets` is false (all API keys & tokens stripped); users can opt in explicitly
 * when migrating between Chrome / Edge / Firefox on the same machine.
 */
export function serializeSettingsBackup(
  settings: AppSettings,
  includeSecrets: boolean,
): string {
  const cloned: AppSettings = structuredClone(settings);
  if (!includeSecrets) {
    cloned.profiles = cloned.profiles.map((p) => ({ ...p, apiKey: '' }));
    cloned.webSearch = {
      ...cloned.webSearch,
      exaApiKey: '',
      tavilyApiKey: '',
    };
    cloned.telegraph = {
      ...cloned.telegraph,
      accessToken: '',
      autoCreatedToken: false,
    };
  }

  const payload: CirrelSettingsBackupV1 = {
    format: SETTINGS_BACKUP_FORMAT,
    exportedAt: new Date().toISOString(),
    includesSecrets: Boolean(includeSecrets),
    settings: cloned,
  };
  return JSON.stringify(payload, null, 2);
}

function stripMarkdownFence(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/^```(?:json)?\s*\n?([\s\S]*?)\n?```$/i);
  return match ? match[1].trim() : trimmed;
}

export function countSecretsInSettings(settings: AppSettings): number {
  let count = 0;
  for (const p of settings.profiles) {
    if (p.apiKey.trim()) count += 1;
  }
  if (settings.webSearch.exaApiKey.trim()) count += 1;
  if (settings.webSearch.tavilyApiKey.trim()) count += 1;
  if (settings.telegraph.accessToken.trim()) count += 1;
  return count;
}

/**
 * Parse and strictly validate a Cirrel settings backup JSON string.
 */
export function parseSettingsBackupJson(
  rawText: string,
  currentSettings: AppSettings,
): ParseSettingsBackupResult {
  const cleaned = stripMarkdownFence(rawText);
  if (!cleaned) {
    return { ok: false, error: rt('配置内容为空', 'Configuration text is empty') };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    return {
      ok: false,
      error: rt('JSON 格式无效，请确认复制了完整的 Cirrel 配置', 'Invalid JSON format. Make sure you copied the full Cirrel config.'),
    };
  }

  if (!isPlainRecord(parsed)) {
    return {
      ok: false,
      error: rt('配置格式无法识别', 'Unrecognized configuration format'),
    };
  }

  if (parsed.format !== SETTINGS_BACKUP_FORMAT || !isPlainRecord(parsed.settings)) {
    return {
      ok: false,
      error: rt(
        '不是有效的 Cirrel 完整配置（若仅导入提示词请前往「提示词」标签页）',
        'Not a valid Cirrel full settings backup (for prompts only, use the Prompts tab).',
      ),
    };
  }

  const includesSecrets = Boolean(parsed.includesSecrets);
  const src = parsed.settings;

  const rawProfiles = Array.isArray(src.profiles) ? src.profiles : [];
  const sanitizedProfiles: ProviderProfile[] = [];
  const seenProfileIds = new Set<string>();
  for (let i = 0; i < rawProfiles.length; i++) {
    const p = sanitizeProfile(rawProfiles[i], i, includesSecrets, currentSettings.profiles);
    if (!p) continue;
    if (seenProfileIds.has(p.id)) {
      p.id = `${p.id}-${i + 1}`;
    }
    seenProfileIds.add(p.id);
    sanitizedProfiles.push(p);
    if (sanitizedProfiles.length >= 60) break;
  }

  const profiles =
    sanitizedProfiles.length > 0 ? sanitizedProfiles : structuredClone(DEFAULT_PROFILES);
  const activeProfileId =
    typeof src.activeProfileId === 'string' && profiles.some((p) => p.id === src.activeProfileId)
      ? src.activeProfileId
      : profiles[0].id;

  const customPrompts = sanitizeCustomPrompts(src.customPrompts);
  const validPromptIds = new Set<string>([
    ...BUILTIN_PROMPT_IDS,
    ...customPrompts.map((p) => p.id),
  ]);
  const defaultSummaryPromptId =
    typeof src.defaultSummaryPromptId === 'string' && validPromptIds.has(src.defaultSummaryPromptId)
      ? src.defaultSummaryPromptId
      : DEFAULT_SETTINGS.defaultSummaryPromptId;

  const uiLanguage =
    typeof src.uiLanguage === 'string' && VALID_UI_LANGUAGES.has(src.uiLanguage as UILanguageMode)
      ? (src.uiLanguage as UILanguageMode)
      : DEFAULT_SETTINGS.uiLanguage;
  const fontSize =
    typeof src.fontSize === 'string' && VALID_FONT_SIZES.has(src.fontSize as FontSizePreset)
      ? (src.fontSize as FontSizePreset)
      : DEFAULT_SETTINGS.fontSize;
  const themeMode =
    typeof src.themeMode === 'string' && VALID_THEME_MODES.has(src.themeMode as ThemeMode)
      ? (src.themeMode as ThemeMode)
      : DEFAULT_SETTINGS.themeMode;
  const accentTheme =
    typeof src.accentTheme === 'string' && VALID_ACCENT_THEMES.has(src.accentTheme as AccentTheme)
      ? (src.accentTheme as AccentTheme)
      : DEFAULT_SETTINGS.accentTheme;
  const displayMode =
    typeof src.displayMode === 'string' && VALID_DISPLAY_MODES.has(src.displayMode as DisplayMode)
      ? (src.displayMode as DisplayMode)
      : currentSettings.displayMode;

  const webSearch = sanitizeWebSearch(src.webSearch, includesSecrets, currentSettings.webSearch);
  const telegraph = sanitizeTelegraph(src.telegraph, includesSecrets, currentSettings.telegraph);

  const nextSettings: AppSettings = {
    profiles,
    activeProfileId,
    customPrompts,
    defaultSummaryPromptId,
    globalSystemPrompt:
      typeof src.globalSystemPrompt === 'string'
        ? src.globalSystemPrompt
        : DEFAULT_SETTINGS.globalSystemPrompt,
    uiLanguage,
    summaryLanguage:
      typeof src.summaryLanguage === 'string' && src.summaryLanguage.trim()
        ? src.summaryLanguage.trim().slice(0, 64)
        : DEFAULT_SETTINGS.summaryLanguage,
    fontSize,
    themeMode,
    accentTheme,
    displayMode,
    autoSummarizeOnOpen:
      typeof src.autoSummarizeOnOpen === 'boolean'
        ? src.autoSummarizeOnOpen
        : DEFAULT_SETTINGS.autoSummarizeOnOpen,
    selectionAskEnabled:
      typeof src.selectionAskEnabled === 'boolean'
        ? src.selectionAskEnabled
        : DEFAULT_SETTINGS.selectionAskEnabled,
    intelligentUIEnabled:
      typeof src.intelligentUIEnabled === 'boolean'
        ? src.intelligentUIEnabled
        : DEFAULT_SETTINGS.intelligentUIEnabled,
    videoKeyframesEnabled:
      typeof src.videoKeyframesEnabled === 'boolean'
        ? src.videoKeyframesEnabled
        : DEFAULT_SETTINGS.videoKeyframesEnabled,
    showThinkingTrace:
      typeof src.showThinkingTrace === 'boolean'
        ? src.showThinkingTrace
        : DEFAULT_SETTINGS.showThinkingTrace,
    contextMaxChars: Math.round(
      clampNum(src.contextMaxChars, CONTEXT_CHAR_MIN, CONTEXT_CHAR_MAX, DEFAULT_SETTINGS.contextMaxChars),
    ),
    webSearch,
    telegraph,
  };

  let importedSecrets = 0;
  if (includesSecrets) {
    importedSecrets = countSecretsInSettings(nextSettings);
  }

  return {
    ok: true,
    settings: nextSettings,
    summary: {
      profileCount: nextSettings.profiles.length,
      secretCount: importedSecrets,
      customPromptCount: nextSettings.customPrompts.length,
      includesSecrets,
    },
  };
}
