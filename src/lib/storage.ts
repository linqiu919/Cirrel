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
import type {
  AppSettings,
  ChatMessage,
  HistorySessionItem,
  ProviderProfile,
  SessionIndexEntry,
  TabSession,
} from '../types';
import {
  SEEDED_PRESETS_KEY,
  SESSIONS_KEY,
  SESSION_INDEX_KEY,
  SESSION_KEY_PREFIX,
  SETTINGS_KEY,
  UI_PREFS_KEY,
  type UIPrefsMirror,
} from './storageKeys';
import { isMultiTabSessionKey } from './multiTab';
const MAX_HOT_SESSIONS = 15;
const MAX_HISTORY_SESSIONS = 200;
const MAX_SESSIONS_STORAGE_BYTES = 5 * 1024 * 1024; // 5 MB cap for sessions (hot + cold history), preserving 5 MB headroom for settings within 10 MB quota
const MAX_STORED_AVAILABLE_MODELS = 500;
const MAX_STORED_PAGE_CONTENT_CHARS = 30000;
const MAX_STORED_PARAGRAPHS = 300;
const MAX_STORED_PARAGRAPH_CHARS = 600;
const MAX_STORED_PARAGRAPHS_TOTAL_CHARS = 20000;
const MAX_STORED_MESSAGES = 40;
const MAX_STORED_MESSAGE_CHARS = 24000;
const MAX_STORED_THINKING_CHARS = 8000;
const MAX_PREVIEW_CHARS = 140;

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

const TRANSIENT_TRACKING_PARAMS = new Set([
  'spm_id_from',
  'vd_source',
  'from_spmid',
  'fbclid',
  'gclid',
]);

const VIDEO_PLAYBACK_PARAMS = new Set(['t', 'time_continue']);

const VIDEO_HOST_RE = /(?:^|\.)(?:youtube\.com|youtu\.be|bilibili\.com|b23\.tv|vimeo\.com|twitch\.tv)$/i;

/**
 * Normalize a URL for same-page comparison and session keying:
 * - preserves SPA hash routes (e.g. `#/privacy`, `#!/changelog`, `#inbox/123`, `#/?id=2`)
 *   while stripping plain in-page section anchors (e.g. `#top`, `#section-1`, `#L42`)
 * - strips trailing slashes and Discourse scroll-synced post/floor numbers (/t/<slug>/<id>/<postNum>)
 * - strips tracking query parameters, and strips playback timestamp params (`t`/`time_continue`) on video sites only
 */
export function normalizeComparableUrl(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);

    // Keep route-like hashes (SPA subpages), strip plain in-page anchors
    const rawHash = u.hash;
    let normalizedHash = '';
    if (rawHash.length > 1) {
      const body = rawHash.slice(1);
      const isHashRoute =
        body.startsWith('/') ||
        body.startsWith('!') ||
        body.includes('/') ||
        body.includes('?') ||
        body.includes('=');
      if (isHashRoute) {
        const qIdx = body.indexOf('?');
        if (qIdx >= 0) {
          const hashPath = body.slice(0, qIdx).replace(/\/+$/, '') || '/';
          normalizedHash = `#${hashPath}${body.slice(qIdx)}`;
        } else {
          const trimmed = body.replace(/\/+$/, '');
          normalizedHash = `#${trimmed || '/'}`;
        }
      }
    }
    u.hash = '';

    let pathname = u.pathname.replace(/\/+$/, '') || '/';
    pathname = pathname.replace(/^(.*\/t\/[^/]+\/\d+)\/\d+$/, '$1');
    pathname = pathname.replace(/^(.*\/t\/\d+)\/\d+$/, '$1');
    u.pathname = pathname;

    const isVideoHost = VIDEO_HOST_RE.test(u.hostname);
    for (const key of Array.from(u.searchParams.keys())) {
      const lower = key.toLowerCase();
      if (
        lower.startsWith('utm_') ||
        TRANSIENT_TRACKING_PARAMS.has(lower) ||
        (isVideoHost && VIDEO_PLAYBACK_PARAMS.has(lower))
      ) {
        u.searchParams.delete(key);
      }
    }
    u.searchParams.sort();
    const origin =
      u.origin && u.origin !== 'null'
        ? u.origin
        : rawUrl.startsWith(`${u.protocol}//`)
          ? `${u.protocol}//`
          : u.protocol;
    return `${origin}${u.pathname}${u.search}${normalizedHash}`;
  } catch {
    return rawUrl;
  }
}

export function makeSessionKey(url: string): string {
  return normalizeComparableUrl(url);
}

const PART_KEY_PREFIX = 'part:';

/** A chat about a part of a page has a record of its own */
export function makePartSessionKey(): string {
  return `${PART_KEY_PREFIX}${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;
}

const isPartSessionKey = (key: string) => /^(prev:\d+:)?part:/.test(key);

export function pageSessionKey(page: { url: string; partKey?: string }): string {
  return page.partKey ?? makeSessionKey(page.url);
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
    mirror?.uiLanguage !== resolved.uiLanguage ||
    mirror?.accentTheme !== resolved.accentTheme ||
    mirror?.selectionAskEnabled !== resolved.selectionAskEnabled
  ) {
    // Backfill the non-sensitive UI mirror for installs that predate it
    await chrome.storage.local.set({ [UI_PREFS_KEY]: buildUIPrefsMirror(resolved) }).catch(() => {});
  }

  return resolved;
}

function buildUIPrefsMirror(settings: AppSettings): UIPrefsMirror {
  return {
    themeMode: settings.themeMode,
    uiLanguage: settings.uiLanguage,
    accentTheme: settings.accentTheme,
    selectionAskEnabled: settings.selectionAskEnabled,
  };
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

type SessionIndex = Record<string, SessionIndexEntry>;

const LEGACY_TAB_KEY_RE = /^\d+:([a-z][a-z0-9+.-]*:\/\/.+)$/i;
/** Earlier chats about a page that was summarized again: `prev:<time>:<page key>` */
const ARCHIVED_KEY_PREFIX = 'prev:';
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
    let keys: string[];
    if (typeof chrome.storage.local.getKeys === 'function') {
      keys = await chrome.storage.local.getKeys();
    } else {
      const all = await chrome.storage.local.get(null);
      keys = Object.keys(all);
    }
    for (const storageKey of keys) {
      if (!storageKey.startsWith(SESSION_KEY_PREFIX)) continue;
      const key = storageKey.slice(SESSION_KEY_PREFIX.length);
      if (!index[key]) index[key] = { updatedAt: 0, bytes: 0 };
    }
  } catch {
    // storage enumeration unavailable: index stays best-effort
  }
  return index;
}

export function hasPersistableMessages(messages: ChatMessage[]): boolean {
  return messages.some(
    (m) =>
      (m.role === 'assistant' && (m.content.trim().length > 0 || m.status === 'streaming')) ||
      (m.role === 'user' && !m.hidden && m.content.trim().length > 0),
  );
}

export function countVisibleMessages(messages: ChatMessage[]): number {
  let count = 0;
  for (const m of messages) {
    if (m.role === 'assistant' && (m.content.trim().length > 0 || m.status !== 'error')) {
      count++;
    } else if (m.role === 'user' && !m.hidden && m.content.trim().length > 0) {
      count++;
    }
  }
  return count;
}

export function extractSessionPreview(messages: ChatMessage[]): string {
  const source =
    messages.find((m) => m.role === 'assistant' && m.content.trim().length > 0) ||
    messages.find((m) => !m.hidden && m.content.trim().length > 0);
  if (!source) return '';

  const cleaned = source.content
    // Strip Intelligent UI fenced blocks (```iui ... ``` or :::iui ... :::)
    .replace(/```(?:iui|cirrel-ui|zephyr-ui|json|jsonl)[\s\S]*?```/gi, ' ')
    .replace(/:::iui[\s\S]*?:::/gi, ' ')
    // Strip fenced code delimiters while keeping brief code text
    .replace(/```[^\n]*\n?/g, ' ')
    // Strip video keyframe markers
    .replace(/\[?\[frame:[^\]]+\]\]?/gi, ' ')
    // Strip standalone boilerplate summary headings ("#### 概述", "#### Overview", "#### 摘要", "#### TL;DR")
    .replace(
      /^\s*#{1,6}\s*(?:概述|摘要|核心结论|要点|总结|overview|summary|tl;?dr|key\s+takeaways)\s*$/gim,
      '',
    )
    // Strip remaining heading / blockquote / list markers
    .replace(/^\s{0,3}(?:#{1,6}\s+|>\s*|[-*+]\s+|\d+\.\s+)/gm, '')
    // Convert markdown links [label](url) -> label
    .replace(/!?\[([^\]]+)\]\([^)]*\)/g, '$1')
    // Strip inline citation & timestamp pills like [1] / [1-3] / [01:23]
    .replace(/\[(?:\d{1,2}-\d{1,3}|\d{1,3}|\d{1,2}:\d{2}(?::\d{2})?)\]/g, '')
    // Strip emphasis / code punctuation
    .replace(/[*_`~]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleaned.length <= MAX_PREVIEW_CHARS) return cleaned;
  return `${cleaned.slice(0, MAX_PREVIEW_CHARS).trimEnd()}…`;
}

function buildSessionIndexEntry(session: TabSession, bytes: number): SessionIndexEntry {
  const extraList = Array.isArray(session.extraContexts) ? session.extraContexts : [];
  const allSources = [
    ...(session.pageContext && !session.pageContext.restricted ? [session.pageContext] : []),
    ...extraList.filter((p) => p && !p.restricted),
  ];
  const isMultiTab = allSources.length > 1;
  const primaryReadable = allSources[0];
  const url = primaryReadable?.url || session.url || session.pageContext?.url || '';
  const title = (primaryReadable?.title || session.title || session.pageContext?.title || '').trim();
  const favIconUrl =
    primaryReadable?.favIconUrl || session.favIconUrl || session.pageContext?.favIconUrl;
  const contentType = isMultiTab ? undefined : primaryReadable?.contentType ?? session.pageContext?.contentType;
  const sourceTitles = isMultiTab
    ? allSources
        .map((s) => (s.title || s.url || '').trim())
        .filter(Boolean)
        .slice(0, 6)
    : undefined;
  const sourceCount = isMultiTab ? allSources.length : undefined;
  const messageCount = countVisibleMessages(session.messages);
  const preview = extractSessionPreview(session.messages);
  return {
    updatedAt: session.updatedAt || Date.now(),
    bytes,
    ...(url ? { url } : {}),
    ...(title ? { title } : {}),
    ...(favIconUrl ? { favIconUrl } : {}),
    ...(contentType ? { contentType } : {}),
    ...(!isMultiTab && session.pageContext?.partKey
      ? { partExcerpt: session.pageContext.excerpt }
      : {}),
    ...(isMultiTab ? { isMultiTab: true, sourceCount } : {}),
    ...(sourceTitles && sourceTitles.length > 0 ? { sourceTitles } : {}),
    messageCount,
    ...(preview ? { preview } : {}),
    ...(session.contextStripped ? { contextStripped: true } : {}),
  };
}

function indexToHistoryItems(index: SessionIndex): HistorySessionItem[] {
  const items: HistorySessionItem[] = [];
  for (const [key, entry] of Object.entries(index)) {
    if (!entry || typeof entry !== 'object') continue;
    const inferredMultiTab =
      entry.isMultiTab !== undefined
        ? Boolean(entry.isMultiTab)
        : isMultiTabSessionKey(key) &&
          ((entry.sourceCount ?? 0) > 1 || (entry.sourceTitles?.length ?? 0) > 1);
    const isMultiTab = inferredMultiTab;
    const url = entry.url || (/^https?:\/\//i.test(key) ? key : '');
    if (!url && !isMultiTab) continue;
    const messageCount = typeof entry.messageCount === 'number' ? entry.messageCount : 0;
    if (messageCount <= 0) continue;
    items.push({
      key,
      url,
      title: entry.title || entry.sourceTitles?.[0] || url || key,
      favIconUrl: entry.favIconUrl,
      contentType: entry.contentType,
      partExcerpt: entry.partExcerpt,
      ...(isMultiTab
        ? {
            isMultiTab: true,
            sourceCount: entry.sourceCount ?? Math.max(entry.sourceTitles?.length || 0, 2),
            sourceTitles: entry.sourceTitles,
          }
        : {}),
      messageCount,
      preview: entry.preview || '',
      contextStripped: entry.contextStripped,
      updatedAt: entry.updatedAt || 0,
      bytes: entry.bytes || 0,
    });
  }
  items.sort((a, b) => b.updatedAt - a.updatedAt);
  return items;
}

function stripPageContextBody(pc: NonNullable<TabSession['pageContext']>): NonNullable<TabSession['pageContext']> {
  return {
    ...pc,
    content: '',
    paragraphs: [],
    images: undefined,
    video: pc.video ? { ...pc.video, hdStreamUrl: undefined } : undefined,
  };
}

function stripSessionPageContext(session: TabSession): TabSession {
  const strippedExtras = Array.isArray(session.extraContexts)
    ? session.extraContexts.map((extra) => (extra ? stripPageContextBody(extra) : extra))
    : undefined;
  if (!session.pageContext) {
    return {
      ...session,
      ...(strippedExtras ? { extraContexts: strippedExtras } : {}),
      contextStripped: true,
    };
  }
  return {
    ...session,
    contextStripped: true,
    pageContext: stripPageContextBody(session.pageContext),
    ...(strippedExtras ? { extraContexts: strippedExtras } : {}),
  };
}

let sessionsMigration: Promise<void> | null = null;

/**
 * One-time idempotent migration:
 * 1. Migrates legacy single-map `zephyr:sessions:v1` to per-session keys.
 * 2. Migrates legacy `<tabId>:<url>` keys to tab-independent normalized URL keys (merging duplicates by newest updatedAt).
 * 3. Backfills lightweight index metadata (title/url/messageCount/preview) so HistoryDrawer renders without loading full sessions.
 */
function ensureSessionsMigrated(): Promise<void> {
  sessionsMigration ??= enqueueSessionWrite(async () => {
    try {
      const index = await reconcileSessionIndex(await readSessionIndex());
      let indexDirty = false;
      const discardStorageKeys = new Set<string>();

      // Step 1: Migrate legacy single-map sessions store if present (write per-key incrementally to avoid doubling quota peak)
      const legacyRaw = await chrome.storage.local.get(SESSIONS_KEY);
      const legacy = legacyRaw[SESSIONS_KEY] as Record<string, TabSession> | undefined;
      if (legacy && typeof legacy === 'object') {
        for (const [oldKey, rawSession] of Object.entries(legacy)) {
          if (!rawSession || !Array.isArray(rawSession.messages) || !hasPersistableMessages(rawSession.messages)) {
            continue;
          }
          const resolvedUrl = rawSession.url || rawSession.pageContext?.url || oldKey.replace(/^\d+:/, '');
          if (!resolvedUrl) continue;
          const nextKey = makeSessionKey(resolvedUrl);
          const existingMeta = index[nextKey];
          const candUpdatedAt = rawSession.updatedAt || 0;
          if (existingMeta && existingMeta.updatedAt >= candUpdatedAt) continue;
          const migrated: TabSession = { ...rawSession, key: nextKey, url: resolvedUrl };
          const compact = compactSessionForStorage(migrated, true);
          await chrome.storage.local.set({ [sessionStorageKey(nextKey)]: compact });
          index[nextKey] = buildSessionIndexEntry(compact, estimateUtf8Bytes(compact));
          indexDirty = true;
        }
        await chrome.storage.local.remove(SESSIONS_KEY);
      }

      // Step 2: Find legacy `<tabId>:<url>` keys or index entries missing history metadata
      const keysNeedingInspect = Object.keys(index).filter((k) => {
        if (LEGACY_TAB_KEY_RE.test(k)) return true;
        const e = index[k];
        return !e || !e.url || typeof e.messageCount !== 'number';
      });

      if (keysNeedingInspect.length > 0) {
        const storageKeys = keysNeedingInspect.map(sessionStorageKey);
        const rawSessions = await chrome.storage.local.get(storageKeys);

        // First drop empty/invalid/error-only legacy entries to free quota before writing migrated keys
        const validEntries: Array<{
          oldKey: string;
          rawSession: TabSession;
          nextKey: string;
          resolvedUrl: string;
          candUpdatedAt: number;
        }> = [];

        for (const oldKey of keysNeedingInspect) {
          const rawSession = rawSessions[sessionStorageKey(oldKey)] as TabSession | undefined;
          const legacyMatch = LEGACY_TAB_KEY_RE.exec(oldKey);

          if (
            !rawSession ||
            typeof rawSession !== 'object' ||
            !Array.isArray(rawSession.messages) ||
            !hasPersistableMessages(rawSession.messages)
          ) {
            delete index[oldKey];
            discardStorageKeys.add(sessionStorageKey(oldKey));
            indexDirty = true;
            continue;
          }

          const resolvedUrl =
            rawSession.url || rawSession.pageContext?.url || (legacyMatch ? legacyMatch[1] : oldKey);
          const nextKey =
            isMultiTabSessionKey(oldKey) ||
            isPartSessionKey(oldKey) ||
            oldKey.startsWith(ARCHIVED_KEY_PREFIX)
              ? oldKey
              : makeSessionKey(resolvedUrl);
          const candUpdatedAt = rawSession.updatedAt || index[oldKey]?.updatedAt || 0;
          validEntries.push({ oldKey, rawSession, nextKey, resolvedUrl, candUpdatedAt });
        }

        if (discardStorageKeys.size > 0) {
          await chrome.storage.local.remove(Array.from(discardStorageKeys));
          discardStorageKeys.clear();
        }

        // Write each migrated key and immediately delete its old key to prevent 2x storage quota spikes
        for (const { oldKey, rawSession, nextKey, resolvedUrl, candUpdatedAt } of validEntries) {
          if (nextKey !== oldKey) {
            const existingTarget = index[nextKey];
            delete index[oldKey];
            indexDirty = true;

            if (existingTarget && (existingTarget.updatedAt || 0) >= candUpdatedAt) {
              await chrome.storage.local.remove(sessionStorageKey(oldKey));
              continue;
            }
            const migrated: TabSession = {
              ...rawSession,
              key: nextKey,
              url: resolvedUrl,
              updatedAt: candUpdatedAt || Date.now(),
            };
            const compact = compactSessionForStorage(migrated, true);
            await chrome.storage.local.set({ [sessionStorageKey(nextKey)]: compact });
            await chrome.storage.local.remove(sessionStorageKey(oldKey));
            index[nextKey] = buildSessionIndexEntry(compact, estimateUtf8Bytes(compact));
          } else {
            // Same key: just backfill lightweight metadata without altering updatedAt
            const normalized: TabSession = {
              ...rawSession,
              key: nextKey,
              url: resolvedUrl,
              updatedAt: candUpdatedAt || Date.now(),
            };
            index[nextKey] = buildSessionIndexEntry(
              normalized,
              index[nextKey]?.bytes || estimateUtf8Bytes(normalized),
            );
            indexDirty = true;
          }
        }
      }

      if (indexDirty) {
        await chrome.storage.local.set({ [SESSION_INDEX_KEY]: index });
      }
    } catch {
      // Retry on next context start if migration encountered a transient error
      sessionsMigration = null;
    }
  });
  return sessionsMigration;
}

/** `updatedAt` of each chat as this panel last read or wrote it */
const knownVersions = new Map<string, number>();

/** Archived copies of one chat share a key, so repeated conflicts do not pile up in the history */
const conflictCopyKey = (session: TabSession) =>
  `${ARCHIVED_KEY_PREFIX}${session.messages[0]?.createdAt ?? 0}:${session.key}`;

/** Another panel saved the same page since we last read it: move its version aside before writing ours. */
async function setAsideOtherVersion(session: TabSession, index: SessionIndex): Promise<void> {
  const entry = index[session.key];
  if (!entry || entry.updatedAt === knownVersions.get(session.key)) return;
  const storageKey = sessionStorageKey(session.key);
  const other = (await chrome.storage.local.get(storageKey))[storageKey] as TabSession | undefined;
  if (!other || !hasPersistableMessages(other.messages || [])) return;
  const ownIds = new Set(session.messages.map((m) => m.id));
  if (other.messages.every((m) => ownIds.has(m.id))) return;

  const copy: TabSession = { ...other, key: conflictCopyKey(other) };
  await chrome.storage.local.set({ [sessionStorageKey(copy.key)]: copy });
  index[copy.key] = buildSessionIndexEntry(copy, estimateUtf8Bytes(copy));
  // Ours may have been set aside by the other panel earlier
  const ownCopyKey = conflictCopyKey(session);
  if (ownCopyKey !== copy.key && index[ownCopyKey]) {
    delete index[ownCopyKey];
    await chrome.storage.local.remove(sessionStorageKey(ownCopyKey));
  }
}

export async function loadSession(key: string): Promise<TabSession | undefined> {
  await ensureSessionsMigrated();
  const storageKey = sessionStorageKey(key);
  const raw = await chrome.storage.local.get(storageKey);
  const session = raw[storageKey] as TabSession | undefined;
  if (!session || typeof session !== 'object') return undefined;
  knownVersions.set(key, session.updatedAt);
  return session;
}

export async function listSessionIndex(): Promise<HistorySessionItem[]> {
  await ensureSessionsMigrated();
  const index = await readSessionIndex();
  return indexToHistoryItems(index);
}

export async function hasSessionForUrl(url: string): Promise<SessionIndexEntry | undefined> {
  if (!url) return undefined;
  await ensureSessionsMigrated();
  const index = await readSessionIndex();
  const entry = index[makeSessionKey(url)];
  if (!entry || (entry.messageCount ?? 0) <= 0) return undefined;
  return entry;
}

export function subscribeSessionIndex(
  listener: (items: HistorySessionItem[]) => void,
): () => void {
  const handler = (changes: Record<string, chrome.storage.StorageChange>, areaName: string) => {
    if (areaName !== 'local' || !changes[SESSION_INDEX_KEY]) return;
    const nextIndex = (changes[SESSION_INDEX_KEY].newValue as SessionIndex | undefined) || {};
    listener(indexToHistoryItems(nextIndex));
  };
  chrome.storage.onChanged.addListener(handler);
  return () => chrome.storage.onChanged.removeListener(handler);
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

function compactPageContextForStorage(
  pc: NonNullable<TabSession['pageContext']>,
  maxContentChars: number,
  maxParagraphs: number,
  maxParagraphTotalChars: number,
): NonNullable<TabSession['pageContext']> {
  const compactParagraphs: typeof pc.paragraphs = [];
  let totalParagraphChars = 0;
  for (const para of pc.paragraphs.slice(0, maxParagraphs)) {
    const text = para.text.slice(0, MAX_STORED_PARAGRAPH_CHARS);
    if (totalParagraphChars + text.length > maxParagraphTotalChars) break;
    totalParagraphChars += text.length;
    compactParagraphs.push({ ...para, text });
  }
  const isCut =
    pc.content.length > maxContentChars ||
    compactParagraphs.length < pc.paragraphs.length ||
    compactParagraphs.some((para, i) => para.text.length < pc.paragraphs[i].text.length);
  // Strip large inline data:image/* Base64 URLs before persisting to chrome.storage.local
  const compactImages = Array.isArray(pc.images)
    ? pc.images.filter((img) => /^https?:\/\//i.test(img.url)).slice(0, 8)
    : undefined;

  const compactVideo = pc.video ? { ...pc.video, hdStreamUrl: undefined } : undefined;

  return {
    ...pc,
    content: pc.content.slice(0, maxContentChars),
    paragraphs: compactParagraphs,
    truncated: pc.truncated || isCut,
    images: compactImages,
    video: compactVideo,
  };
}

function compactSessionForStorage(session: TabSession, preserveUpdatedAt = false): TabSession {
  const rawExtras = Array.isArray(session.extraContexts) ? session.extraContexts : [];
  const totalPages = (session.pageContext ? 1 : 0) + rawExtras.length;
  const perPageContentLimit =
    totalPages > 1
      ? Math.max(8000, Math.floor((MAX_STORED_PAGE_CONTENT_CHARS * 1.4) / totalPages))
      : MAX_STORED_PAGE_CONTENT_CHARS;
  const perPageParaLimit =
    totalPages > 1
      ? Math.max(30, Math.floor((MAX_STORED_PARAGRAPHS * 1.4) / totalPages))
      : MAX_STORED_PARAGRAPHS;
  const perPageParaTotalChars =
    totalPages > 1
      ? Math.max(6000, Math.floor((MAX_STORED_PARAGRAPHS_TOTAL_CHARS * 1.4) / totalPages))
      : MAX_STORED_PARAGRAPHS_TOTAL_CHARS;

  const compactPage = session.pageContext
    ? compactPageContextForStorage(
        session.pageContext,
        perPageContentLimit,
        perPageParaLimit,
        perPageParaTotalChars,
      )
    : null;
  const compactExtras =
    rawExtras.length > 0
      ? rawExtras.map((extra) =>
          compactPageContextForStorage(
            extra,
            perPageContentLimit,
            perPageParaLimit,
            perPageParaTotalChars,
          ),
        )
      : undefined;

  const hasFullPageBody = Boolean(
    (compactPage && (compactPage.content.trim().length > 0 || compactPage.paragraphs.length > 0)) ||
      (compactExtras &&
        compactExtras.some((p) => p.content.trim().length > 0 || p.paragraphs.length > 0)),
  );
  const contextStripped = hasFullPageBody ? undefined : session.contextStripped || undefined;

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
    ...(compactExtras ? { extraContexts: compactExtras } : { extraContexts: undefined }),
    messages: compactMessages,
    contextStripped,
    updatedAt: preserveUpdatedAt && session.updatedAt ? session.updatedAt : Date.now(),
  };
}

function estimateUtf8Bytes(value: unknown): number {
  try {
    return new TextEncoder().encode(JSON.stringify(value)).length;
  } catch {
    return 0;
  }
}

export async function saveSession(
  session: TabSession,
  opts?: { preserveUpdatedAt?: boolean },
): Promise<void> {
  await ensureSessionsMigrated();
  if (!session.messages || !hasPersistableMessages(session.messages)) {
    await deleteSession(session.key);
    return;
  }

  return enqueueSessionWrite(async () => {
    const compact = compactSessionForStorage(session, Boolean(opts?.preserveUpdatedAt));
    const index = await reconcileSessionIndex(await readSessionIndex());
    await setAsideOtherVersion(compact, index);
    knownVersions.set(session.key, compact.updatedAt);
    const currentBytes = estimateUtf8Bytes(compact);
    index[session.key] = buildSessionIndexEntry(compact, currentBytes);

    // Tiering: keep full pageContext on the newest MAX_HOT_SESSIONS (15);
    // demote older sessions into cold archival (messages + metadata only) so up to 200 fit comfortably.
    const newestFirst = Object.keys(index).sort(
      (a, b) => (index[b]?.updatedAt || 0) - (index[a]?.updatedAt || 0),
    );
    const coldCandidates = newestFirst
      .slice(MAX_HOT_SESSIONS)
      .filter((k) => k !== session.key && !index[k]?.contextStripped && (index[k]?.bytes || 0) > 0);

    const coldWrites: Record<string, unknown> = {};
    if (coldCandidates.length > 0) {
      const coldRaw = await chrome.storage.local.get(coldCandidates.map(sessionStorageKey));
      for (const k of coldCandidates) {
        const stored = coldRaw[sessionStorageKey(k)] as TabSession | undefined;
        if (!stored || typeof stored !== 'object') {
          delete index[k];
          continue;
        }
        const stripped = stripSessionPageContext(stored);
        const nextBytes = estimateUtf8Bytes(stripped);
        coldWrites[sessionStorageKey(k)] = stripped;
        index[k] = buildSessionIndexEntry(stripped, nextBytes);
      }
    }

    // Oldest first, never evicting the session being saved
    const evictionOrder = Object.keys(index)
      .filter((k) => k !== session.key)
      .sort((a, b) => (index[a]?.updatedAt || 0) - (index[b]?.updatedAt || 0));
    const evicted: string[] = [];
    const totalBytes = () => Object.values(index).reduce((acc, e) => acc + (e.bytes || 0), 0);
    while (
      evictionOrder.length > 0 &&
      (Object.keys(index).length > MAX_HISTORY_SESSIONS || totalBytes() > MAX_SESSIONS_STORAGE_BYTES)
    ) {
      const oldest = evictionOrder.shift()!;
      delete index[oldest];
      delete coldWrites[sessionStorageKey(oldest)];
      evicted.push(oldest);
    }
    if (evicted.length > 0) {
      await chrome.storage.local.remove(evicted.map(sessionStorageKey));
    }

    // Retry with progressive LRU eviction if chrome.storage.local still throws quota exceeded
    while (true) {
      try {
        await chrome.storage.local.set({
          ...coldWrites,
          [sessionStorageKey(session.key)]: compact,
          [SESSION_INDEX_KEY]: index,
        });
        return;
      } catch (err) {
        const oldest = isQuotaError(err) ? evictionOrder.shift() : undefined;
        if (!oldest) throw err;
        delete index[oldest];
        delete coldWrites[sessionStorageKey(oldest)];
        await chrome.storage.local.remove(sessionStorageKey(oldest)).catch(() => {});
      }
    }
  });
}

/**
 * Move a chat to a history record of its own, so a new summary of the same page does not replace it.
 * With `keepOriginal` the chat stays where it is and the history gets a copy.
 */
export async function archiveSession(key: string, keepOriginal = false): Promise<void> {
  await ensureSessionsMigrated();
  return enqueueSessionWrite(async () => {
    const raw = await chrome.storage.local.get(sessionStorageKey(key));
    const session = raw[sessionStorageKey(key)] as TabSession | undefined;
    if (!session || !hasPersistableMessages(session.messages || [])) return;
    const archived: TabSession = {
      ...session,
      key: `${ARCHIVED_KEY_PREFIX}${Date.now()}:${key}`,
    };
    const index = await readSessionIndex();
    index[archived.key] = buildSessionIndexEntry(archived, estimateUtf8Bytes(archived));
    if (!keepOriginal) delete index[key];
    await chrome.storage.local.set({
      [sessionStorageKey(archived.key)]: archived,
      [SESSION_INDEX_KEY]: index,
    });
    if (!keepOriginal) await chrome.storage.local.remove(sessionStorageKey(key));
  });
}

export async function deleteSession(key: string): Promise<void> {
  await ensureSessionsMigrated();
  return enqueueSessionWrite(async () => {
    const index = await readSessionIndex();
    delete index[key];
    await chrome.storage.local.remove(sessionStorageKey(key));
    await chrome.storage.local.set({ [SESSION_INDEX_KEY]: index });
  });
}

export async function clearAllSessions(): Promise<void> {
  await ensureSessionsMigrated();
  return enqueueSessionWrite(async () => {
    const index = await reconcileSessionIndex(await readSessionIndex());
    await chrome.storage.local.remove([
      ...Object.keys(index).map(sessionStorageKey),
      SESSION_INDEX_KEY,
      SESSIONS_KEY,
    ]);
  });
}
