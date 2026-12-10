const SESSION_CACHE_STORAGE_KEY = 'zephyr:runtime-cache:v1';
const MAX_CACHE_ENTRIES = 120;

interface CacheEntry {
  v: unknown;
  exp: number;
}

const memoryCache = new Map<string, CacheEntry>();
let hydratePromise: Promise<void> | null = null;
let flushTimer: ReturnType<typeof setTimeout> | null = null;

function makeFullKey(namespace: string, key: string): string {
  return `${namespace}::${key}`;
}

function pruneCache(now = Date.now()): void {
  for (const [k, entry] of memoryCache.entries()) {
    if (entry.exp <= now) {
      memoryCache.delete(k);
    }
  }
  while (memoryCache.size > MAX_CACHE_ENTRIES) {
    const oldest = memoryCache.keys().next().value;
    if (!oldest) break;
    memoryCache.delete(oldest);
  }
}

function scheduleFlush(): void {
  if (typeof chrome === 'undefined' || !chrome.storage?.session) return;
  if (flushTimer !== null) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    pruneCache();
    const obj: Record<string, CacheEntry> = {};
    for (const [k, entry] of memoryCache.entries()) {
      obj[k] = entry;
    }
    chrome.storage.session
      .set({ [SESSION_CACHE_STORAGE_KEY]: obj })
      .catch(() => {
        // ignore quota or unavailable storage.session errors
      });
  }, 200);
}

/**
 * Hydrate in-memory runtime caches from `chrome.storage.session` once per
 * Service Worker lifecycle so 30s SW sleep does not lose capability fallbacks
 * or recent web-search results.
 */
export async function hydrateSessionCache(): Promise<void> {
  if (hydratePromise) return hydratePromise;
  hydratePromise = (async () => {
    if (typeof chrome === 'undefined' || !chrome.storage?.session) return;
    try {
      const raw = await chrome.storage.session.get(SESSION_CACHE_STORAGE_KEY);
      const stored = raw?.[SESSION_CACHE_STORAGE_KEY] as Record<string, CacheEntry> | undefined;
      if (!stored || typeof stored !== 'object') return;
      const now = Date.now();
      for (const [k, entry] of Object.entries(stored)) {
        if (
          entry &&
          typeof entry === 'object' &&
          typeof entry.exp === 'number' &&
          entry.exp > now &&
          !memoryCache.has(k)
        ) {
          memoryCache.set(k, entry);
        }
      }
      pruneCache(now);
    } catch {
      // ignore storage.session read failures
    }
  })();
  return hydratePromise;
}

export function getSessionCache<T>(namespace: string, key: string): T | undefined {
  const fullKey = makeFullKey(namespace, key);
  const entry = memoryCache.get(fullKey);
  if (!entry) return undefined;
  if (entry.exp <= Date.now()) {
    memoryCache.delete(fullKey);
    return undefined;
  }
  // Refresh recency in memory (true LRU); persisted order catches up on the next flush
  memoryCache.delete(fullKey);
  memoryCache.set(fullKey, entry);
  return entry.v as T;
}

export function hasSessionCache(namespace: string, key: string): boolean {
  return getSessionCache(namespace, key) !== undefined;
}

export function setSessionCache<T>(
  namespace: string,
  key: string,
  value: T,
  ttlMs = 30 * 60 * 1000,
): void {
  const fullKey = makeFullKey(namespace, key);
  // Refresh insertion order for LRU eviction
  memoryCache.delete(fullKey);
  memoryCache.set(fullKey, { v: value, exp: Date.now() + ttlMs });
  pruneCache();
  scheduleFlush();
}
