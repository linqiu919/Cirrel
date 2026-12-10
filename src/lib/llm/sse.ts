import { rt } from '../locale';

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
      ? rt(
          '（账户余额不足或单次最大输出 Token 过高，可在设置或微调中调低最大输出）',
          ' (Insufficient credits or Max Output Tokens too high; try lowering Max Output in Settings or Fine-Tune)',
        )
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

export type StreamFinishReason = 'stop' | 'length' | 'content_filter' | 'interrupted';

/**
 * Map provider-specific terminal reasons (OpenAI finish_reason / Responses status, Anthropic stop_reason,
 * Gemini finishReason / blockReason) onto a small common vocabulary. Unknown non-empty values count as 'stop'.
 */
export function normalizeFinishReason(raw: unknown): StreamFinishReason | undefined {
  if (typeof raw !== 'string' || !raw) return undefined;
  const v = raw.toLowerCase();
  if (v === 'length' || v === 'max_tokens' || v === 'max_output_tokens' || v === 'model_context_window_exceeded') {
    return 'length';
  }
  if (
    v === 'content_filter' ||
    v === 'refusal' ||
    v === 'safety' ||
    v === 'recitation' ||
    v === 'blocklist' ||
    v === 'prohibited_content' ||
    v === 'spii' ||
    v === 'image_safety'
  ) {
    return 'content_filter';
  }
  if (v === 'finish_reason_unspecified') return undefined;
  return 'stop';
}

/** Extract an in-band error object some gateways (OpenRouter, Gemini) emit inside a 200 SSE stream. */
export function extractInStreamError(parsed: Record<string, unknown>): string | null {
  const err = parsed.error;
  if (!err) return null;
  if (typeof err === 'string') return err;
  if (typeof err === 'object') {
    const obj = err as { message?: unknown; code?: unknown; status?: unknown };
    if (typeof obj.message === 'string' && obj.message) return obj.message;
    return JSON.stringify(err).slice(0, 260);
  }
  return rt('流式响应出错', 'Streaming response error');
}

/**
 * Detect a 200 response that is not an event stream (e.g. a gateway returning a JSON error body),
 * which would otherwise be parsed as an empty stream and reported as a successful empty answer.
 * Returns an error message, or null when the response looks like a proper SSE stream.
 */
export async function detectNonStreamResponse(res: Response): Promise<string | null> {
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (!contentType.includes('application/json')) return null;
  const text = await res.text().catch(() => '');
  try {
    const json = JSON.parse(text) as Record<string, unknown>;
    const inBand = extractInStreamError(json);
    if (inBand) return inBand;
  } catch {
    // fall through
  }
  return rt(
    `服务端返回了非流式响应：${text.slice(0, 200) || 'empty body'}`,
    `Server returned a non-streaming response: ${text.slice(0, 200) || 'empty body'}`,
  );
}

const IMAGE_UNSUPPORTED_RE =
  /vision|multimodal|multi-modal|(?:does not|doesn't|do not|cannot|can't|not|no)\s+(?:\w+\s+){0,3}support\w*[^.]{0,40}image|image[^.]{0,40}(?:not supported|unsupported|not allowed|not enabled)|unknown variant[^.]{0,40}(?:image_url|input_image)|(?:content|messages\[\d+\])[^.]{0,60}expected a string/i;
const IMAGE_RELATED_RE = /image|inline_?data|mime_?type|media_type/i;

/**
 * Classify a 4xx rejection caused by attached images:
 * - 'unsupported': the model/endpoint cannot take image input at all (safe to remember for this model)
 * - 'invalid': a specific image was rejected (bad format, too large…) — retry without images, but don't cache
 */
export function classifyImageRejection(status: number, message: string): 'unsupported' | 'invalid' | null {
  if (status !== 400 && status !== 415 && status !== 422) return null;
  if (IMAGE_UNSUPPORTED_RE.test(message)) return 'unsupported';
  if (IMAGE_RELATED_RE.test(message)) return 'invalid';
  return null;
}

export function imagesDroppedNotice(reason: 'unsupported' | 'invalid'): string {
  return reason === 'unsupported'
    ? rt('当前模型不支持图片输入，本轮已仅按文本处理', 'This model does not accept images; answered from text only')
    : rt('网页图片被模型拒收（格式或尺寸不符），本轮已仅按文本处理', 'Page images were rejected (format/size); answered from text only');
}
