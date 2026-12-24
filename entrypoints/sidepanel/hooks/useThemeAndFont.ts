import { useEffect } from 'react';
import type { AccentTheme, FontSizePreset, ResolvedLocale, ThemeMode } from '../../../src/types';
import { FONT_SIZE_OPTIONS } from '../../../src/lib/defaults';

/**
 * Syncs reading font size CSS token, `<html lang>`, accent theme, and light/dark theme tokens
 * (following browser OS preference when `themeMode === 'system'`).
 */
export function useThemeAndFont(
  fontSize: FontSizePreset,
  themeMode: ThemeMode | undefined,
  accentTheme: AccentTheme,
  resolvedLocale: ResolvedLocale,
): void {
  useEffect(() => {
    const matched =
      FONT_SIZE_OPTIONS.find((opt) => opt.id === fontSize) || FONT_SIZE_OPTIONS[1];
    document.documentElement.style.setProperty('--zephyr-content-font-size', `${matched.px}px`);
  }, [fontSize]);

  useEffect(() => {
    document.documentElement.lang = resolvedLocale;
  }, [resolvedLocale]);

  useEffect(() => {
    document.documentElement.dataset.accent = accentTheme;
  }, [accentTheme]);

  useEffect(() => {
    const mode = themeMode || 'system';
    const mq = window.matchMedia('(prefers-color-scheme: dark)');

    const applyTheme = () => {
      const resolved = mode === 'system' ? (mq.matches ? 'dark' : 'light') : mode;
      document.documentElement.dataset.theme = resolved;
      document.documentElement.style.colorScheme = resolved;
    };

    applyTheme();
    if (mode !== 'system') return;

    mq.addEventListener('change', applyTheme);
    return () => mq.removeEventListener('change', applyTheme);
  }, [themeMode]);
}
