import { isFirefox } from './browserEnv';

const ALL_URLS_ORIGIN = '<all_urls>';

/**
 * In Firefox MV3, users can revoke `<all_urls>` host permissions at any time in `about:addons`,
 * and updates do not automatically re-prompt. Chrome/Edge keep host permissions granted on install.
 */
export function shouldCheckHostPermission(): boolean {
  return isFirefox() && typeof chrome !== 'undefined' && Boolean(chrome.permissions?.contains);
}

export async function hasAllUrlsHostPermission(): Promise<boolean> {
  if (!shouldCheckHostPermission()) return true;
  try {
    return await chrome.permissions.contains({ origins: [ALL_URLS_ORIGIN] });
  } catch {
    return true;
  }
}

/**
 * Request `<all_urls>` host permission (must be called directly from a user click handler).
 */
export async function requestAllUrlsHostPermission(): Promise<boolean> {
  if (!shouldCheckHostPermission() || !chrome.permissions?.request) return true;
  try {
    return await chrome.permissions.request({ origins: [ALL_URLS_ORIGIN] });
  } catch {
    return false;
  }
}
