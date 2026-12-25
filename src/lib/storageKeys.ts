// Single source of truth for chrome.storage keys (kept dependency-free so the content script can import it).
export const SETTINGS_KEY = 'zephyr:settings:v1';
/** Legacy single-map session store (migrated to per-session keys on first access) */
export const SESSIONS_KEY = 'zephyr:sessions:v1';
/** Each session lives under its own key so concurrent writers (side panel + floating iframes) never clobber each other */
export const SESSION_KEY_PREFIX = 'zephyr:session:';
export const SESSION_INDEX_KEY = 'zephyr:session-index:v2';
export const SEEDED_PRESETS_KEY = 'zephyr:seeded-presets:v1';
export const MAGPIE_ORIGIN_KEY = 'zephyr:magpie-origin:v1';
export const FLOATING_EXPANDED_KEY = 'zephyr_floating_expanded';
/** What the card for selected text did last: 'explain' or 'translate' */
export const SELECTION_ACTION_KEY = 'zephyr:selection-action:v1';
/**
 * Non-sensitive UI preference mirror written alongside settings.
 * Content scripts must read ONLY this key — never SETTINGS_KEY, which contains API keys.
 */
export const UI_PREFS_KEY = 'zephyr:ui-prefs:v1';

export interface UIPrefsMirror {
  themeMode?: 'system' | 'light' | 'dark';
  uiLanguage?: 'system' | 'zh-CN' | 'en';
  accentTheme?: 'ink' | 'plum' | 'pine' | 'olive';
  /** Missing means on */
  selectionAskEnabled?: boolean;
}

/** True inside extension pages / background worker; false inside content scripts running on web pages. */
export function isExtensionContext(): boolean {
  try {
    const proto = globalThis.location?.protocol;
    return proto === 'chrome-extension:' || proto === 'moz-extension:' || proto === 'extension:';
  } catch {
    return false;
  }
}
