import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ThemeMode } from '../../../src/types';
import { FLOATING_EXPANDED_KEY } from '../../../src/lib/storageKeys';

export function useFloatingWindow(settingsOpen: boolean, themeMode: ThemeMode | undefined) {
  const {
    isFloatingMode,
    pinnedTabId,
    initialWindowId,
    floatingToken,
    parentOrigin,
    isUnauthorizedEmbed,
  } = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    const floating = params.get('mode') === 'floating';
    const rawTabId = Number(params.get('tabId'));
    const rawWindowId = Number(params.get('windowId'));
    const token = (params.get('ft') || '').trim();
    const rawParentOrigin = (params.get('parentOrigin') || '').trim();
    let safeParentOrigin: string | null = null;
    if (rawParentOrigin) {
      try {
        const u = new URL(rawParentOrigin);
        if (u.protocol === 'http:' || u.protocol === 'https:') {
          safeParentOrigin = u.origin;
        }
      } catch {
        safeParentOrigin = null;
      }
    }
    let inIframe = false;
    try {
      inIframe = window.top !== window.self;
    } catch {
      inIframe = true;
    }
    return {
      isFloatingMode: floating,
      pinnedTabId: floating && Number.isFinite(rawTabId) && rawTabId > 0 ? rawTabId : undefined,
      initialWindowId:
        floating && Number.isFinite(rawWindowId) && rawWindowId > 0 ? rawWindowId : undefined,
      floatingToken: floating ? token : '',
      parentOrigin: safeParentOrigin,
      // Block arbitrary third-party websites from embedding sidepanel.html without floating mode
      isUnauthorizedEmbed: inIframe && !floating,
    };
  }, []);

  const [embedBlocked, setEmbedBlocked] = useState<boolean>(isUnauthorizedEmbed);
  const currentWindowIdRef = useRef<number | undefined>(initialWindowId);
  const [floatingExpanded, setFloatingExpanded] = useState<boolean>(() => {
    try {
      return new URLSearchParams(window.location.search).get('expanded') === '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (currentWindowIdRef.current) return;
    if (!chrome.windows?.getCurrent) return;
    chrome.windows
      .getCurrent()
      .then((win) => {
        if (typeof win?.id === 'number' && win.id > 0) {
          currentWindowIdRef.current = win.id;
        }
      })
      .catch(() => {});
  }, []);

  const verifyFloatingLaunchToken = useCallback(async (): Promise<boolean> => {
    if (isUnauthorizedEmbed) {
      setEmbedBlocked(true);
      return false;
    }
    if (!isFloatingMode) return true;
    let tokenValid = false;
    if (floatingToken) {
      if (chrome.storage?.session?.get) {
        const tokenKey = `zephyr:ft:${floatingToken}`;
        try {
          const res = await chrome.storage.session.get(tokenKey);
          const record = res?.[tokenKey] as { tabId?: number; createdAt?: number } | undefined;
          if (
            record &&
            typeof record.createdAt === 'number' &&
            Date.now() - record.createdAt < 30000 &&
            (!pinnedTabId || !record.tabId || record.tabId === pinnedTabId)
          ) {
            tokenValid = true;
            await chrome.storage.session.remove(tokenKey).catch(() => {});
          }
        } catch {
          tokenValid = false;
        }
      } else {
        // Firefox web-embedded moz-extension:// iframes run with content-script privileges (Bug 1443253),
        // where chrome.storage.session is unavailable; verify & consume the one-time token via background.
        try {
          const res = (await chrome.runtime.sendMessage({
            type: 'ZEPHYR_VERIFY_FLOATING_TOKEN',
            token: floatingToken,
            tabId: pinnedTabId,
          })) as { ok?: boolean } | undefined;
          tokenValid = Boolean(res?.ok);
        } catch {
          tokenValid = false;
        }
      }
    }
    if (!tokenValid) {
      setEmbedBlocked(true);
      return false;
    }
    return true;
  }, [floatingToken, isFloatingMode, isUnauthorizedEmbed, pinnedTabId]);

  const postToParent = useCallback(
    (payload: Record<string, unknown>) => {
      if (!isFloatingMode || embedBlocked) return;
      try {
        window.parent.postMessage(payload, parentOrigin || '*');
      } catch {
        // ignore
      }
    },
    [embedBlocked, isFloatingMode, parentOrigin],
  );

  const handleCloseFloating = useCallback(() => {
    postToParent({ type: 'ZEPHYR_CLOSE_FLOATING' });
  }, [postToParent]);

  useEffect(() => {
    if (!isFloatingMode || embedBlocked) return;
    let alive = true;
    chrome.storage.local
      .get(FLOATING_EXPANDED_KEY)
      .then((data) => {
        if (!alive) return;
        const stored = Boolean(data?.[FLOATING_EXPANDED_KEY]);
        setFloatingExpanded(stored);
        postToParent({ type: 'ZEPHYR_SET_FLOATING_EXPANDED', expanded: stored });
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [embedBlocked, isFloatingMode, postToParent]);

  // Content script no longer listens to storage changes; push theme updates to the host dialog directly
  useEffect(() => {
    if (!isFloatingMode || embedBlocked || !themeMode) return;
    postToParent({ type: 'ZEPHYR_SET_FLOATING_THEME', themeMode });
  }, [embedBlocked, isFloatingMode, postToParent, themeMode]);

  const handleToggleFloatingExpanded = useCallback(() => {
    if (!isFloatingMode || embedBlocked) return;
    setFloatingExpanded((prev) => {
      const next = !prev;
      chrome.storage.local.set({ [FLOATING_EXPANDED_KEY]: next }).catch(() => {});
      postToParent({ type: 'ZEPHYR_SET_FLOATING_EXPANDED', expanded: next });
      return next;
    });
  }, [embedBlocked, isFloatingMode, postToParent]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (settingsOpen) {
        // SettingsDrawer handles its own Escape (nested layer first, dirty-confirm guard)
        return;
      }
      if (isFloatingMode) {
        handleCloseFloating();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isFloatingMode, settingsOpen, handleCloseFloating]);

  return {
    isFloatingMode,
    pinnedTabId,
    currentWindowIdRef,
    embedBlocked,
    floatingExpanded,
    verifyFloatingLaunchToken,
    handleCloseFloating,
    handleToggleFloatingExpanded,
  };
}
