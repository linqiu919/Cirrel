export type LLMProtocol = 'openai' | 'anthropic' | 'gemini';
export type OpenAIApiMode = 'chat' | 'responses';
export type DisplayMode = 'sidepanel' | 'floating';
export type FontSizePreset = 'sm' | 'md' | 'lg' | 'xl';
export type ThemeMode = 'system' | 'light' | 'dark';
export type UILanguageMode = 'system' | 'zh-CN' | 'en';
export type ResolvedLocale = 'zh-CN' | 'en';
export type WebSearchProvider = 'auto' | 'exa' | 'tavily' | 'native';

export interface WebSearchSettings {
  enabled: boolean;
  provider: WebSearchProvider;
  exaApiKey: string;
  tavilyApiKey: string;
  maxResults: number;
}

export interface WebSearchSource {
  title: string;
  url: string;
  snippet?: string;
  siteName?: string;
  publishedDate?: string;
}

export interface ProviderProfile {
  id: string;
  name: string;
  protocol: LLMProtocol;
  /** OpenAI-compatible wire mode: 'chat' (/chat/completions, default) or 'responses' (/responses) */
  openaiApiMode?: OpenAIApiMode;
  baseUrl: string;
  apiKey: string;
  model: string;
  temperature: number;
  topP?: number;
  maxTokens: number;
  contextWindow?: number;
  thinkingEnabled: boolean;
  thinkingBudget?: number;
  availableModels?: FetchedModelItem[];
}

export interface PromptTemplate {
  id: string;
  name: string;
  slashCommand?: string;
  description: string;
  content: string;
  overrideSystem?: string;
  isBuiltin: boolean;
  pinned: boolean;
  order: number;
}

export interface AppSettings {
  profiles: ProviderProfile[];
  activeProfileId: string;
  customPrompts: PromptTemplate[];
  defaultSummaryPromptId: string;
  globalSystemPrompt: string;
  uiLanguage: UILanguageMode;
  summaryLanguage: string;
  fontSize: FontSizePreset;
  themeMode: ThemeMode;
  displayMode: DisplayMode;
  autoSummarizeOnOpen: boolean;
  intelligentUIEnabled: boolean;
  showThinkingTrace: boolean;
  contextMaxChars: number;
  webSearch: WebSearchSettings;
}

export interface SessionParamsOverride {
  temperature?: number;
  maxTokens?: number;
  thinkingEnabled?: boolean;
  intelligentUIEnabled?: boolean;
  webSearchEnabled?: boolean;
}

export interface PageParagraph {
  index: number;
  text: string;
  tag: string;
  /** Semantic role for forum/discussion threads */
  role?: 'op' | 'comment';
  /** Author handle when available (e.g. forum OP / commenter) */
  author?: string;
  /** Video cue start time in seconds (present for video transcripts) */
  startTime?: number;
  /** Video cue end time in seconds */
  endTime?: number;
}

export type VideoPlatform = 'bilibili' | 'youtube';

export interface DiscussionMeta {
  platform?: string;
  opAuthor?: string;
  opParagraphCount: number;
  commentCount: number;
}
export type VideoSubtitleSource = 'manual' | 'ai' | 'auto' | 'description' | 'none';
export type VideoSubtitleIssue = 'login_required' | 'no_subtitles' | 'fetch_failed';

export interface VideoMeta {
  platform: VideoPlatform;
  videoId: string;
  author?: string;
  durationSec?: number;
  partLabel?: string;
  subtitleSource: VideoSubtitleSource;
  subtitleLang?: string;
  issue?: VideoSubtitleIssue;
}

export interface PageImage {
  url: string;
  alt?: string;
  width?: number;
  height?: number;
  role?: 'op' | 'comment';
}

export interface PageContext {
  tabId: number;
  url: string;
  title: string;
  favIconUrl?: string;
  siteName?: string;
  byline?: string;
  excerpt?: string;
  content: string;
  paragraphs: PageParagraph[];
  images?: PageImage[];
  charCount: number;
  truncated: boolean;
  extractedAt: number;
  contentType?: 'article' | 'video' | 'discussion';
  video?: VideoMeta;
  discussion?: DiscussionMeta;
  restricted?: boolean;
  error?: string;
}

export interface TraceStep {
  id: string;
  label: string;
  detail?: string;
  status: 'running' | 'done' | 'error';
  durationMs?: number;
}

export interface TokenUsage {
  inputTokens?: number;
  outputTokens?: number;
  cachedInputTokens?: number;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  hidden?: boolean;
  displayPromptId?: string;
  displayPromptName?: string;
  displayPromptBuiltin?: boolean;
  thinking?: string;
  steps?: TraceStep[];
  webSources?: WebSearchSource[];
  webSearchQuery?: string;
  followUps?: string[];
  status: 'streaming' | 'done' | 'error' | 'aborted';
  error?: string;
  createdAt: number;
  durationMs?: number;
  usage?: TokenUsage;
  modelLabel?: string;
}

export interface TabSession {
  key: string;
  tabId: number;
  url: string;
  title: string;
  favIconUrl?: string;
  pageContext: PageContext | null;
  messages: ChatMessage[];
  paramsOverride: SessionParamsOverride;
  sessionProtocol?: LLMProtocol;
  updatedAt: number;
}

export interface LLMImageAttachment {
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif';
  /** Raw base64 payload (without data:...;base64, prefix) */
  base64: string;
  alt?: string;
}

export interface LLMChatMessage {
  role: 'user' | 'assistant';
  content: string;
  images?: LLMImageAttachment[];
}

export interface LLMRequestPayload {
  requestId: string;
  profile: ProviderProfile;
  systemPrompt: string;
  messages: LLMChatMessage[];
  webSearch?: {
    enabled: boolean;
    native: boolean;
  };
}

export type StreamEvent =
  | { type: 'thinking'; delta: string }
  | { type: 'text'; delta: string }
  | { type: 'web_sources'; sources: WebSearchSource[]; queries?: string[] }
  | { type: 'usage'; usage: TokenUsage }
  | { type: 'done' }
  | {
      type: 'error';
      code: 'AUTH' | 'BILLING' | 'RATE_LIMIT' | 'NETWORK' | 'MODEL' | 'ABORTED' | 'UNKNOWN';
      message: string;
    };

export interface ConnectionTestResult {
  ok: boolean;
  latencyMs: number;
  message: string;
  code?: 'AUTH' | 'BILLING' | 'RATE_LIMIT' | 'NETWORK' | 'MODEL' | 'UNKNOWN';
}

export interface FetchedModelItem {
  id: string;
  label?: string;
}

export interface FetchModelsResult {
  ok: boolean;
  models: FetchedModelItem[];
  message?: string;
}

export type RuntimePortClientMessage =
  | { type: 'STREAM_CHAT'; payload: LLMRequestPayload }
  | { type: 'ABORT_STREAM'; requestId: string };

export type RuntimePortServerMessage =
  | { type: 'STREAM_EVENT'; requestId: string; event: StreamEvent };

export type ToastType = 'info' | 'success' | 'error';

export interface ToastItem {
  id: string;
  type: ToastType;
  title: string;
  description?: string;
  createdAt: number;
}

/* ---------- Intelligent UI (Declarative Component Catalog) ---------- */

export interface IUIMetricsItem {
  label: string;
  value: string;
  delta?: string;
  trend?: 'up' | 'down' | 'neutral';
  note?: string;
  cite?: number;
}

export interface IUIMetricsWidget {
  type: 'metrics';
  title?: string;
  items: IUIMetricsItem[];
}

export interface IUITabsItem {
  label: string;
  content: string;
  cite?: number;
}

export interface IUITabsWidget {
  type: 'tabs';
  title?: string;
  items: IUITabsItem[];
}

export interface IUITableWidget {
  type: 'table';
  title?: string;
  columns: string[];
  rows: string[][];
  highlightCol?: number;
}

export interface IUITimelineItem {
  step?: string;
  title: string;
  detail?: string;
  cite?: number;
}

export interface IUITimelineWidget {
  type: 'timeline';
  title?: string;
  items: IUITimelineItem[];
}

export interface IUIProsConsWidget {
  type: 'proscons';
  title?: string;
  prosTitle?: string;
  consTitle?: string;
  pros: string[];
  cons: string[];
}

export interface IUIChartItem {
  label: string;
  value: number;
  note?: string;
}

export interface IUIChartWidget {
  type: 'chart';
  title?: string;
  kind: 'bar' | 'line';
  unit?: string;
  items: IUIChartItem[];
}

export interface IUIChecklistItem {
  text: string;
  detail?: string;
  checked?: boolean;
  cite?: number;
}

export interface IUIChecklistWidget {
  type: 'checklist';
  title?: string;
  items: IUIChecklistItem[];
}

export type IUIWidget =
  | IUIMetricsWidget
  | IUITabsWidget
  | IUITableWidget
  | IUITimelineWidget
  | IUIProsConsWidget
  | IUIChartWidget
  | IUIChecklistWidget;
