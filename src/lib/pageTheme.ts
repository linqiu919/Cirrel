import type { AccentTheme } from '../types';

interface PageThemeColors {
  /** `--ac` in style.css */
  accent: string;
  surface: string;
  hover: string;
}

/** Colors of the UI drawn on web pages, where style.css is not available: [light, dark] */
export const PAGE_THEMES: Record<AccentTheme, [PageThemeColors, PageThemeColors]> = {
  ink: [
    { accent: '#1d1a1c', surface: '#ffffff', hover: '#e6e6e6' },
    { accent: '#edeaec', surface: '#2e2e2e', hover: '#4a4a4a' },
  ],
  plum: [
    { accent: '#86284f', surface: '#ffffff', hover: '#efe4e9' },
    { accent: '#e9adc4', surface: '#33292e', hover: '#53434a' },
  ],
  pine: [
    { accent: '#17624f', surface: '#ffffff', hover: '#dfe9e5' },
    { accent: '#83cdb4', surface: '#28312d', hover: '#42504a' },
  ],
  olive: [
    { accent: '#56650f', surface: '#ffffff', hover: '#e6e9da' },
    { accent: '#c3d168', surface: '#2e3126', hover: '#4c503f' },
  ],
};
