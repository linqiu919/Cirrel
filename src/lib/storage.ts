import {
  DEFAULT_PROFILES,
  DEFAULT_SETTINGS,
  LEGACY_DEFAULT_MODELS,
  isLocalEndpoint,
} from './defaults';
import type { AppSettings, ProviderProfile, TabSession } from '../types';

const SETTINGS_KEY = 'zephyr:settings:v1';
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

export function makeSessionKey(tabId: number, url: string): string {
  try {
    const parsed = new URL(url);
    return `${tabId}:${parsed.origin}${parsed.pathname}${parsed.search}`;
  } catch {
    return `${tabId}:${url}`;
  }
}

export async function loadSettings(): Promise<AppSettings> {
  const raw = await chrome.storage.local.get(SETTINGS_KEY);
  const stored = raw[SETTINGS_KEY] as Partial<AppSettings> | undefined;
  if (!stored) {
    return structuredClone(DEFAULT_SETTINGS);
  }
  const profiles =
    Array.isArray(stored.profiles) && stored.profiles.length > 0
      ? sanitizeProfiles(stored.profiles)
      : structuredClone(DEFAULT_PROFILES);

  const activeProfileId = profiles.some((p) => p.id === stored.activeProfileId)
    ? stored.activeProfileId!
    : profiles[0].id;

  return {
    ...DEFAULT_SETTINGS,
    ...stored,
    profiles,
    activeProfileId,
    customPrompts: Array.isArray(stored.customPrompts) ? stored.customPrompts : [],
  };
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
    listener({
      ...DEFAULT_SETTINGS,
      ...stored,
      profiles,
      activeProfileId,
      customPrompts: Array.isArray(stored.customPrompts) ? stored.customPrompts : [],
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
