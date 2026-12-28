export type LLMProtocol = 'openai' | 'anthropic' | 'gemini';
export type OpenAIApiMode = 'chat' | 'responses';
export type DisplayMode = 'sidepanel' | 'floating';
export type FontSizePreset = 'sm' | 'md' | 'lg' | 'xl';
export type ThemeMode = 'system' | 'light' | 'dark';
/** Accent colour theme; every accent has its own light and dark values in style.css */
export type AccentTheme = 'ink' | 'plum' | 'pine' | 'olive';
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

export interface TelegraphSettings {
  /** Auto-generated or user-supplied Telegra.ph access_token */
  accessToken: string;
  /** True when accessToken was auto-created by Cirrel for zero-config publishing */
  autoCreatedToken?: boolean;
  authorName: string;
  authorUrl: string;
}

export interface TelegraphPublishInfo {
  url: string;
  path: string;
  title: string;
  scope: 'message' | 'conversation';
  publishedAt: number;
}

export type TelegraphTag =
  | 'a'
  | 'aside'
  | 'b'
  | 'blockquote'
  | 'br'
  | 'code'
  | 'em'
  | 'figcaption'
  | 'figure'
  | 'h3'
  | 'h4'
  | 'hr'
  | 'i'
  | 'iframe'
  | 'img'
  | 'li'
  | 'ol'
  | 'p'
  | 'pre'
  | 's'
  | 'strong'
  | 'u'
  | 'ul'
  | 'video';

export interface TelegraphNodeElement {
  tag: TelegraphTag;
  attrs?: { href?: string; src?: string };
  children?: TelegraphNode[];
}

export type TelegraphNode = string | TelegraphNodeElement;

export interface TelegraphPublishRequest {
  title: string;
  /** Optional short ASCII slug used at createPage time so the resulting URL stays compact, then replaced with `title` via editPage */
  slugTitle?: string;
  content: TelegraphNode[];
  accessToken?: string;
  authorName?: string;
  authorUrl?: string;
  /** When set, update existing page via editPage instead of creating a duplicate */
  editPath?: string;
}

export interface TelegraphPublishResult {
  ok: boolean;
  url?: string;
  path?: string;
  /** Returned when Cirrel auto-created a Telegraph account token so the caller can persist it */
  createdAccessToken?: string;
  message?: string;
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
  /** Optional managed-provider tag (e.g. 'magpie' so custom ports still retain Magpie behaviors) */
  providerKind?: 'magpie';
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
  accentTheme: AccentTheme;
  displayMode: DisplayMode;
  autoSummarizeOnOpen: boolean;
  /** Explain, translate or ask about text selected on a page */
  selectionAskEnabled: boolean;
  intelligentUIEnabled: boolean;
  videoKeyframesEnabled: boolean;
  showThinkingTrace: boolean;
  contextMaxChars: number;
  webSearch: WebSearchSettings;
  telegraph: TelegraphSettings;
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
  /** Appeared after the page was first read, e.g. when a section was opened; listed after the other text */
  added?: boolean;
  /** Semantic role for forum/discussion threads */
  role?: 'op' | 'comment';
  /** Author handle when available (e.g. forum OP / commenter) */
  author?: string;
  /** Forum post floor number (e.g. Discourse 1-based post_number for virtual-scroll jumping) */
  postNumber?: number;
  /** Forum post unique ID (e.g. Discourse article[data-post-id]) */
  postId?: number;
  /** Video cue start time in seconds (present for video transcripts) */
  startTime?: number;
  /** Video cue end time in seconds */
  endTime?: number;
}

export type VideoPlatform = 'bilibili' | 'youtube';
export type DiscussionCoverageMode = 'full' | 'sampled' | 'partial';

export interface DiscussionMeta {
  platform?: string;
  opAuthor?: string;
  opParagraphCount: number;
  commentCount: number;
  /** Total replies in the thread when known from forum API/metadata (excludes OP) */
  totalCommentCount?: number;
  /**
   * full: all posts in the thread stream were scanned & included within budget;
   * sampled: large thread smartly sampled (OP + head + Discourse top replies + current anchor + tail);
   * partial: stopped early due to character budget, rate limit, timeout, or DOM-only fallback.
   */
  coverageMode?: DiscussionCoverageMode;
}
export type VideoSubtitleSource = 'manual' | 'ai' | 'auto' | 'description' | 'none';
export type VideoSubtitleIssue = 'login_required' | 'no_subtitles' | 'fetch_failed';

export interface VideoMeta {
  platform: VideoPlatform;
  videoId: string;
  /** Bilibili cid (used for lazy videoshot sprite fetching) */
  cid?: number;
  /** YouTube playerStoryboardSpecRenderer.spec (used for lazy storyboard sprite slicing) */
  storyboardSpec?: string;
  /** Optional progressive/video-only MP4 URL for offscreen HD keyframe capture (never persisted long-term) */
  hdStreamUrl?: string;
  author?: string;
  durationSec?: number;
  partLabel?: string;
  subtitleSource: VideoSubtitleSource;
  subtitleLang?: string;
  issue?: VideoSubtitleIssue;
}

export interface VideoFrameCaptureResult {
  ok: boolean;
  dataUrl?: string;
  width?: number;
  height?: number;
  quality?: 'storyboard' | 'hd';
  actualTimeSec?: number;
}

export interface MagpieProbeResult {
  ok: boolean;
  origin: string;
  version?: string;
  modelCount?: number;
  models?: FetchedModelItem[];
  message?: string;
}

export interface PageImage {
  url: string;
  alt?: string;
  width?: number;
  height?: number;
  role?: 'op' | 'comment';
}

/** Compact marks of a page's text, small enough to keep with every history record */
export interface PageFingerprint {
  marks: string;
  /** Number of paragraphs the text was split into */
  paragraphs: number;
  /** Reply count of a discussion */
  replies?: number;
  /** The thread was only partly read, so its text cannot be compared */
  sampled?: boolean;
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
  /** Load time of the document the text was read from; stays the same until the page is reloaded */
  /** Number of an added tab in `[2-3]` citations; it stays the same when other tabs are removed */
  sourceNumber?: number;
  documentTime?: number;
  /** False when the text was read before the page finished loading */
  documentLoaded?: boolean;
  /** The text the chat is based on, compared with the page on later visits */
  fingerprint?: PageFingerprint;
  /** Set when the text is only a part the user picked: the key its chat is saved under */
  partKey?: string;
  /** A newer version the user chose to ignore, so it is not reported again */
  seenFingerprint?: PageFingerprint;
}

export interface BrowserTabSummary {
  tabId: number;
  windowId?: number;
  url: string;
  title: string;
  favIconUrl?: string;
  active: boolean;
  discarded: boolean;
  pinned?: boolean;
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
  /** True when the page text is part of this turn (`{{content}}` in the template) */
  embedsPage?: boolean;
  /** True when page images were anchored to this user turn for multimodal prefix caching */
  hasPageImages?: boolean;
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
  /** Set when the stream ended abnormally (truncated / filtered / connection closed early) */
  finishReason?: 'length' | 'content_filter' | 'interrupted';
  /** Non-fatal capability downgrades reported during this turn */
  notices?: string[];
  /** The page changed and its old text is gone, so its citation numbers are shown as plain text */
  citationsStale?: boolean;
  /** Last Telegra.ph publication info for this assistant reply */
  telegraph?: TelegraphPublishInfo;
}

export interface TabSession {
  key: string;
  tabId: number;
  url: string;
  title: string;
  favIconUrl?: string;
  pageContext: PageContext | null;
  /** Additional pages attached in Multi-Tab Chat mode (source 2..N) */
  extraContexts?: PageContext[];
  messages: ChatMessage[];
  paramsOverride: SessionParamsOverride;
  sessionProtocol?: LLMProtocol;
  overrideSystem?: string;
  embeddedContent?: boolean;
  /** True when cold-tier archival stripped pageContext.content & paragraphs to save storage quota */
  contextStripped?: boolean;
  /** Last Telegra.ph publication info for full-conversation sharing */
  telegraph?: TelegraphPublishInfo;
  updatedAt: number;
}

export interface SessionIndexEntry {
  updatedAt: number;
  bytes: number;
  url?: string;
  title?: string;
  favIconUrl?: string;
  contentType?: 'article' | 'video' | 'discussion';
  partExcerpt?: string;
  /** True when this session combines multiple browser tabs */
  isMultiTab?: boolean;
  /** Total source page count in multi-tab sessions */
  sourceCount?: number;
  /** Titles of attached source pages for search & display */
  sourceTitles?: string[];
  /** Visible message count (assistant replies + non-hidden user questions) */
  messageCount?: number;
  /** Plain-text snippet of the first non-empty assistant summary */
  preview?: string;
  /** True when pageContext body was stripped in cold archival */
  contextStripped?: boolean;
}

export interface HistorySessionItem {
  key: string;
  url: string;
  title: string;
  favIconUrl?: string;
  contentType?: 'article' | 'video' | 'discussion';
  /** How the picked part begins, for a chat about a part of the page */
  partExcerpt?: string;
  isMultiTab?: boolean;
  sourceCount?: number;
  sourceTitles?: string[];
  messageCount: number;
  preview: string;
  contextStripped?: boolean;
  updatedAt: number;
  bytes: number;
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

export type ExternalWebSearchEngine = 'exa' | 'tavily' | 'bing';

export interface LLMWebSearchFallbackEngine {
  engine: ExternalWebSearchEngine;
  apiKey?: string;
}

export interface LLMWebSearchConfig {
  enabled: boolean;
  native: boolean;
  /** External search engine exposed to the LLM as a standard `web_search` function tool */
  toolEngine?: ExternalWebSearchEngine;
  toolApiKey?: string;
  /** Ordered runtime failover candidates used under 'auto' strategy when the primary engine fails or rate-limits */
  fallbackEngines?: LLMWebSearchFallbackEngine[];
  maxResults?: number;
}

export interface LLMRequestPayload {
  requestId: string;
  profile: ProviderProfile;
  systemPrompt: string;
  messages: LLMChatMessage[];
  webSearch?: LLMWebSearchConfig;
}

export type StreamEvent =
  | { type: 'thinking'; delta: string }
  | { type: 'text'; delta: string }
  | { type: 'web_sources'; sources: WebSearchSource[]; queries?: string[]; completed?: boolean }
  | { type: 'usage'; usage: TokenUsage }
  | {
      type: 'done';
      /** Why generation stopped; 'interrupted' = stream closed without any terminal marker */
      finishReason?: 'stop' | 'length' | 'content_filter' | 'interrupted';
    }
  | {
      type: 'notice';
      /** Non-fatal capability downgrade the user should know about (e.g. images dropped, thinking disabled) */
      message: string;
    }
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
  /** Context window size reported by the provider /models endpoint, if available */
  contextWindow?: number;
  /** Max output tokens reported by the provider /models endpoint, if available */
  maxOutputTokens?: number;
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
  | { type: 'STREAM_EVENT'; requestId: string; event: StreamEvent }
  | { type: 'PING' };

export type ToastType = 'info' | 'success' | 'error';

export interface ToastItem {
  id: string;
  type: ToastType;
  title: string;
  description?: string;
  createdAt: number;
}

/* ---------- Intelligent UI (Declarative Component Catalog 2.0) ---------- */

export type IUISemanticTone = 'accent' | 'success' | 'warning' | 'danger' | 'neutral';

export interface IUIViewStateEntry {
  messageId: string;
  widgetKey: string;
  widgetTitle: string;
  summary: string;
  updatedAt: number;
}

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
  badge?: string;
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
  tone?: IUISemanticTone;
}

export interface IUIChartSeries {
  name: string;
  /** `null` where the data has a gap */
  values: Array<number | null>;
  tone?: IUISemanticTone;
}

export interface IUIChartWidget {
  type: 'chart';
  title?: string;
  kind: 'bar' | 'line' | 'donut';
  unit?: string;
  items: IUIChartItem[];
  /** Optional multi-series comparison aligned to items[].label */
  series?: IUIChartSeries[];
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

export interface IUICompareOption {
  name: string;
  badge?: string;
  badgeTone?: IUISemanticTone;
  summary?: string;
  specs: Array<{ label: string; value: string }>;
  highlights?: string[];
  caveat?: string;
  cite?: number;
}

export interface IUICompareWidget {
  type: 'compare';
  title?: string;
  subtitle?: string;
  options: IUICompareOption[];
}

export interface IUIBreakdownSegment {
  label: string;
  value: number;
  tone?: IUISemanticTone;
  detail?: string;
  cite?: number;
}

export interface IUIBreakdownWidget {
  type: 'breakdown';
  title?: string;
  subtitle?: string;
  unit?: string;
  segments: IUIBreakdownSegment[];
}

export type IUIWidget =
  | IUIMetricsWidget
  | IUITabsWidget
  | IUITableWidget
  | IUITimelineWidget
  | IUIProsConsWidget
  | IUIChartWidget
  | IUIChecklistWidget
  | IUICompareWidget
  | IUIBreakdownWidget;
