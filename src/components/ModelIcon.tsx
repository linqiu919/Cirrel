import { Cpu } from 'lucide-react';
import type { LLMProtocol } from '../types';

// Official brand SVGs from @lobehub/icons-static-svg (bundled offline via Vite)
import deepseekColorUrl from '@lobehub/icons-static-svg/icons/deepseek-color.svg?url';
import claudeColorUrl from '@lobehub/icons-static-svg/icons/claude-color.svg?url';
import anthropicMonoUrl from '@lobehub/icons-static-svg/icons/anthropic.svg?url';
import geminiColorUrl from '@lobehub/icons-static-svg/icons/gemini-color.svg?url';
import gemmaColorUrl from '@lobehub/icons-static-svg/icons/gemma-color.svg?url';
import openaiMonoUrl from '@lobehub/icons-static-svg/icons/openai.svg?url';
import qwenColorUrl from '@lobehub/icons-static-svg/icons/qwen-color.svg?url';
import kimiColorUrl from '@lobehub/icons-static-svg/icons/kimi-color.svg?url';
import moonshotMonoUrl from '@lobehub/icons-static-svg/icons/moonshot.svg?url';
import grokMonoUrl from '@lobehub/icons-static-svg/icons/grok.svg?url';
import zhipuColorUrl from '@lobehub/icons-static-svg/icons/zhipu-color.svg?url';
import metaColorUrl from '@lobehub/icons-static-svg/icons/meta-color.svg?url';
import mistralColorUrl from '@lobehub/icons-static-svg/icons/mistral-color.svg?url';
import minimaxColorUrl from '@lobehub/icons-static-svg/icons/minimax-color.svg?url';
import doubaoColorUrl from '@lobehub/icons-static-svg/icons/doubao-color.svg?url';
import hunyuanColorUrl from '@lobehub/icons-static-svg/icons/hunyuan-color.svg?url';
import sparkColorUrl from '@lobehub/icons-static-svg/icons/spark-color.svg?url';
import stepfunColorUrl from '@lobehub/icons-static-svg/icons/stepfun-color.svg?url';
import perplexityColorUrl from '@lobehub/icons-static-svg/icons/perplexity-color.svg?url';
import cohereColorUrl from '@lobehub/icons-static-svg/icons/cohere-color.svg?url';
import yiColorUrl from '@lobehub/icons-static-svg/icons/yi-color.svg?url';
import baichuanColorUrl from '@lobehub/icons-static-svg/icons/baichuan-color.svg?url';
import openrouterColorUrl from '@lobehub/icons-static-svg/icons/openrouter-color.svg?url';
import ollamaMonoUrl from '@lobehub/icons-static-svg/icons/ollama.svg?url';
import groqMonoUrl from '@lobehub/icons-static-svg/icons/groq.svg?url';
import magpieMonoUrl from '../assets/magpie.svg?url';

interface ModelIconProps {
  model: string;
  protocol: LLMProtocol;
  profileName?: string;
  providerKind?: 'magpie';
  /** When true, pin managed gateway providers (e.g. Magpie) to their fixed brand icon */
  preferProviderIcon?: boolean;
  className?: string;
}

interface ResolvedIcon {
  url: string;
  mono?: boolean;
}

function resolveBrandIcon(
  model: string,
  protocol: LLMProtocol,
  profileName = '',
  providerKind?: 'magpie',
  preferProviderIcon = false,
): ResolvedIcon | null {
  const m = model.trim().toLowerCase();
  const hay = `${m} ${profileName.toLowerCase()}`;

  if (preferProviderIcon && (providerKind === 'magpie' || profileName.toLowerCase().includes('magpie'))) {
    return { url: magpieMonoUrl, mono: true };
  }

  // Prioritize model ID specific brand matching before falling back to profileName / protocol
  if (m.includes('deepseek') || hay.includes('deepseek')) {
    return { url: deepseekColorUrl };
  }
  if (m.includes('claude')) {
    return { url: claudeColorUrl };
  }
  if (m.includes('gemini')) {
    return { url: geminiColorUrl };
  }
  if (m.includes('gemma')) {
    return { url: gemmaColorUrl };
  }
  if (/\b(gpt|o1|o3|o4|chatgpt)\b/.test(m) || /^(gpt|o1|o3|o4)-/.test(m)) {
    return { url: openaiMonoUrl, mono: true };
  }
  if (m.includes('qwen') || m.includes('qwq') || m.includes('qvq') || hay.includes('qwen') || hay.includes('tongyi')) {
    return { url: qwenColorUrl };
  }
  if (m.includes('kimi') || hay.includes('kimi')) {
    return { url: kimiColorUrl };
  }
  if (m.includes('moonshot') || hay.includes('moonshot')) {
    return { url: moonshotMonoUrl, mono: true };
  }
  if (m.includes('grok') || hay.includes('grok') || hay.includes('xai')) {
    return { url: grokMonoUrl, mono: true };
  }
  if (m.includes('glm') || m.includes('chatglm') || hay.includes('zhipu') || hay.includes('智谱')) {
    return { url: zhipuColorUrl };
  }
  if (m.includes('llama') || m.includes('meta-')) {
    return { url: metaColorUrl };
  }
  if (m.includes('mistral') || m.includes('mixtral') || m.includes('codestral') || m.includes('pixtral')) {
    return { url: mistralColorUrl };
  }
  if (m.includes('minimax') || m.includes('abab') || hay.includes('minimax')) {
    return { url: minimaxColorUrl };
  }
  if (m.includes('doubao') || hay.includes('doubao') || hay.includes('豆包')) {
    return { url: doubaoColorUrl };
  }
  if (m.includes('hunyuan') || hay.includes('hunyuan') || hay.includes('混元')) {
    return { url: hunyuanColorUrl };
  }
  if (m.includes('spark') || hay.includes('xfyun')) {
    return { url: sparkColorUrl };
  }
  if (m.includes('step-') || m.includes('stepfun') || hay.includes('stepfun')) {
    return { url: stepfunColorUrl };
  }
  if (m.includes('sonar') || m.includes('perplexity') || hay.includes('perplexity')) {
    return { url: perplexityColorUrl };
  }
  if (m.includes('command') || m.includes('cohere') || hay.includes('cohere')) {
    return { url: cohereColorUrl };
  }
  if (/^yi[-_]/.test(m) || hay.includes('01.ai')) {
    return { url: yiColorUrl };
  }
  if (m.includes('baichuan') || hay.includes('baichuan')) {
    return { url: baichuanColorUrl };
  }
  if (hay.includes('claude')) {
    return { url: claudeColorUrl };
  }
  if (hay.includes('anthropic')) {
    return { url: anthropicMonoUrl, mono: true };
  }
  if (hay.includes('gemini') || hay.includes('google')) {
    return { url: geminiColorUrl };
  }
  if (hay.includes('openrouter')) {
    return { url: openrouterColorUrl };
  }
  if (hay.includes('ollama')) {
    return { url: ollamaMonoUrl, mono: true };
  }
  if (hay.includes('groq')) {
    return { url: groqMonoUrl, mono: true };
  }
  if (hay.includes('magpie') || providerKind === 'magpie') {
    return { url: magpieMonoUrl, mono: true };
  }
  if (hay.includes('openai')) {
    return { url: openaiMonoUrl, mono: true };
  }

  // Fallback by protocol
  if (protocol === 'anthropic') return { url: claudeColorUrl };
  if (protocol === 'gemini') return { url: geminiColorUrl };
  if (protocol === 'openai') return { url: openaiMonoUrl, mono: true };

  return null;
}

export function ModelIcon({
  model,
  protocol,
  profileName,
  providerKind,
  preferProviderIcon = false,
  className = 'w-[18px] h-[18px] shrink-0',
}: ModelIconProps) {
  const resolved = resolveBrandIcon(model, protocol, profileName, providerKind, preferProviderIcon);

  if (!resolved) {
    return <Cpu className={className} style={{ color: 'var(--text-secondary)' }} />;
  }

  if (resolved.mono) {
    return (
      <span
        aria-hidden="true"
        className={`inline-block ${className}`}
        style={{
          color: 'var(--text-primary)',
          backgroundColor: 'currentColor',
          WebkitMaskImage: `url("${resolved.url}")`,
          maskImage: `url("${resolved.url}")`,
          WebkitMaskRepeat: 'no-repeat',
          maskRepeat: 'no-repeat',
          WebkitMaskPosition: 'center',
          maskPosition: 'center',
          WebkitMaskSize: 'contain',
          maskSize: 'contain',
        }}
      />
    );
  }

  return (
    <img
      src={resolved.url}
      alt=""
      aria-hidden="true"
      draggable={false}
      className={`object-contain select-none ${className}`}
    />
  );
}
