export type TargetBrowser = 'chrome' | 'edge' | 'firefox';

/**
 * Use literal `import.meta.env.BROWSER` so Vite statically replaces it at build time
 * and tree-shakes browser-specific branches (e.g. Chrome Web Store strings out of Edge/Firefox builds).
 */
export const TARGET_BROWSER: TargetBrowser =
  import.meta.env.BROWSER === 'firefox'
    ? 'firefox'
    : import.meta.env.BROWSER === 'edge'
      ? 'edge'
      : 'chrome';

export function isFirefox(): boolean {
  return TARGET_BROWSER === 'firefox';
}

export function isEdge(): boolean {
  return TARGET_BROWSER === 'edge';
}

export function isChrome(): boolean {
  return TARGET_BROWSER === 'chrome';
}

export function getBrowserDisplayName(): string {
  if (TARGET_BROWSER === 'firefox') return 'Firefox';
  if (TARGET_BROWSER === 'edge') return 'Edge';
  return 'Chrome';
}

/** URL to manage extension keyboard shortcuts, or null when the browser forbids opening it via tabs.create. */
export function getShortcutsManageUrl(): string | null {
  if (TARGET_BROWSER === 'firefox') return null;
  if (TARGET_BROWSER === 'edge') return 'edge://extensions/shortcuts';
  return 'chrome://extensions/shortcuts';
}

/** Human-readable extensions management page address for error/troubleshooting copy. */
export function getExtensionsManageAddress(): string {
  if (TARGET_BROWSER === 'firefox') return 'about:addons';
  if (TARGET_BROWSER === 'edge') return 'edge://extensions';
  return 'chrome://extensions';
}

/** Chromium browsers (Chrome & Edge) support the same-origin `/_favicon/` endpoint; Firefox does not. */
export function supportsChromeFaviconEndpoint(): boolean {
  return TARGET_BROWSER !== 'firefox';
}

export const RESTRICTED_URL_PREFIXES: readonly string[] = [
  'chrome://',
  'chrome-extension://',
  'edge://',
  'extension://',
  'moz-extension://',
  'about:',
  'devtools://',
  'view-source:',
  'https://chromewebstore.google.com',
  'https://chrome.google.com/webstore',
  'https://microsoftedge.microsoft.com/addons',
  'https://addons.mozilla.org',
];

export function isRestrictedUrl(url?: string): boolean {
  if (!url) return true;
  return RESTRICTED_URL_PREFIXES.some((prefix) => url.startsWith(prefix));
}

export const CIRREL_WEBSITE_URL = 'https://cirrel.app';
export const CIRREL_GITHUB_URL = 'https://github.com/linqiu919/Cirrel';

/**
 * Store attribution link for Telegra.ph shared pages.
 * Uses literal `import.meta.env.BROWSER` checks so each browser build only embeds its own store URL.
 */
export function getStorePromoTarget(isZh: boolean): {
  primaryUrl: string;
  secondaryLabel: string | null;
  secondaryUrl: string | null;
} {
  if (import.meta.env.BROWSER === 'firefox') {
    const firefoxStoreUrl = 'https://addons.mozilla.org/firefox/addon/cirrel/';
    return {
      primaryUrl: firefoxStoreUrl,
      secondaryLabel: isZh ? 'Firefox 附加组件' : 'Firefox Add-ons',
      secondaryUrl: firefoxStoreUrl,
    };
  }
  if (import.meta.env.BROWSER === 'edge') {
    const edgeStoreUrl =
      'https://microsoftedge.microsoft.com/addons/detail/foehblllecjnpfnciedmlocghaacdjii';
    return {
      primaryUrl: edgeStoreUrl,
      secondaryLabel: isZh ? 'Edge 扩展商店' : 'Edge Add-ons',
      secondaryUrl: edgeStoreUrl,
    };
  }
  const chromeStoreUrl =
    'https://chromewebstore.google.com/detail/cirrel/oekgapjommoehlclbfcflcneanapllkc';
  return {
    primaryUrl: chromeStoreUrl,
    secondaryLabel: isZh ? 'Chrome 商店' : 'Chrome Web Store',
    secondaryUrl: chromeStoreUrl,
  };
}
