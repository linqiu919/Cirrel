import type {
  ConnectionTestResult,
  FetchModelsResult,
  LLMRequestPayload,
  ProviderProfile,
  StreamEvent,
} from '../../types';
import { fetchAnthropicModels, streamAnthropic, testAnthropic } from './anthropic';
import { fetchGeminiModels, streamGemini, testGemini } from './gemini';
import { fetchOpenAIModels, streamOpenAI, testOpenAI } from './openai';
import { classifyHttpError, extractErrorMessage } from './sse';
import { rt } from '../locale';
import { extractMagpieOrigin, isMagpieProfile } from '../magpie';

function formatNetworkFailureMessage(profile: ProviderProfile, rawMessage: string): string {
  if (isMagpieProfile(profile)) {
    const origin = extractMagpieOrigin(profile.baseUrl);
    return rt(
      `无法连接本地 Magpie 网关（${origin}），请确认 Magpie 已启动`,
      `Could not reach local Magpie gateway (${origin}). Make sure Magpie is running.`,
    );
  }
  return (
    rawMessage ||
    rt(
      '网络请求失败，请检查 Base URL 或代理配置',
      'Network request failed. Check Base URL or proxy settings.',
    )
  );
}

export async function streamLLM(
  payload: LLMRequestPayload,
  onEvent: (event: StreamEvent) => void,
  signal: AbortSignal,
): Promise<void> {
  try {
    switch (payload.profile.protocol) {
      case 'openai':
        await streamOpenAI(payload, onEvent, signal);
        break;
      case 'anthropic':
        await streamAnthropic(payload, onEvent, signal);
        break;
      case 'gemini':
        await streamGemini(payload, onEvent, signal);
        break;
      default:
        onEvent({ type: 'error', code: 'UNKNOWN', message: rt('不支持的协议类型', 'Unsupported protocol') });
    }
  } catch (err) {
    if (signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
      onEvent({ type: 'error', code: 'ABORTED', message: rt('已中止生成', 'Generation aborted') });
      return;
    }
    const msg = err instanceof Error ? err.message : String(err);
    onEvent({
      type: 'error',
      code: 'NETWORK',
      message: formatNetworkFailureMessage(payload.profile, msg),
    });
  }
}

export async function testProviderConnection(
  profile: ProviderProfile,
): Promise<ConnectionTestResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  const start = performance.now();

  try {
    let res: Response;
    switch (profile.protocol) {
      case 'openai':
        res = await testOpenAI(profile, controller.signal);
        break;
      case 'anthropic':
        res = await testAnthropic(profile, controller.signal);
        break;
      case 'gemini':
        res = await testGemini(profile, controller.signal);
        break;
      default:
        return { ok: false, latencyMs: 0, message: rt('未知协议', 'Unknown protocol'), code: 'UNKNOWN' };
    }

    const latencyMs = Math.round(performance.now() - start);
    if (res.ok) {
      return {
        ok: true,
        latencyMs,
        message: rt(`连接成功 (${latencyMs}ms)`, `Connected (${latencyMs}ms)`),
      };
    }

    const message = await extractErrorMessage(res);
    return {
      ok: false,
      latencyMs,
      code: classifyHttpError(res.status),
      message,
    };
  } catch (err) {
    const latencyMs = Math.round(performance.now() - start);
    if (controller.signal.aborted) {
      return { ok: false, latencyMs, code: 'NETWORK', message: rt('连接超时 (15s)', 'Connection timed out (15s)') };
    }
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      latencyMs,
      code: 'NETWORK',
      message: formatNetworkFailureMessage(profile, msg),
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchProviderModels(
  profile: ProviderProfile,
): Promise<FetchModelsResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);

  try {
    let models;
    switch (profile.protocol) {
      case 'openai':
        models = await fetchOpenAIModels(profile, controller.signal);
        break;
      case 'anthropic':
        models = await fetchAnthropicModels(profile, controller.signal);
        break;
      case 'gemini':
        models = await fetchGeminiModels(profile, controller.signal);
        break;
      default:
        return { ok: false, models: [], message: rt('不支持的协议类型', 'Unsupported protocol') };
    }

    return {
      ok: true,
      models,
      message:
        models.length > 0
          ? rt(`已获取 ${models.length} 个模型`, `Fetched ${models.length} models`)
          : rt('接口返回了空的模型列表', 'Endpoint returned an empty model list'),
    };
  } catch (err) {
    if (controller.signal.aborted) {
      return {
        ok: false,
        models: [],
        message: rt('获取模型列表超时 (15s)', 'Fetching models timed out (15s)'),
      };
    }
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      models: [],
      message: msg || rt('获取模型列表失败', 'Failed to fetch models'),
    };
  } finally {
    clearTimeout(timer);
  }
}
