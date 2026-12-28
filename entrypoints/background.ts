import { isFirefox, isRestrictedUrl } from '../src/lib/browserEnv';
import { fetchFaviconAsDataUrl } from '../src/lib/favicon';
import {
  closeChromeSidePanel,
  isFirefoxSidebarOpen,
  openNativeSidePanelSync,
  readDisplayModeMirrorSync,
  syncSidePanelActionBehavior,
  toggleNativeSidePanelSync,
  writeDisplayModeMirrorSync,
} from '../src/lib/sidePanel';
import { fetchProviderModels, streamLLM, testProviderConnection } from '../src/lib/llm';
import { rt } from '../src/lib/locale';
import { testWebSearchConnection } from '../src/lib/webSearch';
import { preparePageImageAttachments } from '../src/lib/imageFetch';
import { discoverLocalMagpie, probeLocalMagpie } from '../src/lib/magpie';
import { captureVideoStoryboardFrame } from '../src/lib/videoStoryboard';
import {
  extractYouTubeVideo,
  parseYouTubeVideoId,
  type YouTubeMainWorldSnapshot,
} from '../src/lib/extractors/youtube';
import type {
  AppSettings,
  BrowserTabSummary,
  DisplayMode,
  PageContext,
  PageImage,
  ProviderProfile,
  RuntimePortClientMessage,
  RuntimePortServerMessage,
  TabSession,
  VideoMeta,
} from '../src/types';
import { loadSettings, makeSessionKey, saveSession, saveSettings } from '../src/lib/storage';
import { sanitizeHttpUrl } from '../src/lib/webSearchRouting';
import { SETTINGS_KEY } from '../src/lib/storageKeys';
import { isProfileConfigured } from '../src/lib/defaults';
import {
  MAX_SELECTION_CHARS,
  NEARBY_CHARS,
  SELECTION_PORT,
  buildSelectionPrompt,
  type SelectionPortMessage,
} from '../src/lib/selectionPrompts';

const SETTINGS_STORAGE_KEY = SETTINGS_KEY;
let cachedDisplayMode: DisplayMode = readDisplayModeMirrorSync();

async function getStoredDisplayMode(): Promise<DisplayMode> {
  try {
    const raw = await chrome.storage.local.get(SETTINGS_STORAGE_KEY);
    const stored = raw[SETTINGS_STORAGE_KEY] as Partial<AppSettings> | undefined;
    const resolved: DisplayMode = stored?.displayMode === 'floating' ? 'floating' : 'sidepanel';
    cachedDisplayMode = resolved;
    writeDisplayModeMirrorSync(resolved);
    return resolved;
  } catch {
    return cachedDisplayMode;
  }
}

async function syncSidePanelBehavior(mode?: DisplayMode): Promise<void> {
  const resolved = mode ?? (await getStoredDisplayMode());
  cachedDisplayMode = resolved;
  await syncSidePanelActionBehavior(resolved);
}

/**
 * Persist displayMode from the background worker so closing the Firefox sidebar synchronously
 * (required by sidebarAction.close user gesture) never aborts the storage write mid-flight.
 */
async function persistDisplayModeInBackground(mode: DisplayMode): Promise<void> {
  try {
    const current = await loadSettings();
    if (current.displayMode !== mode) {
      await saveSettings({ ...current, displayMode: mode });
    }
  } catch {
    // ignore storage failures
  }
}

async function issueFloatingLaunchToken(tabId: number): Promise<string> {
  const token =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
  try {
    await chrome.storage.session.set({
      [`zephyr:ft:${token}`]: { tabId, createdAt: Date.now() },
    });
  } catch {
    // ignore storage.session failures
  }
  return token;
}

async function sendToTabWithInject<T = unknown>(
  tabId: number,
  payload: Record<string, unknown>,
): Promise<T | undefined> {
  try {
    return (await chrome.tabs.sendMessage(tabId, payload)) as T | undefined;
  } catch {
    // Content script might not be injected yet; inject dynamically and retry once
  }
  await chrome.scripting.executeScript({
    target: { tabId },
    files: ['content-scripts/content.js'],
  });
  return (await chrome.tabs.sendMessage(tabId, payload)) as T | undefined;
}

async function sendFloatingMessageToTab(
  tabId: number,
  type: 'ZEPHYR_TOGGLE_FLOATING' | 'ZEPHYR_OPEN_FLOATING',
  windowId?: number,
): Promise<{ ok: boolean; open?: boolean; alreadyOpen?: boolean }> {
  const floatingToken = await issueFloatingLaunchToken(tabId);
  const payload = { type, tabId, windowId, floatingToken };
  try {
    const res = await sendToTabWithInject<{
      ok?: boolean;
      open?: boolean;
      alreadyOpen?: boolean;
    }>(tabId, payload);
    if (res && res.ok) {
      return { ok: true, open: res.open, alreadyOpen: res.alreadyOpen };
    }
  } catch {
    // Restricted page (e.g. chrome://, Web Store, PDF viewer)
  }
  return { ok: false };
}

/**
 * Runs inside a Discourse tab's MAIN world to jump to a virtualized/unmounted post
 * via Discourse's native SPA router without reloading the page.
 * Must remain strictly self-contained (no module-scope closures).
 */
function jumpToDiscoursePostInMainWorld(
  postNumber: number,
  expectedTopicId?: string,
): { ok: boolean; method?: string } {
  try {
    if (!Number.isSafeInteger(postNumber) || postNumber <= 0) {
      return { ok: false };
    }

    const pathname = window.location.pathname;
    const match = pathname.match(/^(.*\/t\/(?:[^/]+\/)?(\d+))(?:\/\d+)?\/?$/);
    if (!match) {
      return { ok: false };
    }
    if (expectedTopicId && match[2] !== expectedTopicId) {
      return { ok: false };
    }
    const targetPath = `${match[1]}/${postNumber}`;

    // 1. Official Discourse SPA router (`discourse/lib/url` -> `DiscourseURL.routeTo`)
    const req = (window as unknown as { require?: (id: string) => unknown }).require;
    if (typeof req === 'function') {
      try {
        const mod = req('discourse/lib/url') as
          | {
              default?: { routeTo?: (path: string) => void };
              routeTo?: (path: string) => void;
            }
          | null
          | undefined;
        const urlLib = mod?.default ?? mod;
        if (urlLib && typeof urlLib.routeTo === 'function') {
          urlLib.routeTo(targetPath);
          return { ok: true, method: 'routeTo' };
        }
      } catch {
        // Fall through to Ember container / delegated link
      }
    }

    // 2. Fallback: Discourse Ember container topic controller `jumpToPost` action
    try {
      const discourseGlobal = (
        window as unknown as {
          Discourse?: {
            __container__?: {
              lookup?: (name: string) => unknown;
            };
          };
        }
      ).Discourse;
      const container = discourseGlobal?.__container__;
      if (container && typeof container.lookup === 'function') {
        const topicCtrl = container.lookup('controller:topic') as {
          send?: (action: string, ...args: unknown[]) => void;
        } | null;
        if (topicCtrl && typeof topicCtrl.send === 'function') {
          topicCtrl.send('jumpToPost', postNumber);
          return { ok: true, method: 'controller:topic' };
        }
      }
    } catch {
      // Fall through to guarded delegated internal link click
    }

    // 3. Fallback: synthetic internal link click inside #main-outlet (intercepted by Discourse SPA click handler)
    const outlet = document.querySelector('#main-outlet');
    if (outlet) {
      const link = document.createElement('a');
      link.href = targetPath;
      link.style.display = 'none';
      let prevented = false;
      const guard = (e: MouseEvent) => {
        prevented = e.defaultPrevented;
        // Never allow an unhandled synthetic click to trigger a full page reload
        if (!e.defaultPrevented) {
          e.preventDefault();
        }
      };
      window.addEventListener('click', guard, false);
      outlet.appendChild(link);
      try {
        link.click();
      } finally {
        window.removeEventListener('click', guard, false);
        link.remove();
      }
      if (prevented) {
        return { ok: true, method: 'delegated-link' };
      }
    }

    return { ok: false };
  } catch {
    return { ok: false };
  }
}

function extractDiscourseTopicIdFromUrl(rawUrl?: string): string | undefined {
  if (!rawUrl) return undefined;
  try {
    const pathname = new URL(rawUrl).pathname;
    const match = pathname.match(/\/t\/(?:[^/]+\/)?(\d+)(?:\/\d+)?\/?$/);
    return match?.[1];
  } catch {
    return undefined;
  }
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
        storyboards?: {
          playerStoryboardSpecRenderer?: {
            spec?: string;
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
    const spec = playerRes?.storyboards?.playerStoryboardSpecRenderer?.spec;
    if (typeof spec === 'string' && spec) {
      out.storyboardSpec = spec;
    }

    const apiKey = w.ytcfg?.get?.('INNERTUBE_API_KEY');
    if (typeof apiKey === 'string' && apiKey) {
      out.apiKey = apiKey;
    }

    // Same-origin InnerTube player fetch (IOS -> ANDROID, keyless & cookie-less)
    // Returns non-PoToken-gated timedtext URLs without triggering extension-Origin 403.
    const host = window.location.hostname.toLowerCase();
    if (
      host === 'www.youtube.com' ||
      host === 'm.youtube.com' ||
      host === 'music.youtube.com' ||
      host === 'youtube.com'
    ) {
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
            storyboards?: {
              playerStoryboardSpecRenderer?: {
                spec?: string;
              };
            };
            streamingData?: {
              formats?: Array<{ url?: string; mimeType?: string; width?: number; height?: number }>;
              adaptiveFormats?: Array<{ url?: string; mimeType?: string; width?: number; height?: number }>;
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
          const innerSpec = json?.storyboards?.playerStoryboardSpecRenderer?.spec;
          if (!out.storyboardSpec && typeof innerSpec === 'string' && innerSpec) {
            out.storyboardSpec = innerSpec;
          }
          if (!out.hdStreamUrl && json?.streamingData) {
            const allFmts = [
              ...(Array.isArray(json.streamingData.adaptiveFormats)
                ? json.streamingData.adaptiveFormats
                : []),
              ...(Array.isArray(json.streamingData.formats) ? json.streamingData.formats : []),
            ];
            // Pick a direct-URL MP4 video stream (prefer 480p-720p, fallback 360p) for offscreen HD capture
            const mp4Candidates = allFmts
              .filter(
                (f) =>
                  typeof f?.url === 'string' &&
                  f.url.startsWith('https://') &&
                  typeof f?.mimeType === 'string' &&
                  f.mimeType.toLowerCase().includes('video/mp4') &&
                  (f.height || 0) >= 360 &&
                  (f.height || 0) <= 1080,
              )
              .sort((a, b) => {
                const score = (h: number) =>
                  h === 720 ? 0 : h === 480 ? 1 : h === 360 ? 2 : h === 1080 ? 3 : 4;
                return score(a.height || 0) - score(b.height || 0);
              });
            if (mp4Candidates[0]?.url) {
              out.hdStreamUrl = mp4Candidates[0].url;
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

    // Optional fallback: if the user already opened YouTube's transcript panel in DOM.
    // Guard against stale transcript cues left over from a previous video during YouTube SPA navigation.
    const playerVideoMatches =
      playerRes?.videoDetails?.videoId === targetVideoId ||
      (!playerRes?.videoDetails?.videoId && window.location.href.includes(targetVideoId));
    const segNodes = playerVideoMatches
      ? document.querySelectorAll('ytd-transcript-segment-renderer')
      : [];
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

function waitForTabComplete(tabId: number, timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(onUpdated);
      chrome.tabs.onRemoved.removeListener(onRemoved);
      resolve(ok);
    };

    const onUpdated = (updatedId: number, changeInfo: chrome.tabs.OnUpdatedInfo) => {
      if (updatedId === tabId && changeInfo.status === 'complete') {
        finish(true);
      }
    };
    const onRemoved = (removedId: number) => {
      if (removedId === tabId) finish(false);
    };

    const timer = setTimeout(() => finish(false), timeoutMs);
    chrome.tabs.onUpdated.addListener(onUpdated);
    chrome.tabs.onRemoved.addListener(onRemoved);

    // Guard against the tab finishing right before listener registration
    chrome.tabs
      .get(tabId)
      .then((t) => {
        if (!t.discarded && t.status === 'complete') finish(true);
      })
      .catch(() => finish(false));
  });
}

/**
 * Wake a memory-saver discarded tab in the background (works across Chrome, Edge & Firefox
 * without stealing active focus) and wait until its DOM settles enough for extraction.
 */
async function ensureTabAwakeForExtraction(
  tab: chrome.tabs.Tab,
  wakeIfDiscarded: boolean,
): Promise<{ tab: chrome.tabs.Tab; wokeDiscarded: boolean }> {
  if (tab.id === undefined) return { tab, wokeDiscarded: false };
  const tabId = tab.id;
  let wokeDiscarded = false;

  if (tab.discarded && wakeIfDiscarded) {
    wokeDiscarded = true;
    const waitPromise = waitForTabComplete(tabId, 12_000);
    try {
      await chrome.tabs.reload(tabId);
    } catch {
      // Ignore reload failure; waitPromise / subsequent get will reflect current state
    }
    await waitPromise;
    await new Promise((r) => setTimeout(r, 280));
  } else if (!tab.discarded && tab.status === 'loading') {
    await waitForTabComplete(tabId, 6_000);
  }

  const latest = await chrome.tabs.get(tabId).catch(() => tab);
  return { tab: latest, wokeDiscarded };
}

/** Autoplay moves a tab on to the next video, where the timestamps of the old one lead nowhere. */
async function isTabShowing(tabId: number, pageUrl?: string): Promise<boolean> {
  if (!pageUrl) return true;
  const tab = await chrome.tabs.get(tabId).catch(() => undefined);
  return !tab?.url || makeSessionKey(tab.url) === makeSessionKey(pageUrl);
}

async function highlightParagraphInTab(params: {
  tabId: number;
  index: number;
  snippet?: string;
  matchText?: boolean;
  seekTime?: number;
  postNumber?: number;
  postId?: number;
  pageUrl?: string;
}): Promise<{ ok: boolean; superseded?: boolean }> {
  const { tabId, index, snippet, matchText, seekTime, postNumber, postId, pageUrl } = params;
  const expectedTopicId = extractDiscourseTopicIdFromUrl(pageUrl);
  if (seekTime !== undefined && !(await isTabShowing(tabId, pageUrl))) return { ok: false };

  // 1. Fast path: locate directly in currently mounted DOM
  const firstRes = await sendToTabWithInject<{ ok?: boolean }>(tabId, {
    type: 'ZEPHYR_SCROLL_HIGHLIGHT',
    index,
    snippet,
    matchText,
    seekTime,
    postNumber,
    postId,
    expectedTopicId,
  });
  if (firstRes?.ok) {
    return { ok: true };
  }

  // 2. Discourse virtualized post stream: trigger SPA jump to target postNumber in MAIN world,
  //    then wait for the post DOM to mount and flash-highlight it (works across Chrome/Edge/Firefox).
  if (postNumber !== undefined && seekTime === undefined) {
    let jumped = false;
    try {
      const results = await chrome.scripting.executeScript({
        target: { tabId },
        world: 'MAIN',
        func: jumpToDiscoursePostInMainWorld,
        args: [postNumber, expectedTopicId],
      });
      jumped = Boolean((results?.[0]?.result as { ok?: boolean } | undefined)?.ok);
    } catch {
      jumped = false;
    }

    const retryRes = await sendToTabWithInject<{ ok?: boolean; superseded?: boolean }>(tabId, {
      type: 'ZEPHYR_SCROLL_HIGHLIGHT',
      index,
      snippet,
      matchText,
      postNumber,
      postId,
      expectedTopicId,
      waitForDomMs: 4500,
      discourseFallbackJump: !jumped,
    });
    return { ok: Boolean(retryRes?.ok), superseded: Boolean(retryRes?.superseded) };
  }

  return { ok: false };
}

async function extractFromTab(
  tab: chrome.tabs.Tab,
  maxChars: number,
  preferredLang?: string,
): Promise<PageContext> {
  const tabId = tab.id ?? -1;
  const url = tab.url || '';
  const title = tab.title || rt('未命名页面', 'Untitled Page');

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
      error: rt(
        '当前页面为浏览器受限页面，无法自动读取正文，但你仍可直接粘贴文本提问。',
        'This is a restricted browser page. Content cannot be extracted automatically, but you can paste text directly to ask.',
      ),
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
        error: rt(`无法读取当前页面内容：${msg}`, `Unable to read page content: ${msg}`),
      };
    }
  }
}

/**
 * Answers the card shown next to selected text. The page only sends the text and only gets text back:
 * the model settings and API keys stay here.
 */
function serveSelectionPort(port: chrome.runtime.Port) {
  const controller = new AbortController();
  const post = (message: SelectionPortMessage) => {
    if (controller.signal.aborted) return;
    try {
      port.postMessage(message);
    } catch {
      controller.abort();
    }
  };
  // Keeps the worker alive while a slow model is still quiet
  const keepalive = setInterval(() => post({ type: 'PING' }), 20000);
  const stop = () => {
    clearInterval(keepalive);
    controller.abort();
  };
  port.onDisconnect.addListener(stop);

  port.onMessage.addListener(async (message: Record<string, unknown>) => {
    const read = (key: string, max: number) =>
      typeof message?.[key] === 'string' ? (message[key] as string).slice(0, max) : '';
    try {
      const settings = await loadSettings();
      const profile =
        settings.profiles.find((p) => p.id === settings.activeProfileId) || settings.profiles[0];
      if (!isProfileConfigured(profile)) {
        post({
          type: 'error',
          message: rt(
            '还没有可用的模型。打开 Cirrel 面板，在设置里填好模型和 API Key。',
            'No model is set up yet. Open the Cirrel panel and add a model and API key in Settings.',
          ),
        });
        return;
      }
      const prompt = buildSelectionPrompt(
        {
          action: message.action === 'translate' ? 'translate' : 'explain',
          text: read('text', MAX_SELECTION_CHARS),
          before: read('before', NEARBY_CHARS),
          after: read('after', NEARBY_CHARS),
          title: read('title', 200),
        },
        settings.summaryLanguage,
      );
      await streamLLM(
        {
          requestId: `selection-${Date.now()}`,
          profile: { ...profile, thinkingEnabled: false },
          systemPrompt: prompt.system,
          messages: [{ role: 'user', content: prompt.user }],
        },
        (event) => {
          if (event.type === 'text') post({ type: 'text', delta: event.delta });
          else if (event.type === 'error') post({ type: 'error', message: event.message });
          else if (event.type === 'done') post({ type: 'done' });
        },
        controller.signal,
      );
    } catch (err) {
      post({ type: 'error', message: err instanceof Error ? err.message : String(err) });
    } finally {
      clearInterval(keepalive);
    }
  });
}

/** Hand the selection to the panel. `openedPanel` was started before any await, as browsers require. */
async function sendSelectionToPanel(
  type: 'ASK_SELECTION' | 'SUMMARIZE_PART',
  tab: chrome.tabs.Tab,
  text: string,
  openedPanel: Promise<boolean> | null,
): Promise<boolean> {
  if (tab.id === undefined) return false;
  const command = {
    tabId: tab.id,
    windowId: tab.windowId,
    url: tab.url,
    text,
    timestamp: Date.now(),
  };
  // Picked up by a panel that is still opening; one that is already open gets the message below
  await chrome.storage.session?.set({
    'zephyr:pendingCommand': { type, ...command },
  });
  const wantsFloating = (await getStoredDisplayMode()) === 'floating';
  let isPanelOpen = (await openedPanel) ?? false;
  if (isPanelOpen && wantsFloating && !isFirefox()) {
    await closeChromeSidePanel(tab.windowId);
    isPanelOpen = false;
  }
  if (!isPanelOpen && !(await isFirefoxSidebarOpen(tab.windowId))) {
    const res = await sendFloatingMessageToTab(tab.id, 'ZEPHYR_OPEN_FLOATING', tab.windowId);
    if (!res.ok || !res.alreadyOpen) return res.ok;
  }
  chrome.runtime.sendMessage({ type: `ZEPHYR_COMMAND_${type}`, ...command }).catch(() => {});
  return true;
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

  // Fires in floating mode on Chromium, and in BOTH modes on Firefox (which has no setPanelBehavior)
  chrome.action.onClicked.addListener((tab) => {
    if (!tab?.id || !tab.windowId) return;

    if (isFirefox()) {
      // IMPORTANT: Call sidebarAction.toggle() synchronously BEFORE any await to preserve Firefox user gesture.
      if (cachedDisplayMode !== 'floating' || isRestrictedUrl(tab.url)) {
        void toggleNativeSidePanelSync({ windowId: tab.windowId });
        if (!isRestrictedUrl(tab.url)) {
          chrome.tabs.sendMessage(tab.id, { type: 'ZEPHYR_CLOSE_FLOATING' }).catch(() => {});
        }
        return;
      }
      void sendFloatingMessageToTab(tab.id, 'ZEPHYR_TOGGLE_FLOATING', tab.windowId);
      return;
    }

    if (isRestrictedUrl(tab.url)) {
      void openNativeSidePanelSync({ windowId: tab.windowId });
      return;
    }

    void (async () => {
      const res = await sendFloatingMessageToTab(tab.id!, 'ZEPHYR_TOGGLE_FLOATING', tab.windowId);
      if (!res.ok) {
        void openNativeSidePanelSync({ windowId: tab.windowId });
      }
    })();
  });

  // Handle secondary command: Alt+Shift+Z -> open panel/modal & trigger immediate summarize
  chrome.commands.onCommand.addListener((command, tab) => {
    if (command !== 'summarize-current-page') return;

    if (isFirefox()) {
      // IMPORTANT: Open Firefox sidebar synchronously BEFORE any await to preserve the keyboard shortcut user gesture.
      const useSidebar = cachedDisplayMode !== 'floating' || isRestrictedUrl(tab?.url);
      if (useSidebar) {
        void openNativeSidePanelSync({ windowId: tab?.windowId });
        if (tab?.id && !isRestrictedUrl(tab.url)) {
          chrome.tabs.sendMessage(tab.id, { type: 'ZEPHYR_CLOSE_FLOATING' }).catch(() => {});
        }
      }
      // Queue pendingCommand immediately when tab.id is already known to minimize race with sidebar mount
      const earlyPendingPromise = tab?.id
        ? chrome.storage.session?.set({
            'zephyr:pendingCommand': {
              type: 'SUMMARIZE',
              tabId: tab.id,
              timestamp: Date.now(),
            },
          })
        : undefined;

      void (async () => {
        try {
          let targetTab = tab;
          if (!targetTab?.windowId || !targetTab?.id) {
            const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
            targetTab = active;
          }
          if (!targetTab?.windowId) return;

          if (earlyPendingPromise) {
            await earlyPendingPromise.catch(() => {});
          } else {
            await chrome.storage.session?.set({
              'zephyr:pendingCommand': {
                type: 'SUMMARIZE',
                tabId: targetTab.id,
                timestamp: Date.now(),
              },
            });
          }

          if (!useSidebar && targetTab.id && !isRestrictedUrl(targetTab.url)) {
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
                    windowId: targetTab.windowId,
                  })
                  .catch(() => {});
              }
              return;
            }
          }

          chrome.runtime
            .sendMessage({
              type: 'ZEPHYR_COMMAND_SUMMARIZE',
              tabId: targetTab.id,
              windowId: targetTab.windowId,
            })
            .catch(() => {
              // Sidebar might still be mounting; it will consume zephyr:pendingCommand on mount
            });
        } catch (err) {
          console.warn('[Zephyr] summarize command failed:', err);
        }
      })();
      return;
    }

    // IMPORTANT: Chrome and Edge refuse sidePanel.open after any await. The display mode is not known yet
    // when the shortcut has just woken the worker, so a panel opened for floating users is closed again.
    const openedPanel =
      tab?.windowId && (cachedDisplayMode !== 'floating' || isRestrictedUrl(tab.url))
        ? openNativeSidePanelSync({ windowId: tab.windowId })
        : null;

    void (async () => {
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
          if (openedPanel && (await openedPanel)) {
            await closeChromeSidePanel(targetTab.windowId);
          }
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
                  windowId: targetTab.windowId,
                })
                .catch(() => {});
            }
            return;
          }
        }

        await (openedPanel ?? openNativeSidePanelSync({ windowId: targetTab.windowId }));
        chrome.runtime
          .sendMessage({
            type: 'ZEPHYR_COMMAND_SUMMARIZE',
            tabId: targetTab.id,
            windowId: targetTab.windowId,
          })
          .catch(() => {
            // Side panel might still be mounting; it will consume zephyr:pendingCommand on mount
          });
      } catch (err) {
        console.warn('[Zephyr] summarize command failed:', err);
      }
    })();
  });

  // Streaming LLM proxy via long-lived port
  chrome.runtime.onConnect.addListener((port) => {
    if (port.name === SELECTION_PORT) {
      serveSelectionPort(port);
      return;
    }
    if (port.name !== 'zephyr-llm-stream') return;

    const controllers = new Map<string, AbortController>();
    let disconnected = false;
    let keepaliveTimer: ReturnType<typeof setInterval> | null = null;

    const stopKeepalive = () => {
      if (keepaliveTimer !== null) {
        clearInterval(keepaliveTimer);
        keepaliveTimer = null;
      }
    };

    const ensureKeepalive = () => {
      if (keepaliveTimer !== null || disconnected) return;
      keepaliveTimer = setInterval(() => {
        if (disconnected || controllers.size === 0) {
          stopKeepalive();
          return;
        }
        safePost({ type: 'PING' });
      }, 20000);
    };

    const safePost = (msg: RuntimePortServerMessage) => {
      if (disconnected) return;
      try {
        port.postMessage(msg);
      } catch {
        disconnected = true;
        stopKeepalive();
      }
    };

    port.onDisconnect.addListener(() => {
      disconnected = true;
      stopKeepalive();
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
        if (controllers.size === 0) stopKeepalive();
        return;
      }

      if (msg.type === 'STREAM_CHAT') {
        const { payload } = msg;
        const controller = new AbortController();
        controllers.set(payload.requestId, controller);
        ensureKeepalive();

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
              if (controllers.size === 0) stopKeepalive();
            }
          },
          controller.signal,
        ).finally(() => {
          controllers.delete(payload.requestId);
          if (controllers.size === 0) stopKeepalive();
        });
      }
    });
  });

  // Request-response messages
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!message || typeof message !== 'object') return false;
    if (sender.id !== chrome.runtime.id) return false;

    if (message.type === 'ZEPHYR_SET_DISPLAY_MODE') {
      const nextMode: DisplayMode = message.mode === 'floating' ? 'floating' : 'sidepanel';
      cachedDisplayMode = nextMode;
      writeDisplayModeMirrorSync(nextMode);
      (async () => {
        await persistDisplayModeInBackground(nextMode);
        await syncSidePanelActionBehavior(nextMode);
        return { ok: true };
      })()
        .then(sendResponse)
        .catch(() => sendResponse({ ok: false }));
      return true;
    }

    if (message.type === 'ZEPHYR_ASK_SELECTION' || message.type === 'ZEPHYR_SUMMARIZE_PART') {
      const tab = sender.tab;
      const isPart = message.type === 'ZEPHYR_SUMMARIZE_PART';
      const text =
        typeof message.text === 'string' ? message.text.slice(0, MAX_SELECTION_CHARS).trim() : '';
      if (!tab?.id || (!text && !isPart)) return false;
      // IMPORTANT: No await before this line, or the browser no longer sees the click
      const openedPanel =
        cachedDisplayMode === 'floating' ? null : openNativeSidePanelSync({ windowId: tab.windowId });
      sendSelectionToPanel(isPart ? 'SUMMARIZE_PART' : 'ASK_SELECTION', tab, text, openedPanel)
        .then((ok) => sendResponse({ ok }))
        .catch(() => sendResponse({ ok: false }));
      return true;
    }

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
        await persistDisplayModeInBackground('floating');
        await syncSidePanelBehavior('floating');
        if (!tab?.id || isRestrictedUrl(tab.url)) {
          return { ok: false, restricted: true };
        }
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
      const pageOrigin = typeof message.pageOrigin === 'string' ? message.pageOrigin : undefined;
      preparePageImageAttachments(images, maxCount, pageOrigin)
        .then((attachments) => sendResponse({ ok: true, attachments }))
        .catch(() => sendResponse({ ok: false, attachments: [] }));
      return true;
    }

    if (message.type === 'ZEPHYR_SAVE_SESSION') {
      saveSession(message.session as TabSession)
        .catch(() => {})
        .finally(() => sendResponse({ ok: true }));
      return true;
    }

    if (message.type === 'ZEPHYR_EXTRACT_PART' || message.type === 'ZEPHYR_PICK_PART') {
      const { type, tabId, maxChars, step } = message;
      if (typeof tabId !== 'number') return false;
      (async () => {
        const res = await sendToTabWithInject<object>(tabId, { type, maxChars, step });
        if (!res || type === 'ZEPHYR_PICK_PART') return res;
        const tab = await chrome.tabs.get(tabId);
        return { ...res, tabId, favIconUrl: tab.favIconUrl };
      })()
        .then(sendResponse)
        .catch(() => sendResponse(undefined));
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
          // Panels name their window: here "current" is whichever window had focus last
          const [active] = await chrome.tabs.query(
            typeof message.windowId === 'number'
              ? { active: true, windowId: message.windowId }
              : { active: true, currentWindow: true },
          );
          tab = active;
        }
        if (!tab) {
          return {
            tabId: -1,
            url: '',
            title: rt('未找到标签页', 'Tab Not Found'),
            content: '',
            paragraphs: [],
            charCount: 0,
            truncated: false,
            extractedAt: Date.now(),
            restricted: true,
            error: rt('未检测到活动标签页', 'No active tab detected'),
          } satisfies PageContext;
        }
        return extractFromTab(tab, maxChars, preferredLang);
      })()
        .then(sendResponse)
        .catch((err) =>
          sendResponse({
            tabId: -1,
            url: '',
            title: rt('提取失败', 'Extraction Failed'),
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

    if (message.type === 'ZEPHYR_LIST_WINDOW_TABS') {
      const requestedWindowId =
        typeof message.windowId === 'number' && message.windowId > 0
          ? message.windowId
          : sender.tab?.windowId;

      (async () => {
        let tabs: chrome.tabs.Tab[] = [];
        if (requestedWindowId !== undefined) {
          tabs = await chrome.tabs.query({ windowId: requestedWindowId }).catch(() => []);
        }
        if (tabs.length === 0) {
          tabs = await chrome.tabs.query({ currentWindow: true }).catch(() => []);
        }
        if (tabs.length === 0) {
          tabs = await chrome.tabs.query({}).catch(() => []);
        }

        const summaries: BrowserTabSummary[] = [];
        for (const t of tabs) {
          if (t.id === undefined || !t.url || isRestrictedUrl(t.url)) continue;
          summaries.push({
            tabId: t.id,
            windowId: t.windowId,
            url: t.url,
            title: (t.title || t.url).trim(),
            favIconUrl: t.favIconUrl,
            active: Boolean(t.active),
            discarded: Boolean(t.discarded),
            pinned: Boolean(t.pinned),
          });
        }
        return { ok: true, tabs: summaries };
      })()
        .then(sendResponse)
        .catch(() => sendResponse({ ok: false, tabs: [] }));
      return true;
    }

    if (message.type === 'ZEPHYR_EXTRACT_TAB') {
      const targetTabId = typeof message.tabId === 'number' ? message.tabId : -1;
      const maxChars = typeof message.maxChars === 'number' ? message.maxChars : 30000;
      const preferredLang =
        typeof message.preferredLang === 'string' ? message.preferredLang : undefined;
      const wakeIfDiscarded = message.wakeIfDiscarded !== false;

      if (targetTabId < 0) {
        sendResponse({ ok: false, error: rt('无效标签页', 'Invalid tab') });
        return false;
      }

      (async () => {
        const rawTab = await chrome.tabs.get(targetTabId).catch(() => undefined);
        if (!rawTab) {
          return {
            ok: false,
            error: rt('目标标签页已关闭', 'Target tab is no longer open'),
          };
        }
        if (rawTab.discarded && !wakeIfDiscarded) {
          return {
            ok: false,
            discarded: true,
            error: rt('该标签页处于休眠状态', 'Tab is discarded'),
          };
        }
        const { tab: awakeTab, wokeDiscarded } = await ensureTabAwakeForExtraction(
          rawTab,
          wakeIfDiscarded,
        );
        if (awakeTab.discarded) {
          return {
            ok: false,
            discarded: true,
            error: rt('未能唤醒休眠标签页，请点击切换至该标签后重试', 'Could not wake discarded tab'),
          };
        }
        const page = await extractFromTab(awakeTab, maxChars, preferredLang);
        return { ok: !page.restricted, page, wokeDiscarded };
      })()
        .then(sendResponse)
        .catch((err) =>
          sendResponse({
            ok: false,
            error: err instanceof Error ? err.message : String(err),
          }),
        );
      return true;
    }

    if (message.type === 'ZEPHYR_HIGHLIGHT_PARAGRAPH') {
      const tabId = message.tabId as number;
      const index = message.index as number;
      const snippet = typeof message.snippet === 'string' ? message.snippet : undefined;
      const seekTime = typeof message.seekTime === 'number' ? message.seekTime : undefined;
      const postNumber =
        typeof message.postNumber === 'number' &&
        Number.isSafeInteger(message.postNumber) &&
        message.postNumber > 0
          ? message.postNumber
          : undefined;
      const postId =
        typeof message.postId === 'number' &&
        Number.isSafeInteger(message.postId) &&
        message.postId > 0
          ? message.postId
          : undefined;
      const pageUrl = typeof message.pageUrl === 'string' ? message.pageUrl : undefined;

      highlightParagraphInTab({
        tabId,
        index,
        snippet,
        matchText: Boolean(message.matchText),
        seekTime,
        postNumber,
        postId,
        pageUrl,
      })
        .then((res) => sendResponse(res))
        .catch(() => sendResponse({ ok: false }));
      return true;
    }

    if (message.type === 'ZEPHYR_SWITCH_AND_HIGHLIGHT') {
      const rawTabId = typeof message.tabId === 'number' ? message.tabId : -1;
      const pageUrl = typeof message.pageUrl === 'string' ? message.pageUrl : undefined;
      const index = message.index as number;
      const snippet = typeof message.snippet === 'string' ? message.snippet : undefined;
      const seekTime = typeof message.seekTime === 'number' ? message.seekTime : undefined;
      const postNumber =
        typeof message.postNumber === 'number' &&
        Number.isSafeInteger(message.postNumber) &&
        message.postNumber > 0
          ? message.postNumber
          : undefined;
      const postId =
        typeof message.postId === 'number' &&
        Number.isSafeInteger(message.postId) &&
        message.postId > 0
          ? message.postId
          : undefined;

      (async () => {
        const expectedKey = pageUrl ? makeSessionKey(pageUrl) : '';
        let targetTab: chrome.tabs.Tab | undefined;

        if (rawTabId >= 0) {
          const direct = await chrome.tabs.get(rawTabId).catch(() => undefined);
          if (direct && (!expectedKey || (direct.url && makeSessionKey(direct.url) === expectedKey))) {
            targetTab = direct;
          }
        }

        if (!targetTab && expectedKey) {
          const curWinTabs = await chrome.tabs.query({ currentWindow: true }).catch(() => []);
          targetTab = curWinTabs.find((t) => t.url && makeSessionKey(t.url) === expectedKey);
          if (!targetTab) {
            const allTabs = await chrome.tabs.query({}).catch(() => []);
            targetTab = allTabs.find((t) => t.url && makeSessionKey(t.url) === expectedKey);
          }
        }

        if (!targetTab || targetTab.id === undefined) {
          return { ok: false, tabClosed: true };
        }

        const wasDiscarded = Boolean(targetTab.discarded);
        await chrome.tabs.update(targetTab.id, { active: true });
        if (targetTab.windowId !== undefined) {
          await chrome.windows?.update(targetTab.windowId, { focused: true }).catch(() => {});
        }
        if (wasDiscarded || targetTab.status === 'loading') {
          await waitForTabComplete(targetTab.id, 8_000);
          await new Promise((r) => setTimeout(r, 250));
        }

        const res = await highlightParagraphInTab({
          tabId: targetTab.id,
          index,
          snippet,
          seekTime,
          postNumber,
          postId,
          pageUrl: pageUrl || targetTab.url,
        });
        return { ...res, resolvedTabId: targetTab.id };
      })()
        .then(sendResponse)
        .catch(() => sendResponse({ ok: false }));
      return true;
    }

    if (message.type === 'ZEPHYR_PROBE_MAGPIE') {
      const origin = typeof message.origin === 'string' ? message.origin : undefined;
      const apiKey = typeof message.apiKey === 'string' ? message.apiKey : undefined;
      const includeModels = message.includeModels !== false;
      const explicitOnly = Boolean(message.explicitOnly);
      const task =
        explicitOnly && origin
          ? probeLocalMagpie({ origin, apiKey, includeModels })
          : discoverLocalMagpie({ preferredOrigin: origin, apiKey, includeModels });
      task
        .then(sendResponse)
        .catch(() => sendResponse({ ok: false, origin: origin || 'http://127.0.0.1:3425' }));
      return true;
    }

    if (message.type === 'ZEPHYR_PUBLISH_TELEGRAPH') {
      const request = message.request as import('../src/types').TelegraphPublishRequest | undefined;
      if (!request) {
        sendResponse({ ok: false, message: rt('发布参数缺失', 'Missing publish payload') });
        return false;
      }
      import('../src/lib/telegraph')
        .then(({ publishToTelegraph }) => publishToTelegraph(request))
        .then(sendResponse)
        .catch((err) =>
          sendResponse({
            ok: false,
            message: err instanceof Error ? err.message : String(err),
          }),
        );
      return true;
    }

    if (message.type === 'ZEPHYR_FETCH_VIDEO_FRAME') {
      const video = message.video as VideoMeta | undefined;
      const seconds = typeof message.seconds === 'number' ? message.seconds : -1;
      captureVideoStoryboardFrame(video, seconds)
        .then(sendResponse)
        .catch(() => sendResponse({ ok: false }));
      return true;
    }

    if (message.type === 'ZEPHYR_CAPTURE_VIDEO_HD_FRAME') {
      const tabId = message.tabId as number;
      const seconds = message.seconds as number;
      const video = message.video as VideoMeta | undefined;
      sendToTabWithInject(tabId, {
        type: 'ZEPHYR_CAPTURE_VIDEO_HD_FRAME',
        seconds,
        video,
      })
        .then((res) => sendResponse(res ?? { ok: false }))
        .catch(() => sendResponse({ ok: false }));
      return true;
    }

    if (message.type === 'ZEPHYR_VERIFY_FLOATING_TOKEN') {
      const token = typeof message.token === 'string' ? message.token.trim() : '';
      const tabId = typeof message.tabId === 'number' ? message.tabId : undefined;
      if (!token) {
        sendResponse({ ok: false });
        return false;
      }
      const tokenKey = `zephyr:ft:${token}`;
      (async () => {
        const res = await chrome.storage.session?.get(tokenKey);
        const record = res?.[tokenKey] as { tabId?: number; createdAt?: number } | undefined;
        const senderTabId = sender.tab?.id;
        const tabMatches =
          (!tabId || !record?.tabId || record.tabId === tabId) &&
          (!senderTabId || !record?.tabId || record.tabId === senderTabId);
        if (
          record &&
          typeof record.createdAt === 'number' &&
          Date.now() - record.createdAt < 30000 &&
          tabMatches
        ) {
          await chrome.storage.session?.remove(tokenKey).catch(() => {});
          return { ok: true };
        }
        return { ok: false };
      })()
        .then(sendResponse)
        .catch(() => sendResponse({ ok: false }));
      return true;
    }

    if (message.type === 'ZEPHYR_CONSUME_PENDING_COMMAND') {
      const tabId = typeof message.tabId === 'number' ? message.tabId : undefined;
      (async () => {
        const res = await chrome.storage.session?.get('zephyr:pendingCommand');
        const pending = res?.['zephyr:pendingCommand'] as
          | { type?: string; tabId?: number; timestamp?: number }
          | undefined;
        if (
          pending &&
          ['SUMMARIZE', 'ASK_SELECTION', 'SUMMARIZE_PART'].includes(pending.type ?? '') &&
          Date.now() - (pending.timestamp || 0) < 6000 &&
          (!tabId || !pending.tabId || pending.tabId === tabId)
        ) {
          await chrome.storage.session?.remove('zephyr:pendingCommand').catch(() => {});
          return { ok: true, pending };
        }
        return { ok: true, pending: null };
      })()
        .then(sendResponse)
        .catch(() => sendResponse({ ok: false, pending: null }));
      return true;
    }

    if (message.type === 'ZEPHYR_OPEN_URL_TAB') {
      const safeUrl = typeof message.url === 'string' ? sanitizeHttpUrl(message.url) : null;
      if (!safeUrl) {
        sendResponse({ ok: false });
        return false;
      }
      const targetKey = makeSessionKey(safeUrl);
      (async () => {
        const currentWinTabs = await chrome.tabs.query({ currentWindow: true }).catch(() => []);
        let match = currentWinTabs.find((tab) => tab.url && makeSessionKey(tab.url) === targetKey);
        if (!match) {
          const allTabs = await chrome.tabs.query({}).catch(() => []);
          match = allTabs.find((tab) => tab.url && makeSessionKey(tab.url) === targetKey);
        }
        if (match?.id !== undefined) {
          await chrome.tabs.update(match.id, { active: true });
          if (match.windowId !== undefined) {
            await chrome.windows?.update(match.windowId, { focused: true }).catch(() => {});
          }
          return { ok: true, tabId: match.id };
        }
        const created = await chrome.tabs.create({ url: safeUrl, active: true });
        return { ok: true, tabId: created?.id };
      })()
        .then(sendResponse)
        .catch(() => sendResponse({ ok: false }));
      return true;
    }

    if (message.type === 'ZEPHYR_FETCH_FAVICON') {
      const url = typeof message.url === 'string' ? message.url : '';
      fetchFaviconAsDataUrl(url)
        .then((dataUrl) => sendResponse({ ok: Boolean(dataUrl), dataUrl }))
        .catch(() => sendResponse({ ok: false }));
      return true;
    }

    if (message.type === 'ZEPHYR_SEEK_VIDEO') {
      const tabId = message.tabId as number;
      const seconds = message.seconds as number;
      const captureHd = Boolean(message.captureHd);
      const pageUrl = typeof message.pageUrl === 'string' ? message.pageUrl : undefined;
      isTabShowing(tabId, pageUrl)
        .then((isSameVideo) =>
          isSameVideo
            ? sendToTabWithInject(tabId, { type: 'ZEPHYR_SEEK_VIDEO', seconds, captureHd })
            : { ok: false },
        )
        .then((res) => sendResponse(res ?? { ok: true }))
        .catch(() => sendResponse({ ok: false }));
      return true;
    }

    return false;
  });
});
