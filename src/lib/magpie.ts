import type {
  FetchedModelItem,
  LLMProtocol,
  MagpieProbeResult,
  ProviderProfile,
} from '../types';
import { DEFAULT_MAX_OUTPUT_TOKENS, isLocalEndpoint } from './defaults';
import { resolveModelSwitchPatch } from './modelSpecs';
import { MAGPIE_ORIGIN_KEY, isExtensionContext } from './storageKeys';

export const MAGPIE_LOCAL_PROFILE_ID = 'profile-magpie-local';
export const MAGPIE_DEFAULT_PORT = 3425;
export const MAGPIE_DEFAULT_ORIGIN = `http://127.0.0.1:${MAGPIE_DEFAULT_PORT}`;
/** Attribution token recommended by Magpie so local calls appear under "cirrel" in Usage/Requests */
export const MAGPIE_ATTRIBUTION_KEY = 'magpie-cirrel';

/** Common fallback ports users pick when 3425 conflicts (strictly verified via GET /api/hello) */
const MAGPIE_FALLBACK_PORTS = [3426, 3427, 3428, 3429, 3430, 13425, 23425, 34250] as const;

export function isMagpieProfile(
  profile: Pick<ProviderProfile, 'id' | 'baseUrl' | 'providerKind'>,
): boolean {
  if (profile.providerKind === 'magpie' || profile.id === MAGPIE_LOCAL_PROFILE_ID) return true;
  try {
    const u = new URL(profile.baseUrl.trim());
    const host = u.hostname.toLowerCase();
    const isLoopback = host === '127.0.0.1' || host === 'localhost';
    return isLoopback && u.port === String(MAGPIE_DEFAULT_PORT);
  } catch {
    return false;
  }
}

/**
 * Resolve the effective API key sent on requests:
 * - Any explicit user key always wins (remote gateway key or normal provider key).
 * - For a keyless local Magpie gateway, automatically send `magpie-cirrel` for Usage attribution.
 */
export function resolveEffectiveApiKey(
  profile: Pick<ProviderProfile, 'id' | 'baseUrl' | 'apiKey' | 'providerKind'>,
): string {
  const trimmed = profile.apiKey.trim();
  if (trimmed) return trimmed;
  if (isMagpieProfile(profile) && isLocalEndpoint(profile.baseUrl)) {
    return MAGPIE_ATTRIBUTION_KEY;
  }
  return '';
}

/**
 * Normalize user input like "8765", "127.0.0.1:8765", "localhost:8765/v1", or a full URL
 * into a clean `http(s)://host:port` origin.
 */
export function normalizeMagpieOriginInput(rawInput: string): string | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return MAGPIE_DEFAULT_ORIGIN;
  if (/^\d{2,5}$/.test(trimmed)) {
    const port = Number(trimmed);
    if (port < 1 || port > 65535) return null;
    return `http://127.0.0.1:${port}`;
  }
  try {
    const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
    const u = new URL(withScheme);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    const host = u.hostname.toLowerCase();
    // Reject single-word typos like "abc" unless it's localhost, IPv6 literal, or dotted host/IP
    if (!host || (host !== 'localhost' && !host.includes('.') && !host.includes(':'))) {
      return null;
    }
    return u.origin;
  } catch {
    return null;
  }
}

export function extractMagpieOrigin(baseUrl?: string): string {
  const raw = (baseUrl || '').trim();
  if (!raw) return MAGPIE_DEFAULT_ORIGIN;
  return normalizeMagpieOriginInput(raw) || MAGPIE_DEFAULT_ORIGIN;
}

export function getMagpieBaseUrl(origin: string, protocol: LLMProtocol): string {
  const normalized = extractMagpieOrigin(origin).replace(/\/+$/, '');
  return protocol === 'openai' ? `${normalized}/v1` : normalized;
}

async function loadRememberedMagpieOrigin(): Promise<string | null> {
  if (!isExtensionContext()) return null;
  try {
    const raw = await chrome.storage?.local?.get(MAGPIE_ORIGIN_KEY);
    const val = raw?.[MAGPIE_ORIGIN_KEY];
    return typeof val === 'string' && val.trim() ? extractMagpieOrigin(val) : null;
  } catch {
    return null;
  }
}

export async function rememberMagpieOrigin(origin: string): Promise<void> {
  if (!isExtensionContext()) return;
  try {
    await chrome.storage?.local?.set({ [MAGPIE_ORIGIN_KEY]: extractMagpieOrigin(origin) });
  } catch {
    // ignore storage write failures
  }
}

function parseMagpieModelsList(json: unknown): FetchedModelItem[] {
  if (!json || typeof json !== 'object') return [];
  const record = json as {
    data?: Array<{
      id?: string;
      name?: string;
      display_name?: string;
      context_length?: number;
      context_window?: number;
      max_context_length?: number;
      max_output_tokens?: number;
      max_completion_tokens?: number;
    }>;
  };
  const rawList = Array.isArray(record.data) ? record.data : [];
  const pickPositive = (min: number, ...vals: Array<number | undefined>): number | undefined => {
    for (const v of vals) {
      if (typeof v === 'number' && Number.isFinite(v) && v >= min) {
        return Math.round(v);
      }
    }
    return undefined;
  };

  const seen = new Set<string>();
  const models: FetchedModelItem[] = [];
  for (const item of rawList) {
    const id = (item?.id || item?.name || '').trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const displayName = typeof item.display_name === 'string' ? item.display_name.trim() : '';
    const label = displayName && displayName !== id ? displayName : undefined;
    const contextWindow = pickPositive(
      4096,
      item.context_window,
      item.context_length,
      item.max_context_length,
    );
    const maxOutputTokens = pickPositive(
      256,
      item.max_output_tokens,
      item.max_completion_tokens,
    );
    models.push({
      id,
      ...(label ? { label } : {}),
      ...(contextWindow ? { contextWindow } : {}),
      ...(maxOutputTokens ? { maxOutputTokens } : {}),
    });
  }
  return models.sort((a, b) => a.id.localeCompare(b.id));
}

export function buildMagpieProfile(opts?: {
  origin?: string;
  protocol?: LLMProtocol;
  models?: FetchedModelItem[];
  apiKey?: string;
  existing?: ProviderProfile;
}): ProviderProfile {
  const existing = opts?.existing;
  const protocol: LLMProtocol = opts?.protocol ?? existing?.protocol ?? 'openai';
  const origin = extractMagpieOrigin(opts?.origin ?? existing?.baseUrl ?? MAGPIE_DEFAULT_ORIGIN);
  const models = opts?.models ?? existing?.availableModels ?? [];
  const currentModel = existing?.model?.trim() || '';
  const keptModel =
    currentModel && (models.length === 0 || models.some((m) => m.id === currentModel))
      ? currentModel
      : models[0]?.id || '';

  const base: ProviderProfile = {
    id: existing?.id || MAGPIE_LOCAL_PROFILE_ID,
    name: existing?.name || 'Magpie',
    providerKind: 'magpie',
    protocol,
    openaiApiMode: existing?.openaiApiMode,
    baseUrl: getMagpieBaseUrl(origin, protocol),
    apiKey: opts?.apiKey !== undefined ? opts.apiKey : (existing?.apiKey ?? ''),
    model: keptModel,
    temperature: existing?.temperature ?? 0.3,
    maxTokens: existing?.maxTokens ?? DEFAULT_MAX_OUTPUT_TOKENS,
    contextWindow: existing?.contextWindow,
    thinkingEnabled: existing?.thinkingEnabled ?? false,
    thinkingBudget: existing?.thinkingBudget,
    availableModels: models,
  };

  if (keptModel && (!existing || keptModel !== currentModel)) {
    const patch = resolveModelSwitchPatch(base, keptModel, models);
    return { ...base, ...patch };
  }
  return base;
}

async function fetchMagpieModelsForOrigin(
  origin: string,
  apiKey?: string,
): Promise<FetchedModelItem[]> {
  const modelsCtrl = new AbortController();
  const modelsTimer = setTimeout(() => modelsCtrl.abort(), 2500);
  try {
    const authKey = (apiKey || '').trim() || (isLocalEndpoint(origin) ? MAGPIE_ATTRIBUTION_KEY : '');
    const headers: Record<string, string> = {};
    if (authKey) {
      headers.Authorization = `Bearer ${authKey}`;
    }
    const res = await fetch(`${origin}/v1/models`, {
      method: 'GET',
      headers,
      signal: modelsCtrl.signal,
    });
    if (!res.ok) return [];
    return parseMagpieModelsList(await res.json());
  } catch {
    return [];
  } finally {
    clearTimeout(modelsTimer);
  }
}

type HelloHit = { ok: true; origin: string; version?: string };
type HelloOutcome = HelloHit | { ok: false; origin: string; message?: string };

async function probeMagpieHello(
  origin: string,
  timeoutMs: number,
  externalSignal?: AbortSignal,
): Promise<HelloOutcome> {
  const ctrl = new AbortController();
  const onAbort = () => ctrl.abort();
  externalSignal?.addEventListener('abort', onAbort, { once: true });
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${origin}/api/hello`, {
      method: 'GET',
      signal: ctrl.signal,
    });
    if (!res.ok) {
      return { ok: false, origin, message: `HTTP ${res.status}` };
    }
    const json = (await res.json()) as { name?: string; version?: string };
    if (json?.name !== 'magpie') {
      return { ok: false, origin, message: 'Not a Magpie gateway' };
    }
    const version =
      typeof json.version === 'string' && json.version.trim() ? json.version.trim() : undefined;
    return { ok: true, origin, version };
  } catch (err) {
    return {
      ok: false,
      origin,
      message: err instanceof Error ? err.message : String(err),
    };
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener('abort', onAbort);
  }
}

/**
 * Race a batch of candidate origins and resolve immediately on the first verified Magpie hit,
 * aborting all remaining slow/hung sockets right away instead of waiting for the slowest timeout.
 */
async function raceFirstMagpieHello(
  origins: string[],
  timeoutMs: number,
): Promise<HelloHit | undefined> {
  if (origins.length === 0) return undefined;
  const batchCtrl = new AbortController();

  return new Promise<HelloHit | undefined>((resolve) => {
    let settled = false;
    let remaining = origins.length;

    for (const origin of origins) {
      probeMagpieHello(origin, timeoutMs, batchCtrl.signal).then((outcome) => {
        if (settled) return;
        if (outcome.ok) {
          settled = true;
          batchCtrl.abort();
          resolve(outcome);
          return;
        }
        remaining--;
        if (remaining === 0) {
          settled = true;
          resolve(undefined);
        }
      });
    }
  });
}

/**
 * Probe a specific Magpie origin via `GET /api/hello`, optionally fetching `/v1/models`.
 */
export async function probeLocalMagpie(opts?: {
  origin?: string;
  apiKey?: string;
  includeModels?: boolean;
  timeoutMs?: number;
}): Promise<MagpieProbeResult> {
  const origin = extractMagpieOrigin(opts?.origin || MAGPIE_DEFAULT_ORIGIN);
  const timeoutMs = opts?.timeoutMs ?? 900;
  const includeModels = opts?.includeModels ?? true;

  const hello = await probeMagpieHello(origin, timeoutMs);
  if (!hello.ok) {
    return hello;
  }

  void rememberMagpieOrigin(origin);

  if (!includeModels) {
    return { ok: true, origin, version: hello.version };
  }

  const models = await fetchMagpieModelsForOrigin(origin, opts?.apiKey);
  return {
    ok: true,
    origin,
    version: hello.version,
    modelCount: models.length,
    models,
  };
}

/**
 * Auto-discover local Magpie across:
 * 1) explicit preferredOrigin + previously remembered custom origin + default port 3425 (fast race)
 * 2) common adjacent fallback ports (3426-3430, 13425, 23425, 34250), each strictly verified via /api/hello
 */
export async function discoverLocalMagpie(opts?: {
  preferredOrigin?: string;
  apiKey?: string;
  includeModels?: boolean;
}): Promise<MagpieProbeResult> {
  const includeModels = opts?.includeModels ?? true;
  const remembered = await loadRememberedMagpieOrigin();

  const primarySet = new Set<string>();
  if (opts?.preferredOrigin) primarySet.add(extractMagpieOrigin(opts.preferredOrigin));
  if (remembered) primarySet.add(remembered);
  primarySet.add(MAGPIE_DEFAULT_ORIGIN);

  const primaryCandidates = Array.from(primarySet);
  let matched = await raceFirstMagpieHello(primaryCandidates, 800);

  if (!matched) {
    const fallbackCandidates = MAGPIE_FALLBACK_PORTS.map((port) => `http://127.0.0.1:${port}`).filter(
      (o) => !primarySet.has(o),
    );
    matched = await raceFirstMagpieHello(fallbackCandidates, 450);
  }

  if (!matched) {
    return {
      ok: false,
      origin: primaryCandidates[0] || MAGPIE_DEFAULT_ORIGIN,
    };
  }

  void rememberMagpieOrigin(matched.origin);
  if (!includeModels) {
    return { ok: true, origin: matched.origin, version: matched.version };
  }
  const models = await fetchMagpieModelsForOrigin(matched.origin, opts?.apiKey);
  return {
    ok: true,
    origin: matched.origin,
    version: matched.version,
    modelCount: models.length,
    models,
  };
}
