import type { ChatMessage, LLMProtocol, PageContext } from '../types';
import { INTELLIGENT_UI_SYSTEM_PROMPT } from './iui';

export interface ContextUsageStats {
  usedTokens: number;
  contextWindow: number;
  windowSource: 'custom' | 'inferred';
  ratio: number; // 0..1 clamped
  percent: number; // 0..100+
  source: 'api' | 'estimate';
  pageTokens: number;
  historyTokens: number;
  systemTokens: number;
  draftTokens: number;
  messageCount: number;
}

/**
 * Lightweight CJK-aware token estimator for real-time context feedback before API usage arrives.
 * CJK characters average ~0.65-0.75 tokens/char; ASCII/Latin averages ~0.25 tokens/char.
 */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  let cjk = 0;
  let other = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (
      (code >= 0x4e00 && code <= 0x9fff) ||
      (code >= 0x3040 && code <= 0x30ff) ||
      (code >= 0xac00 && code <= 0xd7af) ||
      (code >= 0x3000 && code <= 0x303f) ||
      (code >= 0xff00 && code <= 0xffef)
    ) {
      cjk++;
    } else {
      other++;
    }
  }
  return Math.ceil(cjk * 0.72 + other * 0.27);
}

/**
 * Infer approximate model context window (tokens) from model ID and protocol.
 */
export function inferModelContextWindow(model: string, protocol: LLMProtocol): number {
  const m = model.trim().toLowerCase();
  const base = m.includes('/') ? m.slice(m.lastIndexOf('/') + 1) : m;

  // Explicit context size hints embedded in model name (e.g. "-1m", "-200k", "-128k", "-32k")
  const explicitM = m.match(/(?:^|[-_/:])(\d+)m(?:$|[-_/:])/);
  if (explicitM) {
    const n = Number(explicitM[1]);
    if (n >= 1 && n <= 10) return n * 1000000;
  }
  const explicitK = m.match(/(?:^|[-_/:])(\d{1,3})k(?:$|[-_/:])/);
  if (explicitK) {
    const n = Number(explicitK[1]);
    if (n >= 4 && n <= 1024) return n * 1024;
  }

  // Google Gemini
  if (base.includes('gemini')) {
    if (base.includes('1.5-pro')) return 2000000;
    return 1048576; // Gemini 1.5 Flash / 2.0 / 2.5 / 3+ / 4+ -> 1M
  }
  if (base.includes('gemma')) return 128000;

  // Anthropic Claude
  if (base.includes('claude')) {
    // Claude 4.5+ / 5+ series expanded context window to 1M
    if (/claude-(?:(?:sonnet|opus|haiku|fable)-(?:4\.[5-9]|[5-9])|[5-9])/.test(base)) {
      return 1000000;
    }
    return 200000;
  }

  // OpenAI
  if (base.includes('gpt-6') || /gpt-5\.[4-9]/.test(base)) return 1050000;
  if (base.includes('gpt-4.1')) return 1047576;
  if (base.includes('gpt-5')) return 400000;
  if (/^(o1|o3|o4)($|[-.])/.test(base)) return 200000;
  if (base.includes('gpt-4o') || base.includes('gpt-4-turbo')) return 128000;
  if (base.includes('gpt-3.5')) return 16385;

  // DeepSeek
  if (/deepseek-(?:v[4-9]|flash)/.test(base)) return 1048576;
  if (base.includes('deepseek')) return 131072;

  // Qwen / Tongyi
  if (m.includes('qwen-long')) return 1000000;
  if (m.includes('qwen') || m.includes('qwq') || m.includes('qvq')) return 131072;

  // Kimi / Moonshot
  if (m.includes('kimi-k2') || m.includes('kimi')) return 262144;
  if (m.includes('moonshot')) return 131072;

  // xAI Grok
  if (m.includes('grok-4')) return 256000;
  if (m.includes('grok')) return 131072;

  // Meta Llama
  if (m.includes('llama-4')) return 1000000;
  if (m.includes('llama')) return 131072;

  // Zhipu GLM / Mistral / MiniMax / Doubao / Hunyuan
  if (m.includes('glm') || m.includes('mistral') || m.includes('minimax') || m.includes('doubao') || m.includes('hunyuan')) {
    return 131072;
  }

  // Protocol-level fallback
  if (protocol === 'gemini') return 1048576;
  if (protocol === 'anthropic') return 200000;
  return 131072;
}

export function formatCompactTokens(tokens: number): string {
  if (tokens >= 1000000) {
    const val = tokens / 1000000;
    return `${val >= 10 ? Math.round(val) : val.toFixed(val % 1 === 0 ? 0 : 1)}M`;
  }
  if (tokens >= 10000) {
    return `${Math.round(tokens / 1000)}k`;
  }
  if (tokens >= 1000) {
    return `${(tokens / 1000).toFixed(1)}k`;
  }
  return String(Math.max(0, Math.round(tokens)));
}

export function formatWindowLabel(tokens: number): string {
  if (tokens >= 1000000) {
    const m = Math.round((tokens / 1000000) * 10) / 10;
    return `${m % 1 === 0 ? m.toFixed(0) : m}M`;
  }
  if (tokens >= 1024 && tokens % 1024 === 0) {
    return `${tokens / 1024}k`;
  }
  return `${Math.round(tokens / 1000)}k`;
}

export function computeContextUsage(params: {
  model: string;
  protocol: LLMProtocol;
  customContextWindow?: number;
  globalSystemPrompt: string;
  intelligentUIEnabled: boolean;
  pageContext: PageContext | null;
  messages: ChatMessage[];
  draftText: string;
}): ContextUsageStats {
  const {
    model,
    protocol,
    customContextWindow,
    globalSystemPrompt,
    intelligentUIEnabled,
    pageContext,
    messages,
    draftText,
  } = params;

  const hasCustomWindow =
    typeof customContextWindow === 'number' && customContextWindow >= 4096;
  const contextWindow = hasCustomWindow
    ? customContextWindow
    : inferModelContextWindow(model, protocol);
  const windowSource: 'custom' | 'inferred' = hasCustomWindow ? 'custom' : 'inferred';
  const systemTokens =
    estimateTokens(globalSystemPrompt) +
    (intelligentUIEnabled ? estimateTokens(INTELLIGENT_UI_SYSTEM_PROMPT) : 0);

  const pageTokens =
    pageContext && !pageContext.restricted && pageContext.content
      ? estimateTokens(pageContext.content)
      : 0;

  const draftTokens = estimateTokens(draftText.trim());

  const validMessages = messages.filter(
    (m) => (m.status === 'done' || m.status === 'streaming' || m.role === 'user') && m.content.trim().length > 0,
  );
  const historyTokens = validMessages.reduce((acc, m) => acc + estimateTokens(m.content) + 6, 0);

  // Check if the latest completed assistant message has authoritative API token usage
  let latestUsageIndex = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    if (msg.role === 'assistant' && msg.usage?.inputTokens && msg.usage.inputTokens > 0) {
      latestUsageIndex = i;
      break;
    }
  }

  let usedTokens: number;
  let source: 'api' | 'estimate';

  if (latestUsageIndex >= 0) {
    const anchor = messages[latestUsageIndex];
    const base = (anchor.usage?.inputTokens || 0) + (anchor.usage?.outputTokens || 0);
    const trailingMessages = messages.slice(latestUsageIndex + 1);
    const trailingTokens = trailingMessages.reduce(
      (acc, m) => acc + estimateTokens(m.content) + 6,
      0,
    );
    usedTokens = base + trailingTokens + draftTokens;
    source = 'api';
  } else {
    usedTokens = systemTokens + pageTokens + historyTokens + draftTokens;
    source = 'estimate';
  }

  const rawRatio = contextWindow > 0 ? usedTokens / contextWindow : 0;
  const ratio = Math.min(1, Math.max(0, rawRatio));
  const percent = rawRatio * 100;

  return {
    usedTokens,
    contextWindow,
    windowSource,
    ratio,
    percent,
    source,
    pageTokens,
    historyTokens,
    systemTokens,
    draftTokens,
    messageCount: validMessages.length,
  };
}
