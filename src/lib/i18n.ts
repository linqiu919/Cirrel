import React, { createContext, useContext, useMemo } from 'react';
import type { PromptTemplate, ResolvedLocale, UILanguageMode } from '../types';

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

export function detectDefaultSummaryLanguage(): string {
  const lang = detectBrowserLanguage().toLowerCase();
  if (/^zh[-_](tw|hk|mo|hant)/.test(lang)) return '繁體中文';
  if (lang.startsWith('zh')) return '简体中文';
  if (lang.startsWith('ja')) return '日本語';
  if (lang.startsWith('ko')) return '한국어';
  return 'English';
}

export function getBrowserLanguageBadge(): string {
  const raw = detectBrowserLanguage();
  const lower = raw.toLowerCase();
  if (/^zh[-_](tw|hk|mo|hant)/.test(lower)) return '繁體中文';
  if (lower.startsWith('zh')) return '简体中文';
  if (lower.startsWith('ja')) return '日本語';
  if (lower.startsWith('ko')) return '한국어';
  if (lower.startsWith('en')) return 'English';
  return raw;
}

const BUILTIN_PROMPT_EN: Record<string, { name: string; description: string }> = {
  'builtin-summary': {
    name: 'Default Summary',
    description: 'One-sentence overview + structured key takeaways',
  },
  'builtin-tldr': {
    name: 'Quick TL;DR',
    description: 'Ultra-brief 3 takeaways — skim long reads in 30s',
  },
  'builtin-deep': {
    name: 'Deep Dive',
    description: 'Critical breakdown of thesis, evidence, assumptions & blind spots',
  },
  'builtin-tech': {
    name: 'Tech Breakdown',
    description: 'Architecture, key APIs, trade-offs & practical gotchas',
  },
};

export function localizePromptDisplay(
  tpl: Pick<PromptTemplate, 'id' | 'name' | 'description' | 'isBuiltin'>,
  locale: ResolvedLocale,
): { name: string; description: string } {
  if (locale === 'en' && tpl.isBuiltin && BUILTIN_PROMPT_EN[tpl.id]) {
    return BUILTIN_PROMPT_EN[tpl.id];
  }
  return { name: tpl.name, description: tpl.description };
}

export function localizePromptNameById(
  id: string | undefined,
  fallbackName: string,
  locale: ResolvedLocale,
): string {
  if (locale === 'en' && id && BUILTIN_PROMPT_EN[id]) {
    return BUILTIN_PROMPT_EN[id].name;
  }
  return fallbackName;
}

interface I18nContextValue {
  locale: ResolvedLocale;
  isZh: boolean;
  t: (zh: string, en: string) => string;
}

const defaultLocale = resolveUILocale('system');

const I18nContext = createContext<I18nContextValue>({
  locale: defaultLocale,
  isZh: defaultLocale === 'zh-CN',
  t: (zh, en) => (defaultLocale === 'zh-CN' ? zh : en),
});

export function I18nProvider({
  locale,
  children,
}: {
  locale: ResolvedLocale;
  children: React.ReactNode;
}) {
  const value = useMemo<I18nContextValue>(
    () => ({
      locale,
      isZh: locale === 'zh-CN',
      t: (zh: string, en: string) => (locale === 'zh-CN' ? zh : en),
    }),
    [locale],
  );
  return React.createElement(I18nContext.Provider, { value }, children);
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}
