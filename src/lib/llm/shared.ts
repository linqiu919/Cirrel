import type { ProviderProfile, StreamEvent, WebSearchSource } from '../../types';

/** DeepSeek detection shared by OpenAI-compatible and Anthropic-compatible adapters (base URL or model id). */
export function isDeepSeekProfile(profile: ProviderProfile): boolean {
  return /deepseek/i.test(profile.baseUrl) || /deepseek/i.test(profile.model);
}

/** Claude 4.7+ / 5+ / Fable / Mythos reject non-default temperature/top_p/top_k on every request. */
export function isClaudeSamplingRestricted(model: string): boolean {
  const m = model.trim().toLowerCase();
  if (!m.includes('claude')) return false;
  return (
    /(?:sonnet|opus|haiku|fable|mythos)[-_](?:4[.-][7-9]|[5-9])/.test(m) ||
    /claude[-_](?:fable|mythos)/.test(m) ||
    /claude[-_](?:4[.-][7-9]|[5-9])/.test(m)
  );
}

/** Map a provider search-result entry (caller has already checked `url`) into a full WebSearchSource. */
export function toWebSearchSource(
  url: string,
  fields: {
    title?: string | null;
    snippet?: string | null;
    siteName?: string | null;
    publishedDate?: string | null;
  },
): WebSearchSource {
  return {
    title: (fields.title || '').trim() || url,
    url,
    snippet: fields.snippet || undefined,
    siteName: fields.siteName || undefined,
    publishedDate: fields.publishedDate || undefined,
  };
}

/**
 * Text emitter that persists across tool rounds: before the first text of a later round it emits a
 * "\n" / "\n\n" separator so answers from consecutive rounds don't run together.
 */
export function createTextEmitter(onEvent: (event: StreamEvent) => void) {
  let emittedInAnyRound = false;
  let emittedInRound = false;
  let lastTail = '';
  let needsSeparator = false;
  return {
    startRound(round: number) {
      emittedInRound = false;
      needsSeparator = round > 0 && emittedInAnyRound && !lastTail.endsWith('\n\n');
    },
    emit(delta: string) {
      if (!delta) return;
      if (needsSeparator) {
        const sep = lastTail.endsWith('\n') ? '\n' : '\n\n';
        onEvent({ type: 'text', delta: sep });
        lastTail = '\n\n';
        needsSeparator = false;
      }
      emittedInRound = true;
      emittedInAnyRound = true;
      lastTail = (lastTail + delta).slice(-4);
      onEvent({ type: 'text', delta });
    },
    get emittedThisRound() {
      return emittedInRound;
    },
  };
}
