import { fetchProviderModels, streamLLM, testProviderConnection } from '../src/lib/llm';
import {
  executeExternalWebSearch,
  testWebSearchConnection,
} from '../src/lib/webSearch';
import { preparePageImageAttachments } from '../src/lib/imageFetch';
import {
  extractYouTubeVideo,
  parseYouTubeVideoId,
  type YouTubeMainWorldSnapshot,
} from '../src/lib/extractors/youtube';
import type {
  AppSettings,
  DisplayMode,
  PageContext,
  PageImage,
  ProviderProfile,
  RuntimePortClientMessage,
  RuntimePortServerMessage,
} from '../src/types';

const SETTINGS_STORAGE_KEY = 'zephyr:settings:v1';

async function getStoredDisplayMode(): Promise<DisplayMode> {
  try {
    const raw = await chrome.storage.local.get(SETTINGS_STORAGE_KEY);
    const stored = raw[SETTINGS_STORAGE_KEY] as Partial<AppSettings> | undefined;
    return stored?.displayMode === 'floating' ? 'floating' : 'sidepanel';
  } catch {
    return 'sidepanel';
  }
}

async function syncSidePanelBehavior(mode?: DisplayMode): Promise<void> {
  const resolved = mode ?? (await getStoredDisplayMode());
  await chrome.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: resolved !== 'floating' })
    .catch((err) => console.warn('[Zephyr] setPanelBehavior error:', err));
}

async function sendFloatingMessageToTab(
  tabId: number,
  type: 'ZEPHYR_TOGGLE_FLOATING' | 'ZEPHYR_OPEN_FLOATING' | 'ZEPHYR_CLOSE_FLOATING',
  windowId?: number,
): Promise<{ ok: boolean; open?: boolean; alreadyOpen?: boolean }> {
  const payload = { type, tabId, windowId };
  try {
    const res = (await chrome.tabs.sendMessage(tabId, payload)) as
      | { ok?: boolean; open?: boolean; alreadyOpen?: boolean }
      | undefined;
    if (res && res.ok) {
      return { ok: true, open: res.open, alreadyOpen: res.alreadyOpen };
    }
  } catch {
    // Content script might not be injected yet
  }

  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['content-scripts/content.js'],
    });
    const retry = (await chrome.tabs.sendMessage(tabId, payload)) as
      | { ok?: boolean; open?: boolean; alreadyOpen?: boolean }
      | undefined;
    if (retry && retry.ok) {
      return { ok: true, open: retry.open, alreadyOpen: retry.alreadyOpen };
    }
  } catch {
    // Restricted page (e.g. chrome://, Web Store, PDF viewer)
  }

  return { ok: false };
}

const RESTRICTED_PREFIXES = [
  'chrome://',
  'chrome-extension://',
  'edge://',
  'about:',
  'devtools://',
  'view-source:',
  'https://chromewebstore.google.com',
  'https://chrome.google.com/webstore',
];

function isRestrictedUrl(url?: string): boolean {
  if (!url) return true;
  return RESTRICTED_PREFIXES.some((prefix) => url.startsWith(prefix));
}

/**
 * Runs inside the YouTube tab's MAIN world to read SPA-fresh player metadata
 * and fetch non-WEB InnerTube caption tracks same-origin (so `Origin` is
 * `https://www.youtube.com` instead of `chrome-extension://...`, avoiding 403).
 * Must remain strictly self-contained (no module-scope closures).
 */
async function readYouTubeMainWorldSnapshot(
  targetVideoId: string,
): Promise<YouTubeMainWorldSnapshot> {
  const out: YouTubeMainWorldSnapshot = {};
  try {
    const w = window as unknown as {
      ytInitialPlayerResponse?: {
        videoDetails?: {
          videoId?: string;
          title?: string;
          author?: string;
          lengthSeconds?: string;
          shortDescription?: string;
        };
        captions?: {
          playerCaptionsTracklistRenderer?: {
            captionTracks?: YouTubeMainWorldSnapshot['captionTracks'];
          };
        };
      };
      ytcfg?: { get?: (key: string) => unknown };
    };

    const playerEl = document.getElementById('movie_player') as
      | (HTMLElement & {
          getPlayerResponse?: () => typeof w.ytInitialPlayerResponse;
        })
      | null;

    let playerRes = playerEl?.getPlayerResponse?.();
    if (!playerRes || playerRes?.videoDetails?.videoId !== targetVideoId) {
      if (w.ytInitialPlayerResponse?.videoDetails?.videoId === targetVideoId) {
        playerRes = w.ytInitialPlayerResponse;
      } else {
        playerRes = undefined;
      }
    }

    if (playerRes?.videoDetails) {
      out.videoId = playerRes.videoDetails.videoId;
      out.title = playerRes.videoDetails.title;
      out.author = playerRes.videoDetails.author;
      out.description = playerRes.videoDetails.shortDescription;
      const dur = Number(playerRes.videoDetails.lengthSeconds);
      if (Number.isFinite(dur) && dur > 0) out.durationSec = dur;
    }

    const tracks = playerRes?.captions?.playerCaptionsTracklistRenderer?.captionTracks;
    if (Array.isArray(tracks) && tracks.length > 0) {
      out.captionTracks = tracks;
    }

    const apiKey = w.ytcfg?.get?.('INNERTUBE_API_KEY');
    if (typeof apiKey === 'string' && apiKey) {
      out.apiKey = apiKey;
    }

    // Same-origin InnerTube player fetch (IOS -> ANDROID, keyless & cookie-less)
    // Returns non-PoToken-gated timedtext URLs without triggering extension-Origin 403.
    const host = window.location.hostname.toLowerCase();
    if (host === 'www.youtube.com' || host === 'm.youtube.com' || host === 'youtube.com') {
      const endpoint = `${window.location.origin}/youtubei/v1/player?prettyPrint=false`;
      const clients = [
        {
          clientName: 'IOS',
          clientVersion: '20.10.4',
          deviceModel: 'iPhone16,2',
          osName: 'iOS',
          osVersion: '18.3.0',
        },
        {
          clientName: 'ANDROID',
          clientVersion: '20.10.38',
          androidSdkVersion: 35,
          osName: 'Android',
          osVersion: '15',
        },
      ];

      for (const client of clients) {
        const ctrl = new AbortController();
        const timer = window.setTimeout(() => ctrl.abort(), 8000);
        try {
          const res = await fetch(endpoint, {
            method: 'POST',
            credentials: 'omit',
            signal: ctrl.signal,
            headers: {
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              videoId: targetVideoId,
              context: {
                client: {
                  hl: 'en',
                  gl: 'US',
                  ...client,
                },
              },
            }),
          });
          if (!res.ok) continue;
          const json = (await res.json()) as {
            videoDetails?: {
              videoId?: string;
              title?: string;
              author?: string;
              lengthSeconds?: string;
              shortDescription?: string;
            };
            captions?: {
              playerCaptionsTracklistRenderer?: {
                captionTracks?: YouTubeMainWorldSnapshot['captionTracks'];
              };
            };
          };
          if (json?.videoDetails?.videoId && json.videoDetails.videoId !== targetVideoId) {
            continue;
          }
          if (json?.videoDetails) {
            if (!out.videoId && json.videoDetails.videoId) out.videoId = json.videoDetails.videoId;
            if (!out.title && json.videoDetails.title) out.title = json.videoDetails.title;
            if (!out.author && json.videoDetails.author) out.author = json.videoDetails.author;
            const d = Number(json.videoDetails.lengthSeconds);
            if (!out.durationSec && Number.isFinite(d) && d > 0) out.durationSec = d;
            if (
              json.videoDetails.shortDescription &&
              (!out.description || json.videoDetails.shortDescription.length > out.description.length)
            ) {
              out.description = json.videoDetails.shortDescription;
            }
          }
          const innerTracks = json?.captions?.playerCaptionsTracklistRenderer?.captionTracks;
          if (Array.isArray(innerTracks) && innerTracks.length > 0) {
            out.innertubeCaptionTracks = innerTracks;
            break;
          }
        } catch {
          // Try next client
        } finally {
          window.clearTimeout(timer);
        }
      }
    }

    // Optional fallback: if the user already opened YouTube's transcript panel in DOM
    const segNodes = document.querySelectorAll('ytd-transcript-segment-renderer');
    if (segNodes.length > 0) {
      const cues: NonNullable<YouTubeMainWorldSnapshot['domTranscriptCues']> = [];
      segNodes.forEach((node) => {
        const tsText = node.querySelector('.segment-timestamp')?.textContent?.trim() || '';
        const bodyText = node.querySelector('.segment-text')?.textContent?.trim() || '';
        const parts = tsText.split(':').map((n) => Number(n));
        if (!bodyText || parts.some((n) => !Number.isFinite(n))) return;
        const sec =
          parts.length === 3
            ? parts[0] * 3600 + parts[1] * 60 + parts[2]
            : parts.length === 2
              ? parts[0] * 60 + parts[1]
              : 0;
        cues.push({ start: sec, end: sec + 3, text: bodyText });
      });
      if (cues.length > 0) out.domTranscriptCues = cues;
    }
  } catch {
    // Ignore isolated read errors; InnerTube fallback will still run in background
  }
  return out;
}

async function extractFromTab(
  tab: chrome.tabs.Tab,
  maxChars: number,
  preferredLang?: string,
): Promise<PageContext> {
  const tabId = tab.id ?? -1;
  const url = tab.url || '';
  const title = tab.title || '未命名页面';

  if (tabId < 0 || isRestrictedUrl(url)) {
    return {
      tabId,
      url,
      title,
      favIconUrl: tab.favIconUrl,
      content: '',
      paragraphs: [],
      charCount: 0,
      truncated: false,
      extractedAt: Date.now(),
      restricted: true,
      error: '当前页面为浏览器受限页面，无法自动读取正文，但你仍可直接粘贴文本提问。',
    };
  }

  // Dedicated YouTube transcript pipeline (MAIN-world metadata + background InnerTube extraction)
  const ytVideoId = parseYouTubeVideoId(url);
  if (ytVideoId) {
    let snapshot: YouTubeMainWorldSnapshot | null = null;
    try {
      const results = await chrome.scripting.executeScript({
        target: { tabId },
        world: 'MAIN',
        func: readYouTubeMainWorldSnapshot,
        args: [ytVideoId],
      });
      snapshot = (results?.[0]?.result as YouTubeMainWorldSnapshot | undefined) ?? null;
    } catch {
      snapshot = null;
    }

    try {
      const ytPage = await extractYouTubeVideo({
        url,
        videoId: ytVideoId,
        maxChars,
        tabTitle: title,
        preferredLang,
        snapshot,
      });
      return {
        ...ytPage,
        tabId,
        favIconUrl: tab.favIconUrl,
      };
    } catch {
      // Fall through to generic page content extraction if YouTube pipeline fails unexpectedly
    }
  }

  const sendExtract = async () =>
    chrome.tabs.sendMessage(tabId, {
      type: 'ZEPHYR_EXTRACT_CONTENT',
      maxChars,
    });

  try {
    const response = (await sendExtract()) as Omit<PageContext, 'tabId' | 'favIconUrl'>;
    return {
      ...response,
      tabId,
      favIconUrl: tab.favIconUrl,
    };
  } catch {
    // Content script may not be loaded yet on pre-existing tabs; inject dynamically and retry
    try {
      await chrome.scripting.executeScript({
        target: { tabId },
        files: ['content-scripts/content.js'],
      });
      const response = (await sendExtract()) as Omit<PageContext, 'tabId' | 'favIconUrl'>;
      return {
        ...response,
        tabId,
        favIconUrl: tab.favIconUrl,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        tabId,
        url,
        title,
        favIconUrl: tab.favIconUrl,
        content: '',
        paragraphs: [],
        charCount: 0,
        truncated: false,
        extractedAt: Date.now(),
        restricted: true,
        error: `无法读取当前页面内容：${msg}`,
      };
    }
  }
}

export default defineBackground(() => {
  // Sync toolbar click behavior with user's displayMode ('sidepanel' default vs 'floating' modal)
  syncSidePanelBehavior();

  chrome.runtime.onInstalled.addListener(() => {
    syncSidePanelBehavior();
  });

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'local' || !changes[SETTINGS_STORAGE_KEY]?.newValue) return;
    const next = changes[SETTINGS_STORAGE_KEY].newValue as Partial<AppSettings>;
    syncSidePanelBehavior(next.displayMode === 'floating' ? 'floating' : 'sidepanel');
  });

  // Fires when openPanelOnActionClick is false (floating modal mode)
  chrome.action.onClicked.addListener(async (tab) => {
    if (!tab?.id || !tab.windowId) return;
    if (isRestrictedUrl(tab.url)) {
      chrome.sidePanel
        .open({ windowId: tab.windowId })
        .catch((err) => console.warn('[Zephyr] fallback sidePanel.open failed:', err));
      return;
    }

    const res = await sendFloatingMessageToTab(tab.id, 'ZEPHYR_TOGGLE_FLOATING', tab.windowId);
    if (!res.ok) {
      chrome.sidePanel
        .open({ windowId: tab.windowId })
        .catch((err) => console.warn('[Zephyr] fallback sidePanel.open failed:', err));
    }
  });

  // Handle secondary command: Alt+Shift+Z -> open panel/modal & trigger immediate summarize
  chrome.commands.onCommand.addListener(async (command, tab) => {
    if (command !== 'summarize-current-page') return;
    try {
      let targetTab = tab;
      if (!targetTab?.windowId) {
        const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
        targetTab = active;
      }
      if (!targetTab?.windowId) return;

      await chrome.storage.session?.set({
        'zephyr:pendingCommand': {
          type: 'SUMMARIZE',
          tabId: targetTab.id,
          timestamp: Date.now(),
        },
      });

      const mode = await getStoredDisplayMode();
      if (mode === 'floating' && targetTab.id && !isRestrictedUrl(targetTab.url)) {
        const openRes = await sendFloatingMessageToTab(
          targetTab.id,
          'ZEPHYR_OPEN_FLOATING',
          targetTab.windowId,
        );
        if (openRes.ok) {
          if (openRes.alreadyOpen) {
            chrome.runtime
              .sendMessage({
                type: 'ZEPHYR_COMMAND_SUMMARIZE',
                tabId: targetTab.id,
              })
              .catch(() => {});
          }
          return;
        }
      }

      await chrome.sidePanel.open({ windowId: targetTab.windowId });
      chrome.runtime
        .sendMessage({
          type: 'ZEPHYR_COMMAND_SUMMARIZE',
          tabId: targetTab.id,
        })
        .catch(() => {
          // Side panel might still be mounting; it will consume zephyr:pendingCommand on mount
        });
    } catch (err) {
      console.warn('[Zephyr] summarize command failed:', err);
    }
  });

  // Streaming LLM proxy via long-lived port
  chrome.runtime.onConnect.addListener((port) => {
    if (port.name !== 'zephyr-llm-stream') return;

    const controllers = new Map<string, AbortController>();
    let disconnected = false;

    const safePost = (msg: RuntimePortServerMessage) => {
      if (disconnected) return;
      try {
        port.postMessage(msg);
      } catch {
        disconnected = true;
      }
    };

    port.onDisconnect.addListener(() => {
      disconnected = true;
      for (const ctrl of controllers.values()) {
        ctrl.abort();
      }
      controllers.clear();
    });

    port.onMessage.addListener((msg: RuntimePortClientMessage) => {
      if (msg.type === 'ABORT_STREAM') {
        const ctrl = controllers.get(msg.requestId);
        if (ctrl) {
          ctrl.abort();
          controllers.delete(msg.requestId);
        }
        return;
      }

      if (msg.type === 'STREAM_CHAT') {
        const { payload } = msg;
        const controller = new AbortController();
        controllers.set(payload.requestId, controller);

        streamLLM(
          payload,
          (event) => {
            safePost({
              type: 'STREAM_EVENT',
              requestId: payload.requestId,
              event,
            });
            if (event.type === 'done' || event.type === 'error') {
              controllers.delete(payload.requestId);
            }
          },
          controller.signal,
        ).finally(() => {
          controllers.delete(payload.requestId);
        });
      }
    });
  });

  // Request-response messages
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || typeof message !== 'object') return false;

    if (message.type === 'ZEPHYR_OPEN_FLOATING_NOW') {
      const targetTabId = typeof message.tabId === 'number' ? message.tabId : undefined;
      (async () => {
        let tab: chrome.tabs.Tab | undefined;
        if (targetTabId !== undefined && targetTabId > 0) {
          tab = await chrome.tabs.get(targetTabId).catch(() => undefined);
        }
        if (!tab) {
          const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
          tab = active;
        }
        if (!tab?.id || isRestrictedUrl(tab.url)) {
          return { ok: false, restricted: true };
        }
        await syncSidePanelBehavior('floating');
        const res = await sendFloatingMessageToTab(tab.id, 'ZEPHYR_OPEN_FLOATING', tab.windowId);
        return { ok: res.ok, restricted: !res.ok };
      })()
        .then(sendResponse)
        .catch(() => sendResponse({ ok: false, restricted: true }));
      return true;
    }

    if (message.type === 'ZEPHYR_TEST_CONNECTION') {
      testProviderConnection(message.profile as ProviderProfile)
        .then(sendResponse)
        .catch((err) =>
          sendResponse({
            ok: false,
            latencyMs: 0,
            code: 'UNKNOWN',
            message: err instanceof Error ? err.message : String(err),
          }),
        );
      return true;
    }

    if (message.type === 'ZEPHYR_FETCH_MODELS') {
      fetchProviderModels(message.profile as ProviderProfile)
        .then(sendResponse)
        .catch((err) =>
          sendResponse({
            ok: false,
            models: [],
            message: err instanceof Error ? err.message : String(err),
          }),
        );
      return true;
    }

    if (message.type === 'ZEPHYR_WEB_SEARCH') {
      const engine = message.engine === 'tavily' ? 'tavily' : 'exa';
      const apiKey = typeof message.apiKey === 'string' ? message.apiKey : '';
      const query = typeof message.query === 'string' ? message.query : '';
      const maxResults = typeof message.maxResults === 'number' ? message.maxResults : 5;
      executeExternalWebSearch({ engine, apiKey, query, maxResults })
        .then(sendResponse)
        .catch((err) =>
          sendResponse({
            ok: false,
            engine,
            query,
            sources: [],
            latencyMs: 0,
            message: err instanceof Error ? err.message : String(err),
          }),
        );
      return true;
    }

    if (message.type === 'ZEPHYR_TEST_WEB_SEARCH') {
      const engine = message.engine === 'tavily' ? 'tavily' : 'exa';
      const apiKey = typeof message.apiKey === 'string' ? message.apiKey : '';
      testWebSearchConnection(engine, apiKey)
        .then(sendResponse)
        .catch((err) =>
          sendResponse({
            ok: false,
            latencyMs: 0,
            message: err instanceof Error ? err.message : String(err),
          }),
        );
      return true;
    }

    if (message.type === 'ZEPHYR_FETCH_PAGE_IMAGES') {
      const images = Array.isArray(message.images) ? (message.images as PageImage[]) : [];
      const maxCount = typeof message.maxCount === 'number' ? message.maxCount : 6;
      preparePageImageAttachments(images, maxCount)
        .then((attachments) => sendResponse({ ok: true, attachments }))
        .catch(() => sendResponse({ ok: false, attachments: [] }));
      return true;
    }

    if (message.type === 'ZEPHYR_EXTRACT_ACTIVE_TAB') {
      const maxChars = typeof message.maxChars === 'number' ? message.maxChars : 60000;
      const targetTabId = typeof message.tabId === 'number' ? message.tabId : undefined;
      const preferredLang =
        typeof message.preferredLang === 'string' ? message.preferredLang : undefined;

      (async () => {
        let tab: chrome.tabs.Tab | undefined;
        if (targetTabId !== undefined) {
          tab = await chrome.tabs.get(targetTabId).catch(() => undefined);
        }
        if (!tab) {
          const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
          tab = active;
        }
        if (!tab) {
          return {
            tabId: -1,
            url: '',
            title: '未找到标签页',
            content: '',
            paragraphs: [],
            charCount: 0,
            truncated: false,
            extractedAt: Date.now(),
            restricted: true,
            error: '未检测到活动标签页',
          } satisfies PageContext;
        }
        return extractFromTab(tab, maxChars, preferredLang);
      })()
        .then(sendResponse)
        .catch((err) =>
          sendResponse({
            tabId: -1,
            url: '',
            title: '提取失败',
            content: '',
            paragraphs: [],
            charCount: 0,
            truncated: false,
            extractedAt: Date.now(),
            restricted: true,
            error: err instanceof Error ? err.message : String(err),
          } satisfies PageContext),
        );
      return true;
    }

    if (message.type === 'ZEPHYR_HIGHLIGHT_PARAGRAPH') {
      const tabId = message.tabId as number;
      const index = message.index as number;
      const snippet = message.snippet as string | undefined;
      const seekTime = typeof message.seekTime === 'number' ? message.seekTime : undefined;
      const payload = {
        type: 'ZEPHYR_SCROLL_HIGHLIGHT',
        index,
        snippet,
        seekTime,
      };
      chrome.tabs
        .sendMessage(tabId, payload)
        .then((res) => sendResponse(res ?? { ok: true }))
        .catch(async () => {
          try {
            await chrome.scripting.executeScript({
              target: { tabId },
              files: ['content-scripts/content.js'],
            });
            const retry = await chrome.tabs.sendMessage(tabId, payload);
            sendResponse(retry ?? { ok: true });
          } catch {
            sendResponse({ ok: false });
          }
        });
      return true;
    }

    if (message.type === 'ZEPHYR_SEEK_VIDEO') {
      const tabId = message.tabId as number;
      const seconds = message.seconds as number;
      const payload = {
        type: 'ZEPHYR_SEEK_VIDEO',
        seconds,
      };
      chrome.tabs
        .sendMessage(tabId, payload)
        .then((res) => sendResponse(res ?? { ok: true }))
        .catch(async () => {
          try {
            await chrome.scripting.executeScript({
              target: { tabId },
              files: ['content-scripts/content.js'],
            });
            const retry = await chrome.tabs.sendMessage(tabId, payload);
            sendResponse(retry ?? { ok: true });
          } catch {
            sendResponse({ ok: false });
          }
        });
      return true;
    }

    return false;
  });
});
