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
        onEvent({ type: 'error', code: 'UNKNOWN', message: '不支持的协议类型' });
    }
  } catch (err) {
    if (signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
      onEvent({ type: 'error', code: 'ABORTED', message: '已中止生成' });
      return;
    }
    const msg = err instanceof Error ? err.message : String(err);
    onEvent({
      type: 'error',
      code: 'NETWORK',
      message: msg || '网络请求失败，请检查 Base URL 或代理配置',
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
        return { ok: false, latencyMs: 0, message: '未知协议', code: 'UNKNOWN' };
    }

    const latencyMs = Math.round(performance.now() - start);
    if (res.ok) {
      return {
        ok: true,
        latencyMs,
        message: `连接成功 (${latencyMs}ms)`,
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
      return { ok: false, latencyMs, code: 'NETWORK', message: '连接超时 (15s)' };
    }
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      latencyMs,
      code: 'NETWORK',
      message: msg || '网络请求失败',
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
        return { ok: false, models: [], message: '不支持的协议类型' };
    }

    return {
      ok: true,
      models,
      message: models.length > 0 ? `已获取 ${models.length} 个模型` : '接口返回了空的模型列表',
    };
  } catch (err) {
    if (controller.signal.aborted) {
      return { ok: false, models: [], message: '获取模型列表超时 (15s)' };
    }
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      models: [],
      message: msg || '获取模型列表失败',
    };
  } finally {
    clearTimeout(timer);
  }
}
