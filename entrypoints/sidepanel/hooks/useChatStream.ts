import { useCallback, useEffect, useRef, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import type {
  ChatMessage,
  RuntimePortClientMessage,
  RuntimePortServerMessage,
  StreamEvent,
} from '../../../src/types';
import { applyStreamEvent, markStreamAborted, markStreamFailed } from '../chatState';

/** Text arrives far more often than the screen needs to change */
const FLUSH_INTERVAL_MS = 50;

type StreamPayload = Extract<RuntimePortClientMessage, { type: 'STREAM_CHAT' }>['payload'];

/**
 * Owns the long-lived `zephyr-llm-stream` port to the background service worker:
 * routes stream events of the active request into the assistant message, handles abort and
 * unexpected disconnects. Terminal state changes call `requestPersist()` (persistence happens
 * outside of state updaters, so StrictMode double-invocation can't double-write).
 */
export function useChatStream(opts: {
  setMessages: Dispatch<SetStateAction<ChatMessage[]>>;
  requestPersist: () => void;
  isZhRef: MutableRefObject<boolean>;
}) {
  const { setMessages, requestPersist, isZhRef } = opts;
  const portRef = useRef<chrome.runtime.Port | null>(null);
  const activeRequestIdRef = useRef<string | null>(null);
  const activeAssistantIdRef = useRef<string | null>(null);

  const updateMessage = useCallback(
    (id: string, fn: (m: ChatMessage) => ChatMessage, persist: boolean) => {
      setMessages((prev) => prev.map((m) => (m.id === id ? fn(m) : m)));
      if (persist) requestPersist();
    },
    [requestPersist, setMessages],
  );

  /** Events of the active request that are not on screen yet */
  const queueRef = useRef<StreamEvent[]>([]);
  const flushTimerRef = useRef<number | undefined>(undefined);

  const flushEvents = useCallback(
    (assistantId: string, persist = false) => {
      window.clearTimeout(flushTimerRef.current);
      flushTimerRef.current = undefined;
      const events = queueRef.current;
      if (events.length === 0) return;
      queueRef.current = [];
      const isZh = isZhRef.current;
      updateMessage(
        assistantId,
        (m) => events.reduce((acc, event) => applyStreamEvent(acc, event, isZh), m),
        persist,
      );
    },
    [isZhRef, updateMessage],
  );

  const ensurePort = useCallback((): chrome.runtime.Port => {
    if (portRef.current) return portRef.current;
    const port = chrome.runtime.connect({ name: 'zephyr-llm-stream' });

    port.onMessage.addListener((msg: RuntimePortServerMessage) => {
      if (msg.type !== 'STREAM_EVENT') return;
      if (msg.requestId !== activeRequestIdRef.current) return;
      const assistantId = activeAssistantIdRef.current;
      if (!assistantId) return;

      const { event } = msg;
      const terminal = event.type === 'done' || event.type === 'error';
      if (terminal) {
        activeRequestIdRef.current = null;
        activeAssistantIdRef.current = null;
      }
      queueRef.current.push(event);
      if (terminal) {
        flushEvents(assistantId, true);
      } else if (flushTimerRef.current === undefined) {
        // Not requestAnimationFrame: it stops while the panel is hidden
        flushTimerRef.current = window.setTimeout(() => flushEvents(assistantId), FLUSH_INTERVAL_MS);
      }
    });

    port.onDisconnect.addListener(() => {
      portRef.current = null;
      const interruptedReqId = activeRequestIdRef.current;
      const interruptedAssistantId = activeAssistantIdRef.current;
      if (!interruptedReqId || !interruptedAssistantId) return;
      flushEvents(interruptedAssistantId);
      activeRequestIdRef.current = null;
      activeAssistantIdRef.current = null;
      const disconnectMsg = isZhRef.current
        ? '后台服务连接意外中断，请点击重试'
        : 'Background connection was interrupted. Please retry.';
      updateMessage(interruptedAssistantId, (m) => markStreamFailed(m, disconnectMsg), true);
    });

    portRef.current = port;
    return port;
  }, [flushEvents, isZhRef, updateMessage]);

  useEffect(() => {
    return () => {
      window.clearTimeout(flushTimerRef.current);
      portRef.current?.disconnect();
      portRef.current = null;
    };
  }, []);

  const abortActiveStream = useCallback((opts?: { skipPersist?: boolean }) => {
    const reqId = activeRequestIdRef.current;
    const assistantId = activeAssistantIdRef.current;
    if (!reqId) return;
    if (assistantId) flushEvents(assistantId);
    activeRequestIdRef.current = null;
    activeAssistantIdRef.current = null;
    try {
      const msg: RuntimePortClientMessage = { type: 'ABORT_STREAM', requestId: reqId };
      portRef.current?.postMessage(msg);
    } catch {
      // ignore
    }
    if (assistantId) {
      updateMessage(assistantId, markStreamAborted, !opts?.skipPersist);
    }
  }, [flushEvents, updateMessage]);

  /** Mark a request as the active one (events for any other request id are ignored). */
  const beginRequest = useCallback((requestId: string, assistantId: string) => {
    activeRequestIdRef.current = requestId;
    activeAssistantIdRef.current = assistantId;
  }, []);

  const isRequestActive = useCallback(
    (requestId: string) => activeRequestIdRef.current === requestId,
    [],
  );

  /** Send the request over the port; on failure the assistant message is marked as errored. */
  const sendStreamRequest = useCallback(
    (payload: StreamPayload, assistantId: string) => {
      try {
        const portMsg: RuntimePortClientMessage = { type: 'STREAM_CHAT', payload };
        ensurePort().postMessage(portMsg);
      } catch (err) {
        portRef.current = null;
        activeRequestIdRef.current = null;
        activeAssistantIdRef.current = null;
        const sendErr =
          err instanceof Error && err.message
            ? err.message
            : isZhRef.current
              ? '无法连接到后台流式服务，请重试'
              : 'Failed to reach background stream service. Please retry.';
        updateMessage(assistantId, (m) => markStreamFailed(m, sendErr), true);
      }
    },
    [ensurePort, isZhRef, updateMessage],
  );

  const hasActiveRequest = useCallback(() => Boolean(activeRequestIdRef.current), []);

  return {
    abortActiveStream,
    beginRequest,
    isRequestActive,
    hasActiveRequest,
    sendStreamRequest,
  };
}
