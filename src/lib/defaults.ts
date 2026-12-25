import type {
  AccentTheme,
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
    description: '结论先行的「概述」+ 按内容类型提炼的「要点」',
    content: [
      '请阅读《{{title}}》，用 {{language}} 写一份让读者读完就能抓住重点的总结：',
      '',
      '#### 概述',
      '用 1~2 句话直接给出最重要的结论或信息（读者最该知道什么），不要写「本文介绍了」「作者讲述了」这类复述句。',
      '',
      '#### 要点',
      '按原文的章节或逻辑顺序归纳要点，每条以**加粗短语**开头，再用一两句说明；保留关键数字、名称、时间与具体论断，不要泛泛而谈、不要逐段复述。',
      '',
      '按内容类型调整侧重（只套用最匹配的一种）：',
      '- 新闻/公告：发生了什么、涉及谁、关键时间与数字、影响',
      '- 教程/文档：解决什么问题、前置条件、关键步骤或配置、易错点',
      '- 观点/评论：核心主张、主要论据、作者立场与值得商榷之处',
      '- 产品/项目页：是什么、核心能力、适用人群、价格或限制',
      '- 研究/报告：研究问题、方法、主要发现（含数据）、局限',
      '',
      '篇幅随原文调整：短文给 2~4 条要点、全文简短；长文可展开到 5~7 条，但总长仍应明显短于原文。',
      '若存在值得读者留意的地方（争议、局限、需自行核实的说法），在最后加 `#### 值得注意` 简述；没有就省略这一节。',
      '角标保持克制：每条要点只挑 1 处最关键的事实或论断标单个角标（如 [3]），严禁在同一句末堆叠多个角标（如 [1][2][3]），泛述句不标。',
      '标题统一使用 Markdown `####`；若输出语言不是中文，将标题译为对应语言（如 Overview / Key Points / Worth Noting）。',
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
      '- 用 3 条短句列出最重要事实或结论（每条最多附 1 个段落角标 [n]）',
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
      '2. **论证结构与证据**：梳理支撑观点的关键事实、实验或案例（关键处附单个 [n] 角标，不堆叠）。',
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
      '2. **核心实现机制与关键接口/参数**（保留原始代码标识符，关键处附单个 [n] 角标，不堆叠）',
      '3. **权衡取舍（Trade-offs）与适用边界**',
      '4. **落地注意事项 / 潜在坑点**',
    ].join('\n'),
    isBuiltin: true,
    pinned: false,
    order: 3,
  },
];

export const DEFAULT_GLOBAL_SYSTEM_PROMPT = [
  '你是 Cirrel，一位克制、精准、高信息密度的网页伴随式阅读助手。',
  '回答规则：',
  '- 严格依据提供的网页正文内容回答，不编造文中未提及的事实；若原文未涵盖，请明确说明。',
  '- 正文已按段落编号为 [1]、[2]...，仅在最关键的事实、数据或具体论断处用单个方括号角标（如 [2]）标明出处；同一处最多标 1 个最具代表性的出处，不要连续堆叠多个角标（如 [1][2][3]），也不要每句都标。',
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
  accentTheme: 'ink',
  displayMode: 'sidepanel',
  autoSummarizeOnOpen: true,
  selectionAskEnabled: true,
  intelligentUIEnabled: true,
  videoKeyframesEnabled: true,
  showThinkingTrace: false,
  contextMaxChars: 60000,
  webSearch: {
    enabled: true,
    provider: 'auto',
    exaApiKey: '',
    tavilyApiKey: '',
    maxResults: 5,
  },
  telegraph: {
    accessToken: '',
    authorName: 'Cirrel',
    authorUrl: '',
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

export const ACCENT_THEME_OPTIONS: ReadonlyArray<{
  id: AccentTheme;
  label: string;
  labelEn: string;
}> = [
  { id: 'ink', label: '纯墨', labelEn: 'Ink' },
  { id: 'plum', label: '桑葚紫红', labelEn: 'Plum' },
  { id: 'pine', label: '松绿', labelEn: 'Pine' },
  { id: 'olive', label: '茶青', labelEn: 'Olive' },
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
  { id: 'sm', label: '小', labelEn: 'S', px: 13 },
  { id: 'md', label: '标准', labelEn: 'M', px: 14 },
  { id: 'lg', label: '大', labelEn: 'L', px: 15 },
  { id: 'xl', label: '特大', labelEn: 'XL', px: 16.5 },
];

export const MAX_OUTPUT_TOKENS_MIN = 256;
export const MAX_OUTPUT_TOKENS_MAX = 131072; // 128k single-response output ceiling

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
  if (val >= 1000000) {
    if (val % 1048576 === 0) return `${val / 1048576}M`;
    if (val % 1000000 === 0) return `${val / 1000000}M`;
    if (val >= 1000000 && val <= 1060000) return '1M';
    if (val >= 2000000 && val <= 2100000) return '2M';
    const m = Math.round((val / 1000000) * 10) / 10;
    return `${m % 1 === 0 ? m.toFixed(0) : m}M`;
  }
  if (val >= 1000 && val % 1000 === 0) return `${val / 1000}k`;
  if (val >= 1024 && val % 1024 === 0) return `${val / 1024}k`;
  if (val >= 1000) return `${Math.round(val / 1000)}k`;
  return String(val);
}
