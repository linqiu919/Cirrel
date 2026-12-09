import type {
  AppSettings,
  DisplayMode,
  FontSizePreset,
  LLMProtocol,
  PromptTemplate,
  ProviderProfile,
  ThemeMode,
  UILanguageMode,
} from '../types';
import { detectDefaultSummaryLanguage } from './i18n';

export const PROTOCOL_META: Record<
  LLMProtocol,
  {
    label: string;
    labelEn: string;
    shortLabel: string;
    defaultBaseUrl: string;
    placeholderKey: string;
  }
> = {
  openai: {
    label: 'OpenAI 兼容协议',
    labelEn: 'OpenAI Compatible',
    shortLabel: 'OpenAI',
    defaultBaseUrl: 'https://api.openai.com/v1',
    placeholderKey: 'sk-...',
  },
  anthropic: {
    label: 'Anthropic Messages',
    labelEn: 'Anthropic Messages',
    shortLabel: 'Anthropic',
    defaultBaseUrl: 'https://api.anthropic.com',
    placeholderKey: 'sk-ant-...',
  },
  gemini: {
    label: 'Google Gemini API',
    labelEn: 'Google Gemini API',
    shortLabel: 'Gemini',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com',
    placeholderKey: 'AIza...',
  },
};

// Legacy built-in default model IDs removed in favor of explicit user configuration
export const LEGACY_DEFAULT_MODELS = new Set([
  'gpt-4.1-mini',
  'claude-sonnet-4-20250514',
  'gemini-2.5-flash',
]);

export function isLocalEndpoint(baseUrl: string): boolean {
  return /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?/i.test(baseUrl.trim());
}

export function isProfileConfigured(profile: ProviderProfile): boolean {
  if (!profile.model.trim()) return false;
  return Boolean(profile.apiKey.trim()) || isLocalEndpoint(profile.baseUrl);
}

export const BUILTIN_PROMPTS: PromptTemplate[] = [
  {
    id: 'builtin-summary',
    name: '默认总结',
    slashCommand: 'summary',
    description: '一句话提炼「概述」+ 结构化「摘要」，极简高效',
    content: [
      '你是一个擅长总结长文本的助手，能够精准提炼网页核心信息并生成清晰摘要。',
      '',
      '请阅读《{{title}}》的内容并按以下要求输出：',
      '- 用一句话精准概括这篇文章的核心主题与结论，标题为「概述」',
      '- 提炼文章的核心内容与关键要点并写成条理清晰的摘要，标题为「摘要」（引用原文具体段落时在句末标注段落角标如 [1]、[3]）',
      '- 总是使用 {{language}} 回答；输出标题时统一使用 Markdown `####` 格式（即 `#### 概述`、`#### 摘要`）。',
    ].join('\n'),
    isBuiltin: true,
    pinned: true,
    order: 0,
  },
  {
    id: 'builtin-tldr',
    name: '精简速览',
    slashCommand: 'tldr',
    description: '极简 3 条核心信息，30 秒读完长文',
    content: [
      '请用 {{language}} 极简提炼《{{title}}》，总字数控制在 220 字以内：',
      '- 用 1 句话概括主题',
      '- 用 3 条短句列出最重要事实或结论（标注段落角标 [n]）',
    ].join('\n'),
    isBuiltin: true,
    pinned: true,
    order: 1,
  },
  {
    id: 'builtin-deep',
    name: '深度拆解',
    slashCommand: 'deep',
    description: '批判性拆解论点、论据链条、假设与盲区',
    content: [
      '请用 {{language}} 对《{{title}}》进行批判性深度拆解：',
      '1. **核心问题与立场**：作者试图解决什么问题，核心观点是什么？',
      '2. **论证结构与证据**：梳理支撑观点的关键事实、实验或案例（附 [n] 角标）。',
      '3. **潜在假设与局限**：指出作者未充分证明的前提、适用边界或可能存在的反例。',
      '4. **可迁移启发**：对读者的实际工作或思考有何可复用方法？',
    ].join('\n'),
    isBuiltin: true,
    pinned: true,
    order: 2,
  },
  {
    id: 'builtin-tech',
    name: '技术拆解',
    slashCommand: 'tech',
    description: '聚焦架构设计、关键 API、性能取舍与踩坑点',
    content: [
      '请以资深工程师视角，用 {{language}} 拆解技术内容《{{title}}》：',
      '1. **解决什么痛点 / 架构概览**',
      '2. **核心实现机制与关键接口/参数**（保留原始代码标识符，附 [n] 角标）',
      '3. **权衡取舍（Trade-offs）与适用边界**',
      '4. **落地注意事项 / 潜在坑点**',
    ].join('\n'),
    isBuiltin: true,
    pinned: false,
    order: 3,
  },
];

export const DEFAULT_GLOBAL_SYSTEM_PROMPT = [
  '你是 Zephyr，一位克制、精准、高信息密度的网页伴随式阅读助手。',
  '回答规则：',
  '- 严格依据提供的网页正文内容回答，不编造文中未提及的事实；若原文未涵盖，请明确说明。',
  '- 正文已按段落编号为 [1]、[2]...，当你引用或归纳具体段落信息时，请在句末使用方括号角标如 [2] 标明出处（不要合并写成 [1,2]，请分开写为 [1][2]）。',
  '- 保持结论先行、结构清晰、排版简洁；使用用户指定的输出语言回复。',
].join('\n');

export const DEFAULT_MAX_OUTPUT_TOKENS = 16384; // 16k (avoids 402 pre-hold failures on pay-as-you-go gateways)

export const DEEPSEEK_DEFAULT_PROFILE_ID = 'profile-deepseek-default';

export const DEEPSEEK_PROTOCOL_URLS: Partial<Record<LLMProtocol, string>> = {
  openai: 'https://api.deepseek.com',
  anthropic: 'https://api.deepseek.com/anthropic',
};

export const BUILTIN_PROFILE_PROTOCOLS: Record<string, LLMProtocol[]> = {
  [DEEPSEEK_DEFAULT_PROFILE_ID]: ['openai', 'anthropic'],
  'profile-openai-default': ['openai'],
  'profile-anthropic-default': ['anthropic'],
  'profile-gemini-default': ['gemini'],
};

export function getAllowedProtocolsForProfile(profileId: string): LLMProtocol[] {
  return BUILTIN_PROFILE_PROTOCOLS[profileId] ?? ['openai', 'anthropic', 'gemini'];
}

export function isDeepSeekOfficialUrl(baseUrl: string): boolean {
  return /^https?:\/\/api\.deepseek\.com(\/|$)/i.test(baseUrl.trim());
}

export const DEFAULT_PROFILES: ProviderProfile[] = [
  {
    id: DEEPSEEK_DEFAULT_PROFILE_ID,
    name: 'DeepSeek',
    protocol: 'openai',
    baseUrl: DEEPSEEK_PROTOCOL_URLS.openai!,
    apiKey: '',
    model: 'deepseek-flash',
    temperature: 0.3,
    maxTokens: DEFAULT_MAX_OUTPUT_TOKENS,
    thinkingEnabled: false,
    availableModels: [
      { id: 'deepseek-flash', label: 'DeepSeek-V4.1-Flash' },
      { id: 'deepseek-v4-pro', label: 'DeepSeek-V4-Pro' },
    ],
  },
  {
    id: 'profile-openai-default',
    name: 'OpenAI',
    protocol: 'openai',
    baseUrl: PROTOCOL_META.openai.defaultBaseUrl,
    apiKey: '',
    model: '',
    temperature: 0.3,
    maxTokens: DEFAULT_MAX_OUTPUT_TOKENS,
    thinkingEnabled: false,
  },
  {
    id: 'profile-anthropic-default',
    name: 'Anthropic Claude',
    protocol: 'anthropic',
    baseUrl: PROTOCOL_META.anthropic.defaultBaseUrl,
    apiKey: '',
    model: '',
    temperature: 0.3,
    maxTokens: DEFAULT_MAX_OUTPUT_TOKENS,
    thinkingEnabled: false,
    thinkingBudget: 2048,
  },
  {
    id: 'profile-gemini-default',
    name: 'Google Gemini',
    protocol: 'gemini',
    baseUrl: PROTOCOL_META.gemini.defaultBaseUrl,
    apiKey: '',
    model: '',
    temperature: 0.3,
    maxTokens: DEFAULT_MAX_OUTPUT_TOKENS,
    thinkingEnabled: false,
    thinkingBudget: 2048,
  },
];

export const DEFAULT_SETTINGS: AppSettings = {
  profiles: DEFAULT_PROFILES,
  activeProfileId: DEFAULT_PROFILES[0].id,
  customPrompts: [],
  defaultSummaryPromptId: BUILTIN_PROMPTS[0].id,
  globalSystemPrompt: DEFAULT_GLOBAL_SYSTEM_PROMPT,
  uiLanguage: 'system',
  summaryLanguage: detectDefaultSummaryLanguage(),
  fontSize: 'md',
  themeMode: 'system',
  displayMode: 'sidepanel',
  autoSummarizeOnOpen: true,
  intelligentUIEnabled: true,
  showThinkingTrace: false,
  contextMaxChars: 60000,
  webSearch: {
    enabled: true,
    provider: 'auto',
    exaApiKey: '',
    tavilyApiKey: '',
    maxResults: 5,
  },
};

export const PROMPT_VARIABLES = [
  { token: '{{title}}', label: '网页标题', labelEn: 'Page Title' },
  { token: '{{url}}', label: '网页链接', labelEn: 'Page URL' },
  { token: '{{language}}', label: '输出语言', labelEn: 'Output Language' },
  { token: '{{content}}', label: '网页正文', labelEn: 'Page Content' },
] as const;

export const LANGUAGE_OPTIONS = [
  '简体中文',
  '繁體中文',
  'English',
  '日本語',
  '한국어',
] as const;

export const UI_LANGUAGE_OPTIONS: ReadonlyArray<{
  id: UILanguageMode;
  label: string;
  labelEn: string;
}> = [
  { id: 'system', label: '跟随浏览器', labelEn: 'Follow Browser' },
  { id: 'zh-CN', label: '简体中文', labelEn: '简体中文' },
  { id: 'en', label: 'English', labelEn: 'English' },
];

export const THEME_MODE_OPTIONS: ReadonlyArray<{
  id: ThemeMode;
  label: string;
  labelEn: string;
}> = [
  { id: 'system', label: '跟随浏览器', labelEn: 'Follow Browser' },
  { id: 'light', label: '浅色', labelEn: 'Light' },
  { id: 'dark', label: '深色', labelEn: 'Dark' },
];

export const DISPLAY_MODE_OPTIONS: ReadonlyArray<{
  id: DisplayMode;
  label: string;
  labelEn: string;
}> = [
  { id: 'sidepanel', label: '侧边栏', labelEn: 'Side Panel' },
  { id: 'floating', label: '居中悬浮', labelEn: 'Centered Modal' },
];

export const FONT_SIZE_OPTIONS: ReadonlyArray<{
  id: FontSizePreset;
  label: string;
  labelEn: string;
  px: number;
}> = [
  { id: 'sm', label: '小', labelEn: 'S', px: 12.5 },
  { id: 'md', label: '标准', labelEn: 'M', px: 13.5 },
  { id: 'lg', label: '大', labelEn: 'L', px: 15 },
  { id: 'xl', label: '特大', labelEn: 'XL', px: 16.5 },
];

export const MAX_OUTPUT_TOKENS_MIN = 256;
export const MAX_OUTPUT_TOKENS_MAX = 131072; // 128k single-response output ceiling

export const MAX_OUTPUT_TOKEN_PRESETS = [
  8192,
  16384,
  32768,
  65536,
] as const;

export const CONTEXT_WINDOW_MIN = 4096;
export const CONTEXT_WINDOW_MAX = 2097152; // 2M context window ceiling

export const CONTEXT_WINDOW_PRESETS = [
  131072,
  200000,
  524288,
  1048576,
] as const;

export const CONTEXT_CHAR_MIN = 20000;
export const CONTEXT_CHAR_MAX = 500000;
export const CONTEXT_CHAR_PRESETS = [60000, 150000, 300000, 500000] as const;

export function formatTokenPreset(val: number): string {
  if (val >= 1048576 && val % 1048576 === 0) return `${val / 1048576}M`;
  if (val >= 1000000 && val % 1000000 === 0) return `${val / 1000000}M`;
  if (val >= 1024 && val % 1024 === 0) return `${val / 1024}k`;
  if (val >= 1000) return `${Math.round(val / 1000)}k`;
  return String(val);
}

export function formatCharPreset(val: number): string {
  if (val >= 1000000) return `${(val / 1000000).toFixed(val % 1000000 === 0 ? 0 : 1)}M`;
  return `${Math.round(val / 1000)}k`;
}
