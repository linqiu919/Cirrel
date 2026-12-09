import {
  CONTEXT_CHAR_MAX,
  CONTEXT_CHAR_MIN,
  DEEPSEEK_DEFAULT_PROFILE_ID,
  DEFAULT_PROFILES,
  DEFAULT_SETTINGS,
  LEGACY_DEFAULT_MODELS,
  isLocalEndpoint,
  isProfileConfigured,
} from './defaults';
import type { AppSettings, ProviderProfile, TabSession } from '../types';

const SETTINGS_KEY = 'zephyr:settings:v1';
const SEEDED_PRESETS_KEY = 'zephyr:seeded-presets:v1';
const SESSIONS_KEY = 'zephyr:sessions:v1';
const MAX_CACHED_SESSIONS = 15;

function sanitizeProfiles(profiles: ProviderProfile[]): ProviderProfile[] {
  return profiles.map((p) => {
    const isUnconfiguredLegacy =
      !p.apiKey.trim() &&
      !isLocalEndpoint(p.baseUrl) &&
      LEGACY_DEFAULT_MODELS.has(p.model.trim());
    return isUnconfiguredLegacy ? { ...p, model: '' } : p;
  });
}

const TRANSIENT_QUERY_PARAMS = new Set([
  't',
  'time_continue',
  'spm_id_from',
  'vd_source',
  'from_spmid',
  'fbclid',
  'gclid',
]);

/**
 * Normalize a URL for same-page comparison and session keying:
 * - ignores #hash fragments and trailing slashes
 * - strips Discourse scroll-synced post/floor numbers (/t/<slug>/<id>/<postNum>)
 * - strips transient playback timestamp & tracking query parameters
 */
export function normalizeComparableUrl(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    u.hash = '';

    let pathname = u.pathname.replace(/\/+$/, '') || '/';
    pathname = pathname.replace(/^(\/t\/[^/]+\/\d+)\/\d+$/, '$1');
    pathname = pathname.replace(/^(\/t\/\d+)\/\d+$/, '$1');
    u.pathname = pathname;

    for (const key of Array.from(u.searchParams.keys())) {
      const lower = key.toLowerCase();
      if (lower.startsWith('utm_') || TRANSIENT_QUERY_PARAMS.has(lower)) {
        u.searchParams.delete(key);
      }
    }
    u.searchParams.sort();
    return `${u.origin}${u.pathname}${u.search}`;
  } catch {
    return rawUrl;
  }
}

export function makeSessionKey(tabId: number, url: string): string {
  return `${tabId}:${normalizeComparableUrl(url)}`;
}

export async function loadSettings(): Promise<AppSettings> {
  const raw = await chrome.storage.local.get([SETTINGS_KEY, SEEDED_PRESETS_KEY]);
  const stored = raw[SETTINGS_KEY] as Partial<AppSettings> | undefined;
  const seededList = Array.isArray(raw[SEEDED_PRESETS_KEY])
    ? (raw[SEEDED_PRESETS_KEY] as string[])
    : [];
  const seeded = new Set(seededList);

  if (!stored) {
    if (!seeded.has(DEEPSEEK_DEFAULT_PROFILE_ID)) {
      seeded.add(DEEPSEEK_DEFAULT_PROFILE_ID);
      await chrome.storage.local.set({ [SEEDED_PRESETS_KEY]: Array.from(seeded) });
    }
    return structuredClone(DEFAULT_SETTINGS);
  }

  let profiles =
    Array.isArray(stored.profiles) && stored.profiles.length > 0
      ? sanitizeProfiles(stored.profiles)
      : structuredClone(DEFAULT_PROFILES);

  let activeProfileId = profiles.some((p) => p.id === stored.activeProfileId)
    ? stored.activeProfileId!
    : profiles[0].id;

  let needsPersist = false;
  if (!seeded.has(DEEPSEEK_DEFAULT_PROFILE_ID)) {
    seeded.add(DEEPSEEK_DEFAULT_PROFILE_ID);
    const deepseekPreset = DEFAULT_PROFILES.find((p) => p.id === DEEPSEEK_DEFAULT_PROFILE_ID);
    if (deepseekPreset && !profiles.some((p) => p.id === DEEPSEEK_DEFAULT_PROFILE_ID)) {
      profiles = [structuredClone(deepseekPreset), ...profiles];
      const currentActive = profiles.find((p) => p.id === activeProfileId);
      if (!currentActive || !isProfileConfigured(currentActive)) {
        activeProfileId = DEEPSEEK_DEFAULT_PROFILE_ID;
      }
      needsPersist = true;
    }
    await chrome.storage.local.set({ [SEEDED_PRESETS_KEY]: Array.from(seeded) });
  }

  const rawMaxChars =
    typeof stored.contextMaxChars === 'number' && Number.isFinite(stored.contextMaxChars)
      ? stored.contextMaxChars
      : DEFAULT_SETTINGS.contextMaxChars;
  const contextMaxChars = Math.min(CONTEXT_CHAR_MAX, Math.max(CONTEXT_CHAR_MIN, rawMaxChars));

  const resolved: AppSettings = {
    ...DEFAULT_SETTINGS,
    ...stored,
    displayMode: stored.displayMode === 'floating' ? 'floating' : 'sidepanel',
    profiles,
    activeProfileId,
    contextMaxChars,
    customPrompts: Array.isArray(stored.customPrompts) ? stored.customPrompts : [],
    webSearch: {
      ...DEFAULT_SETTINGS.webSearch,
      ...(stored.webSearch && typeof stored.webSearch === 'object' ? stored.webSearch : {}),
    },
  };

  if (needsPersist || contextMaxChars !== stored.contextMaxChars) {
    await chrome.storage.local.set({ [SETTINGS_KEY]: resolved });
  }

  return resolved;
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  await chrome.storage.local.set({ [SETTINGS_KEY]: settings });
}

export function subscribeSettings(listener: (next: AppSettings) => void): () => void {
  const handler = (changes: Record<string, chrome.storage.StorageChange>, areaName: string) => {
    if (areaName !== 'local' || !changes[SETTINGS_KEY]?.newValue) return;
    const stored = changes[SETTINGS_KEY].newValue as Partial<AppSettings>;
    const profiles =
      Array.isArray(stored.profiles) && stored.profiles.length > 0
        ? sanitizeProfiles(stored.profiles)
        : structuredClone(DEFAULT_PROFILES);
    const activeProfileId = profiles.some((p) => p.id === stored.activeProfileId)
      ? stored.activeProfileId!
      : profiles[0].id;
    const rawMaxChars =
      typeof stored.contextMaxChars === 'number' && Number.isFinite(stored.contextMaxChars)
        ? stored.contextMaxChars
        : DEFAULT_SETTINGS.contextMaxChars;
    const contextMaxChars = Math.min(CONTEXT_CHAR_MAX, Math.max(CONTEXT_CHAR_MIN, rawMaxChars));
    listener({
      ...DEFAULT_SETTINGS,
      ...stored,
      displayMode: stored.displayMode === 'floating' ? 'floating' : 'sidepanel',
      profiles,
      activeProfileId,
      contextMaxChars,
      customPrompts: Array.isArray(stored.customPrompts) ? stored.customPrompts : [],
      webSearch: {
        ...DEFAULT_SETTINGS.webSearch,
        ...(stored.webSearch && typeof stored.webSearch === 'object' ? stored.webSearch : {}),
      },
    });
  };
  chrome.storage.onChanged.addListener(handler);
  return () => chrome.storage.onChanged.removeListener(handler);
}

export async function loadSessions(): Promise<Record<string, TabSession>> {
  const raw = await chrome.storage.local.get(SESSIONS_KEY);
  const stored = raw[SESSIONS_KEY] as Record<string, TabSession> | undefined;
  return stored && typeof stored === 'object' ? stored : {};
}

export async function saveSession(session: TabSession): Promise<void> {
  const sessions = await loadSessions();
  // Strip raw huge page content if needed? Keep truncated content up to 30k for quick tab restoration,
  // and prune LRU sessions beyond MAX_CACHED_SESSIONS.
  const compactPage = session.pageContext
    ? {
        ...session.pageContext,
        content: session.pageContext.content.slice(0, 40000),
        paragraphs: session.pageContext.paragraphs.slice(0, 120),
      }
    : null;

  sessions[session.key] = {
    ...session,
    pageContext: compactPage,
    updatedAt: Date.now(),
  };

  const keys = Object.keys(sessions);
  if (keys.length > MAX_CACHED_SESSIONS) {
    const sorted = keys.sort((a, b) => (sessions[b].updatedAt || 0) - (sessions[a].updatedAt || 0));
    for (const dropKey of sorted.slice(MAX_CACHED_SESSIONS)) {
      delete sessions[dropKey];
    }
  }

  await chrome.storage.local.set({ [SESSIONS_KEY]: sessions });
}

export async function deleteSession(key: string): Promise<void> {
  const sessions = await loadSessions();
  if (sessions[key]) {
    delete sessions[key];
    await chrome.storage.local.set({ [SESSIONS_KEY]: sessions });
  }
}
