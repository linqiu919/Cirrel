import type { ResolvedLocale, UILanguageMode } from '../types';
import { UI_PREFS_KEY, isExtensionContext, type UIPrefsMirror } from './storageKeys';


export function detectBrowserLanguage(): string {
  try {
    const chromeLang =
      typeof chrome !== 'undefined' && chrome.i18n?.getUILanguage
        ? chrome.i18n.getUILanguage()
        : '';
    if (chromeLang) return chromeLang;
  } catch {
    // ignore outside extension runtime
  }
  if (typeof navigator !== 'undefined' && navigator.language) {
    return navigator.language;
  }
  return 'en';
}

export function resolveUILocale(mode: UILanguageMode | undefined): ResolvedLocale {
  if (mode === 'zh-CN') return 'zh-CN';
  if (mode === 'en') return 'en';
  const lang = detectBrowserLanguage().toLowerCase();
  return lang.startsWith('zh') ? 'zh-CN' : 'en';
}

let cachedUiLanguageMode: UILanguageMode = 'system';
let storageSynced = false;
let lastContentReadAt = 0;

function readUiLanguageMirror(): void {
  chrome.storage.local.get(UI_PREFS_KEY, (raw) => {
    if (chrome.runtime?.lastError) return;
    const mode = (raw?.[UI_PREFS_KEY] as UIPrefsMirror | undefined)?.uiLanguage;
    if (mode === 'zh-CN' || mode === 'en' || mode === 'system') {
      cachedUiLanguageMode = mode;
    }
  });
}

function ensureRuntimeLocaleSync(): void {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) return;
  try {
    if (!isExtensionContext()) {
      // Content scripts must not subscribe to storage.onChanged (it would push every storage
      // write — including settings with API keys — into the web page renderer). Re-read lazily.
      const now = Date.now();
      if (now - lastContentReadAt < 15000) return;
      lastContentReadAt = now;
      readUiLanguageMirror();
      return;
    }
    if (storageSynced) return;
    storageSynced = true;
    readUiLanguageMirror();
    chrome.storage.onChanged?.addListener((changes, areaName) => {
      if (areaName !== 'local' || !(UI_PREFS_KEY in changes)) return;
      const mode = (changes[UI_PREFS_KEY].newValue as UIPrefsMirror | undefined)?.uiLanguage;
      if (mode === 'zh-CN' || mode === 'en' || mode === 'system') {
        cachedUiLanguageMode = mode;
      }
    });
  } catch {
    // ignore outside extension runtime
  }
}

export function getRuntimeLocale(): ResolvedLocale {
  ensureRuntimeLocaleSync();
  return resolveUILocale(cachedUiLanguageMode);
}

/**
 * Runtime translation helper for non-React modules (background, content script,
 * LLM adapters, webSearch, plain-text exports). Respects user `uiLanguage`.
 */
export function rt(zh: string, en: string): string {
  return getRuntimeLocale() === 'zh-CN' ? zh : en;
}
