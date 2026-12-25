import type { DisplayMode } from '../types';
import { isFirefox } from './browserEnv';

interface FirefoxSidebarActionApi {
  open?: () => Promise<void> | void;
  close?: () => Promise<void> | void;
  toggle?: () => Promise<void> | void;
  isOpen?: (details: { windowId?: number }) => Promise<boolean>;
}

function getFirefoxSidebarAction(): FirefoxSidebarActionApi | null {
  const g = globalThis as unknown as {
    browser?: { sidebarAction?: FirefoxSidebarActionApi };
    chrome?: { sidebarAction?: FirefoxSidebarActionApi };
  };
  return g.browser?.sidebarAction ?? g.chrome?.sidebarAction ?? null;
}

function hasChromeSidePanel(): boolean {
  return (
    typeof chrome !== 'undefined' &&
    Boolean(chrome.sidePanel) &&
    typeof chrome.sidePanel.open === 'function'
  );
}

const DISPLAY_MODE_MIRROR_KEY = 'zephyr:display-mode:mirror';

/**
 * Firefox MV3 runs a DOM Event Page that terminates when idle (~30s) and shares `localStorage`
 * with the sidebar (`moz-extension://<uuid>`). Mirroring only the non-sensitive displayMode string
 * lets `action.onClicked` / `commands.onCommand` read it synchronously on cold wake BEFORE any `await`,
 * preserving Firefox's strict synchronous user-gesture requirement.
 */
export function readDisplayModeMirrorSync(): DisplayMode {
  if (!isFirefox()) return 'sidepanel';
  try {
    return globalThis.localStorage?.getItem(DISPLAY_MODE_MIRROR_KEY) === 'floating'
      ? 'floating'
      : 'sidepanel';
  } catch {
    return 'sidepanel';
  }
}

export function writeDisplayModeMirrorSync(mode: DisplayMode): void {
  if (!isFirefox()) return;
  try {
    globalThis.localStorage?.setItem(DISPLAY_MODE_MIRROR_KEY, mode);
  } catch {
    // ignore storage failures
  }
}

/**
 * Sync toolbar icon click behavior with displayMode.
 * - Chrome / Edge: toggles `chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick })`.
 * - Firefox: persists synchronous `localStorage` mirror for cold-waking Event Page.
 */
export async function syncSidePanelActionBehavior(mode: DisplayMode): Promise<void> {
  if (isFirefox()) {
    writeDisplayModeMirrorSync(mode);
    return;
  }
  if (typeof chrome === 'undefined' || !chrome.sidePanel?.setPanelBehavior) return;
  await chrome.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: mode !== 'floating' })
    .catch((err) => console.warn('[Cirrel] setPanelBehavior error:', err));
}

/**
 * Open the native side panel / sidebar.
 * IMPORTANT: Call synchronously inside a user-action handler (BEFORE any `await`) so both
 * Chrome `sidePanel.open` and Firefox `sidebarAction.open` preserve the user gesture.
 */
export function openNativeSidePanelSync(options?: {
  windowId?: number;
  tabId?: number;
}): Promise<boolean> {
  if (isFirefox()) {
    const api = getFirefoxSidebarAction();
    if (!api?.open) return Promise.resolve(false);
    try {
      return Promise.resolve(api.open())
        .then(() => true)
        .catch(() => false);
    } catch {
      return Promise.resolve(false);
    }
  }

  if (!hasChromeSidePanel()) return Promise.resolve(false);
  const openOpts: chrome.sidePanel.OpenOptions | null =
    typeof options?.windowId === 'number'
      ? { windowId: options.windowId }
      : typeof options?.tabId === 'number'
        ? { tabId: options.tabId }
        : null;
  if (!openOpts) return Promise.resolve(false);

  try {
    return chrome.sidePanel
      .open(openOpts)
      .then(() => true)
      .catch(() => false);
  } catch {
    return Promise.resolve(false);
  }
}

/** Firefox only. Chrome and Edge open the panel again without harm, so nothing has to ask there. */
export async function isFirefoxSidebarOpen(windowId: number): Promise<boolean> {
  if (!isFirefox()) return false;
  try {
    return Boolean(await getFirefoxSidebarAction()?.isOpen?.({ windowId }));
  } catch {
    return false;
  }
}

/** Close the Chrome / Edge side panel of a window from the background. */
export async function closeChromeSidePanel(windowId: number): Promise<void> {
  // `close` exists since Chrome 141; turning the panel off and on again closes it in older versions
  const api = chrome.sidePanel as typeof chrome.sidePanel & {
    close?: (options: { windowId: number }) => Promise<void>;
  };
  try {
    if (api.close) {
      await api.close({ windowId });
    } else {
      await api.setOptions({ enabled: false });
      await api.setOptions({ enabled: true });
    }
  } catch {
    // Already closed
  }
}

/**
 * Toggle (Firefox) or open (Chromium fallback) the native side panel / sidebar.
 * IMPORTANT: Must be called synchronously inside a user-action handler (BEFORE any `await`).
 */
export function toggleNativeSidePanelSync(options?: {
  windowId?: number;
  tabId?: number;
}): Promise<boolean> {
  if (isFirefox()) {
    const api = getFirefoxSidebarAction();
    if (api?.toggle) {
      try {
        return Promise.resolve(api.toggle())
          .then(() => true)
          .catch(() => false);
      } catch {
        return Promise.resolve(false);
      }
    }
    return openNativeSidePanelSync(options);
  }

  return openNativeSidePanelSync(options);
}

/**
 * Close the currently open side panel / sidebar from inside the panel itself.
 * - Firefox: calls `sidebarAction.close()` (must be called synchronously inside click gesture).
 * - Chrome / Edge: calls `window.close()`.
 */
export function closeNativeSidePanelSync(): Promise<boolean> {
  if (isFirefox()) {
    const api = getFirefoxSidebarAction();
    if (api?.close) {
      try {
        return Promise.resolve(api.close())
          .then(() => true)
          .catch(() => false);
      } catch {
        return Promise.resolve(false);
      }
    }
    return Promise.resolve(false);
  }

  try {
    window.close();
    return Promise.resolve(true);
  } catch {
    return Promise.resolve(false);
  }
}
