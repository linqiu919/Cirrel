export interface SSEMessage {
  event?: string;
  data: string;
}

/**
 * Streamingly parse text/event-stream responses into discrete SSE messages.
 */
export async function* parseSSEStream(
  body: ReadableStream<Uint8Array>,
  signal?: AbortSignal,
): AsyncGenerator<SSEMessage> {
  const reader = body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  try {
    while (true) {
      if (signal?.aborted) {
        await reader.cancel().catch(() => {});
        return;
      }

      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      // Normalize CRLF -> LF
      buffer = buffer.replace(/\r\n/g, '\n');

      let boundary = buffer.indexOf('\n\n');
      while (boundary !== -1) {
        const rawBlock = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        const parsed = parseBlock(rawBlock);
        if (parsed) yield parsed;
        boundary = buffer.indexOf('\n\n');
      }
    }

    buffer += decoder.decode();
    buffer = buffer.replace(/\r\n/g, '\n').trim();
    if (buffer) {
      const parsed = parseBlock(buffer);
      if (parsed) yield parsed;
    }
  } finally {
    reader.releaseLock();
  }
}

function parseBlock(block: string): SSEMessage | null {
  const lines = block.split('\n');
  let event: string | undefined;
  const dataLines: string[] = [];

  for (const line of lines) {
    if (!line || line.startsWith(':')) continue;
    const colonIdx = line.indexOf(':');
    const field = colonIdx === -1 ? line : line.slice(0, colonIdx);
    let value = colonIdx === -1 ? '' : line.slice(colonIdx + 1);
    if (value.startsWith(' ')) value = value.slice(1);

    if (field === 'event') {
      event = value;
    } else if (field === 'data') {
      dataLines.push(value);
    }
  }

  if (dataLines.length === 0) return null;
  return { event, data: dataLines.join('\n') };
}

export function classifyHttpError(
  status: number,
): 'AUTH' | 'BILLING' | 'RATE_LIMIT' | 'MODEL' | 'UNKNOWN' {
  if (status === 401 || status === 403) return 'AUTH';
  if (status === 402) return 'BILLING';
  if (status === 429) return 'RATE_LIMIT';
  if (status === 404) return 'MODEL';
  return 'UNKNOWN';
}

export async function extractErrorMessage(res: Response): Promise<string> {
  const billingHint =
    res.status === 402
      ? '（账户余额不足或单次最大输出 Token 过高，可在设置或微调中调低最大输出）'
      : '';
  const text = await res.text().catch(() => '');
  if (!text) return `HTTP ${res.status} ${res.statusText}${billingHint}`;
  try {
    const json = JSON.parse(text);
    const msg =
      json?.error?.message ||
      json?.message ||
      (typeof json?.error === 'string' ? json.error : undefined);
    if (msg) return `HTTP ${res.status}: ${msg}${billingHint}`;
  } catch {
    // ignore JSON parse failure
  }
  return `HTTP ${res.status}: ${text.slice(0, 260)}${billingHint}`;
}
