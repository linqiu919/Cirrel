import type { ToastType } from '../../types';

export type NotifyFn = (type: ToastType, title: string, description?: string) => void;

/**
 * Ask the background Service Worker first; while it is restarting `sendMessage` may reject or
 * resolve `undefined`, so fall back to running the same logic directly in the side panel.
 */
export async function callBackgroundOrLocal<T extends { ok: boolean }>(
  message: { type: string; [key: string]: unknown },
  runLocal: () => Promise<T>,
): Promise<T> {
  let result: T | undefined;
  try {
    result = (await chrome.runtime.sendMessage(message)) as T | undefined;
  } catch {
    result = undefined;
  }
  if (!result || typeof result.ok !== 'boolean') {
    return runLocal();
  }
  return result;
}

export function confirmDiscardPromptDraft(isZh: boolean): boolean {
  return window.confirm(
    isZh
      ? '提示词有未保存的修改，确定放弃修改吗？'
      : 'You have unsaved changes to this prompt. Discard them?',
  );
}

export function confirmDiscardProfileDraft(isZh: boolean): boolean {
  return window.confirm(
    isZh
      ? '当前模型配置有未保存的修改，确定放弃修改吗？'
      : 'You have unsaved changes to this model profile. Discard them?',
  );
}
