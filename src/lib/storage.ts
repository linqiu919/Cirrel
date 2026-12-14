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
import {
  SEEDED_PRESETS_KEY,
  SESSIONS_KEY,
  SESSION_INDEX_KEY,
  SESSION_KEY_PREFIX,
  SETTINGS_KEY,
  UI_PREFS_KEY,
  type UIPrefsMirror,
} from './storageKeys';
const MAX_CACHED_SESSIONS = 15;
const MAX_SESSIONS_STORAGE_BYTES = 4 * 1024 * 1024; // 4 MB cap for sessions, preserving headroom for settings within 10 MB quota
const MAX_STORED_AVAILABLE_MODELS = 500;
const MAX_STORED_PAGE_CONTENT_CHARS = 30000;
const MAX_STORED_PARAGRAPHS = 100;
const MAX_STORED_PARAGRAPH_CHARS = 600;
const MAX_STORED_PARAGRAPHS_TOTAL_CHARS = 20000;
const MAX_STORED_MESSAGES = 40;
const MAX_STORED_MESSAGE_CHARS = 24000;
const MAX_STORED_THINKING_CHARS = 8000;

function sanitizeProfiles(profiles: ProviderProfile[]): ProviderProfile[] {
  return profiles.map((p) => {
    const isUnconfiguredLegacy =
      !p.apiKey.trim() &&
      !isLocalEndpoint(p.baseUrl) &&
      LEGACY_DEFAULT_MODELS.has(p.model.trim());
    const availableModels = Array.isArray(p.availableModels)
      ? p.availableModels.slice(0, MAX_STORED_AVAILABLE_MODELS)
      : p.availableModels;
    return {
      ...p,
      ...(isUnconfiguredLegacy ? { model: '' } : {}),
      availableModels,
    };
  });
}

function normalizeStoredSettings(stored: Partial<AppSettings>): {
  settings: AppSettings;
  contextMaxCharsChanged: boolean;
} {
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

  return {
    settings: {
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
      telegraph: {
        ...DEFAULT_SETTINGS.telegraph,
        ...(stored.telegraph && typeof stored.telegraph === 'object' ? stored.telegraph : {}),
      },
    },
    contextMaxCharsChanged: contextMaxChars !== stored.contextMaxChars,
  };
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
  const raw = await chrome.storage.local.get([SETTINGS_KEY, SEEDED_PRESETS_KEY, UI_PREFS_KEY]);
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

  const { settings: normalized, contextMaxCharsChanged } = normalizeStoredSettings(stored);
  let { profiles, activeProfileId } = normalized;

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

  const resolved: AppSettings = {
    ...normalized,
    profiles,
    activeProfileId,
  };

  const mirror = raw[UI_PREFS_KEY] as UIPrefsMirror | undefined;
  if (needsPersist || contextMaxCharsChanged) {
    await saveSettings(resolved);
  } else if (
    mirror?.themeMode !== resolved.themeMode ||
    mirror?.uiLanguage !== resolved.uiLanguage
  ) {
    // Backfill the non-sensitive UI mirror for installs that predate it
    await chrome.storage.local.set({ [UI_PREFS_KEY]: buildUIPrefsMirror(resolved) }).catch(() => {});
  }

  return resolved;
}

function buildUIPrefsMirror(settings: AppSettings): UIPrefsMirror {
  return { themeMode: settings.themeMode, uiLanguage: settings.uiLanguage };
}

function isQuotaError(err: unknown): boolean {
  return /quota/i.test(err instanceof Error ? err.message : String(err));
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  const sanitized: AppSettings = {
    ...settings,
    profiles: sanitizeProfiles(settings.profiles),
  };
  const payload = { [SETTINGS_KEY]: sanitized, [UI_PREFS_KEY]: buildUIPrefsMirror(sanitized) };
  markPendingSettingsWrite(sanitized);
  try {
    await chrome.storage.local.set(payload);
  } catch (err) {
    if (!isQuotaError(err)) throw err;
    // Session cache filled up storage.local quota: evict older sessions so critical settings/API keys always save
    const evicted = await evictOldestSessions(0.5).catch(() => 0);
    if (evicted === 0) throw err;
    await chrome.storage.local.set(payload);
  }
}

// Echoes of this context's own writes. Applying them would roll local state back to an older value
// when the user types faster than storage round-trips (e.g. System Prompt / API key inputs).
const pendingSettingsWrites = new Map<string, number>();

function markPendingSettingsWrite(settings: AppSettings): void {
  const json = JSON.stringify(settings);
  pendingSettingsWrites.set(json, (pendingSettingsWrites.get(json) || 0) + 1);
  if (pendingSettingsWrites.size > 50) {
    const oldest = pendingSettingsWrites.keys().next().value;
    if (oldest !== undefined) pendingSettingsWrites.delete(oldest);
  }
}

function consumeOwnSettingsEcho(value: unknown): boolean {
  const json = JSON.stringify(value);
  const count = pendingSettingsWrites.get(json);
  if (!count) return false;
  if (count <= 1) pendingSettingsWrites.delete(json);
  else pendingSettingsWrites.set(json, count - 1);
  return true;
}

export function subscribeSettings(listener: (next: AppSettings) => void): () => void {
  const handler = (changes: Record<string, chrome.storage.StorageChange>, areaName: string) => {
    if (areaName !== 'local' || !changes[SETTINGS_KEY]?.newValue) return;
    if (consumeOwnSettingsEcho(changes[SETTINGS_KEY].newValue)) return;
    const stored = changes[SETTINGS_KEY].newValue as Partial<AppSettings>;
    listener(normalizeStoredSettings(stored).settings);
  };
  chrome.storage.onChanged.addListener(handler);
  return () => chrome.storage.onChanged.removeListener(handler);
}

type SessionIndex = Record<string, { updatedAt: number; bytes: number }>;

const sessionStorageKey = (key: string) => `${SESSION_KEY_PREFIX}${key}`;

// Serialize read-modify-write of the session index within this JS context
let sessionWriteChain: Promise<unknown> = Promise.resolve();
function enqueueSessionWrite<T>(task: () => Promise<T>): Promise<T> {
  const run = sessionWriteChain.then(task, task);
  sessionWriteChain = run.catch(() => {});
  return run;
}

async function readSessionIndex(): Promise<SessionIndex> {
  const raw = await chrome.storage.local.get(SESSION_INDEX_KEY);
  const index = raw[SESSION_INDEX_KEY] as SessionIndex | undefined;
  return index && typeof index === 'object' ? { ...index } : {};
}

/**
 * Self-heal the index: another context may have written a session concurrently and lost its index entry.
 * Orphans get updatedAt 0 so they are evicted first.
 */
async function reconcileSessionIndex(index: SessionIndex): Promise<SessionIndex> {
  try {
    const keys = await chrome.storage.local.getKeys();
    for (const storageKey of keys) {
      if (!storageKey.startsWith(SESSION_KEY_PREFIX)) continue;
      const key = storageKey.slice(SESSION_KEY_PREFIX.length);
      if (!index[key]) index[key] = { updatedAt: 0, bytes: 0 };
    }
  } catch {
    // getKeys unavailable (Chrome < 130): index stays best-effort
  }
  return index;
}

let legacyMigration: Promise<void> | null = null;
function migrateLegacySessions(): Promise<void> {
  legacyMigration ??= (async () => {
    try {
      const raw = await chrome.storage.local.get(SESSIONS_KEY);
      const legacy = raw[SESSIONS_KEY] as Record<string, TabSession> | undefined;
      if (!legacy || typeof legacy !== 'object') return;
      const index = await readSessionIndex();
      const payload: Record<string, unknown> = {};
      for (const [key, session] of Object.entries(legacy)) {
        if (!session || index[key]) continue;
        payload[sessionStorageKey(key)] = session;
        index[key] = { updatedAt: session.updatedAt || 0, bytes: estimateUtf8Bytes(session) };
      }
      payload[SESSION_INDEX_KEY] = index;
      await chrome.storage.local.set(payload);
      await chrome.storage.local.remove(SESSIONS_KEY);
    } catch {
      // Leave legacy data in place; retry on next context start
      legacyMigration = null;
    }
  })();
  return legacyMigration;
}

export async function loadSession(key: string): Promise<TabSession | undefined> {
  await migrateLegacySessions();
  const storageKey = sessionStorageKey(key);
  const raw = await chrome.storage.local.get(storageKey);
  const session = raw[storageKey] as TabSession | undefined;
  return session && typeof session === 'object' ? session : undefined;
}

/** Remove the oldest `fraction` of cached sessions; returns how many were evicted. */
async function evictOldestSessions(fraction: number): Promise<number> {
  return enqueueSessionWrite(async () => {
    const index = await reconcileSessionIndex(await readSessionIndex());
    const keys = Object.keys(index).sort((a, b) => index[a].updatedAt - index[b].updatedAt);
    const drop = keys.slice(0, Math.max(1, Math.ceil(keys.length * fraction)));
    if (drop.length === 0) return 0;
    for (const k of drop) delete index[k];
    await chrome.storage.local.remove(drop.map(sessionStorageKey));
    await chrome.storage.local.set({ [SESSION_INDEX_KEY]: index });
    return drop.length;
  });
}

function compactSessionForStorage(session: TabSession): TabSession {
  let compactPage = session.pageContext;
  if (compactPage) {
    const compactParagraphs: typeof compactPage.paragraphs = [];
    let totalParagraphChars = 0;
    for (const para of compactPage.paragraphs.slice(0, MAX_STORED_PARAGRAPHS)) {
      const text = para.text.slice(0, MAX_STORED_PARAGRAPH_CHARS);
      if (totalParagraphChars + text.length > MAX_STORED_PARAGRAPHS_TOTAL_CHARS) break;
      totalParagraphChars += text.length;
      compactParagraphs.push({ ...para, text });
    }
    // Strip large inline data:image/* Base64 URLs before persisting to chrome.storage.local
    const compactImages = Array.isArray(compactPage.images)
      ? compactPage.images
          .filter((img) => /^https?:\/\//i.test(img.url))
          .slice(0, 8)
      : undefined;

    const compactVideo = compactPage.video
      ? { ...compactPage.video, hdStreamUrl: undefined }
      : undefined;

    compactPage = {
      ...compactPage,
      content: compactPage.content.slice(0, MAX_STORED_PAGE_CONTENT_CHARS),
      paragraphs: compactParagraphs,
      images: compactImages,
      video: compactVideo,
    };
  }

  const compactMessages = session.messages.slice(-MAX_STORED_MESSAGES).map((m) => ({
    ...m,
    // A persisted in-flight message can never resume (its port is gone); restore it as stopped
    status: m.status === 'streaming' ? ('aborted' as const) : m.status,
    steps:
      m.status === 'streaming'
        ? m.steps?.map((st) => (st.status === 'running' ? { ...st, status: 'done' as const } : st))
        : m.steps,
    content: m.content.slice(0, MAX_STORED_MESSAGE_CHARS),
    thinking: m.thinking ? m.thinking.slice(0, MAX_STORED_THINKING_CHARS) : m.thinking,
    webSources: m.webSources
      ? m.webSources.slice(0, 12).map((src) => ({
          ...src,
          snippet: src.snippet ? src.snippet.slice(0, 240) : undefined,
        }))
      : undefined,
  }));

  return {
    ...session,
    pageContext: compactPage,
    messages: compactMessages,
    updatedAt: Date.now(),
  };
}

function estimateUtf8Bytes(value: unknown): number {
  try {
    return new TextEncoder().encode(JSON.stringify(value)).length;
  } catch {
    return 0;
  }
}

export function saveSession(session: TabSession): Promise<void> {
  return enqueueSessionWrite(async () => {
    await migrateLegacySessions();
    const compact = compactSessionForStorage(session);
    const index = await reconcileSessionIndex(await readSessionIndex());
    index[session.key] = { updatedAt: compact.updatedAt, bytes: estimateUtf8Bytes(compact) };

    // Oldest first, never evicting the session being saved
    const evictionOrder = Object.keys(index)
      .filter((k) => k !== session.key)
      .sort((a, b) => index[a].updatedAt - index[b].updatedAt);
    const evicted: string[] = [];
    const totalBytes = () => Object.values(index).reduce((acc, e) => acc + (e.bytes || 0), 0);
    while (
      evictionOrder.length > 0 &&
      (Object.keys(index).length > MAX_CACHED_SESSIONS || totalBytes() > MAX_SESSIONS_STORAGE_BYTES)
    ) {
      const oldest = evictionOrder.shift()!;
      delete index[oldest];
      evicted.push(oldest);
    }
    if (evicted.length > 0) {
      await chrome.storage.local.remove(evicted.map(sessionStorageKey));
    }

    // Retry with progressive LRU eviction if chrome.storage.local still throws quota exceeded
    while (true) {
      try {
        await chrome.storage.local.set({
          [sessionStorageKey(session.key)]: compact,
          [SESSION_INDEX_KEY]: index,
        });
        return;
      } catch (err) {
        const oldest = isQuotaError(err) ? evictionOrder.shift() : undefined;
        if (!oldest) throw err;
        delete index[oldest];
        await chrome.storage.local.remove(sessionStorageKey(oldest)).catch(() => {});
      }
    }
  });
}

export function deleteSession(key: string): Promise<void> {
  return enqueueSessionWrite(async () => {
    await migrateLegacySessions();
    const index = await readSessionIndex();
    delete index[key];
    await chrome.storage.local.remove(sessionStorageKey(key));
    await chrome.storage.local.set({ [SESSION_INDEX_KEY]: index });
  });
}

export function clearAllSessions(): Promise<void> {
  return enqueueSessionWrite(async () => {
    const index = await reconcileSessionIndex(await readSessionIndex());
    await chrome.storage.local.remove([
      ...Object.keys(index).map(sessionStorageKey),
      SESSION_INDEX_KEY,
      SESSIONS_KEY,
    ]);
  });
}
