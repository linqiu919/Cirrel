import { fetchProviderModels, streamLLM, testProviderConnection } from '../src/lib/llm';
import type {
  PageContext,
  ProviderProfile,
  RuntimePortClientMessage,
  RuntimePortServerMessage,
} from '../src/types';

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

async function extractFromTab(tab: chrome.tabs.Tab, maxChars: number): Promise<PageContext> {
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
  // Enable clicking the toolbar icon (and _execute_action shortcut Alt+S) to toggle Side Panel
  chrome.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: true })
    .catch((err) => console.warn('[Zephyr] setPanelBehavior error:', err));

  chrome.runtime.onInstalled.addListener(() => {
    chrome.sidePanel
      .setPanelBehavior({ openPanelOnActionClick: true })
      .catch((err) => console.warn('[Zephyr] setPanelBehavior onInstalled error:', err));
  });

  // Handle secondary command: Alt+Shift+S -> open side panel & trigger immediate summarize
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

    if (message.type === 'ZEPHYR_EXTRACT_ACTIVE_TAB') {
      const maxChars = typeof message.maxChars === 'number' ? message.maxChars : 60000;
      const targetTabId = typeof message.tabId === 'number' ? message.tabId : undefined;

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
        return extractFromTab(tab, maxChars);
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
      chrome.tabs
        .sendMessage(tabId, {
          type: 'ZEPHYR_SCROLL_HIGHLIGHT',
          index,
          snippet,
        })
        .then(() => sendResponse({ ok: true }))
        .catch(() => sendResponse({ ok: false }));
      return true;
    }

    return false;
  });
});
