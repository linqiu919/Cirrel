import React, { useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeHighlight from 'rehype-highlight';
import { motion } from 'motion/react';
import {
  Check,
  Copy,
  RotateCcw,
  Sparkles,
  AlertCircle,
  LayoutGrid,
  FileText,
  Play,
} from 'lucide-react';
import type { ChatMessage, PageParagraph } from '../types';
import { extractFollowUps } from '../lib/prompts';
import {
  hasIntelligentUIBlocks,
  messageToCleanMarkdown,
  parseMessageSegments,
} from '../lib/iui';
import { LIST_ITEM_VARIANTS } from '../lib/motion';
import { localizePromptNameById, useI18n } from '../lib/i18n';
import { formatTimestamp, parseTimestampToSeconds } from '../lib/extractors/common';
import { PixelLoader } from './PixelLoader';
import { PromptIcon } from './PromptIcon';
import { ThinkingTrace } from './ThinkingTrace';
import { IntelligentUIBlock } from './iui/IntelligentUIBlock';

interface StreamingMessageProps {
  message: ChatMessage;
  isFirstMessage?: boolean;
  isVideo?: boolean;
  paragraphs: PageParagraph[];
  showThinkingTrace: boolean;
  onCiteClick: (index: number, snippet?: string) => void;
  onSeekVideo?: (seconds: number) => void;
  onFollowUpClick: (question: string) => void;
  onRegenerate: (messageId: string) => void;
  onCopy: (text: string) => void;
}

function renderTextWithCitations(
  text: string,
  paragraphMap: Map<number, PageParagraph>,
  onCiteClick: (index: number, snippet?: string) => void,
  isZh: boolean,
  isVideo?: boolean,
  onSeekVideo?: (seconds: number) => void,
): React.ReactNode {
  const tokenRegex =
    isVideo && onSeekVideo
      ? /(\[\d{1,3}\]|\[\d{1,2}:\d{2}(?::\d{2})?\]|[（(]\d{1,2}:\d{2}(?::\d{2})?[)）])/g
      : /(\[\d{1,3}\])/g;

  const parts = text.split(tokenRegex);
  if (parts.length === 1) return text;

  return parts.map((part, i) => {
    const idxMatch = part.match(/^\[(\d{1,3})\]$/);
    if (idxMatch) {
      const idx = Number(idxMatch[1]);
      const para = paragraphMap.get(idx);
      if (!para) return part;

      const hasTimestamp = typeof para.startTime === 'number';
      const tsLabel = hasTimestamp ? formatTimestamp(para.startTime!) : null;

      return (
        <button
          key={`${idx}-${i}`}
          type="button"
          onClick={() => onCiteClick(idx, para.text)}
          title={
            hasTimestamp && tsLabel
              ? isZh
                ? `跳转视频至 ${tsLabel}：${para.text.slice(0, 80)}`
                : `Seek video to ${tsLabel}: ${para.text.slice(0, 80)}`
              : isZh
                ? `定位到原网页第 ${idx} 段：${para.text.slice(0, 80)}`
                : `Jump to paragraph ${idx}: ${para.text.slice(0, 80)}`
          }
          className={
            hasTimestamp
              ? 'fm-pressable zephyr-seek-pill inline-flex items-center justify-center gap-[3px] align-baseline mx-[2px] px-[6px] py-[1px] rounded-[6px] font-mono-tabular text-[10.5px] font-semibold leading-tight cursor-pointer'
              : 'fm-pressable inline-flex items-center justify-center align-baseline mx-[1.5px] px-[5px] py-[0.5px] rounded-[5px] font-mono-tabular text-[10.5px] font-semibold leading-tight cursor-pointer hover:brightness-95'
          }
          style={
            hasTimestamp
              ? undefined
              : {
                  backgroundColor: 'var(--cite-bg)',
                  color: 'var(--cite-fg)',
                }
          }
        >
          {hasTimestamp && <Play strokeWidth={2.2} className="w-[8.5px] h-[8.5px] fill-current shrink-0" />}
          <span>{tsLabel ?? idx}</span>
        </button>
      );
    }

    if (isVideo && onSeekVideo) {
      const tsMatch = part.match(/^[\[(（](\d{1,2}:\d{2}(?::\d{2})?)[\])）]$/);
      if (tsMatch) {
        const seconds = parseTimestampToSeconds(tsMatch[1]);
        if (seconds !== null) {
          const tsDisplay = formatTimestamp(seconds);
          return (
            <button
              key={`ts-${seconds}-${i}`}
              type="button"
              onClick={() => onSeekVideo(seconds)}
              title={
                isZh
                  ? `跳转视频至 ${tsDisplay}`
                  : `Seek video to ${tsDisplay}`
              }
              className="fm-pressable zephyr-seek-pill inline-flex items-center justify-center gap-[3px] align-baseline mx-[2px] px-[6px] py-[1px] rounded-[6px] font-mono-tabular text-[10.5px] font-semibold leading-tight cursor-pointer"
            >
              <Play strokeWidth={2.2} className="w-[8.5px] h-[8.5px] fill-current shrink-0" />
              <span>{tsDisplay}</span>
            </button>
          );
        }
      }
    }

    return part;
  });
}

function injectCitations(
  children: React.ReactNode,
  paragraphMap: Map<number, PageParagraph>,
  onCiteClick: (index: number, snippet?: string) => void,
  isZh: boolean,
  isVideo?: boolean,
  onSeekVideo?: (seconds: number) => void,
): React.ReactNode {
  return React.Children.map(children, (child) => {
    if (typeof child === 'string') {
      return renderTextWithCitations(child, paragraphMap, onCiteClick, isZh, isVideo, onSeekVideo);
    }
    if (React.isValidElement<{ children?: React.ReactNode }>(child)) {
      if (child.type === 'code' || child.type === 'pre') {
        return child;
      }
      if (child.props.children) {
        return React.cloneElement(child, {
          children: injectCitations(
            child.props.children,
            paragraphMap,
            onCiteClick,
            isZh,
            isVideo,
            onSeekVideo,
          ),
        });
      }
    }
    return child;
  });
}

function extractTextContent(node: React.ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractTextContent).join('');
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
    return extractTextContent(node.props.children);
  }
  return '';
}

function extractCodeLanguage(children: React.ReactNode): string {
  const first = Array.isArray(children) ? children[0] : children;
  if (React.isValidElement<{ className?: string }>(first) && first.props.className) {
    const match = first.props.className.match(/language-([a-z0-9+#.-]+)/i);
    if (match) return match[1].toLowerCase();
  }
  return 'code';
}

function CodeBlock({
  children,
  onCopy,
}: {
  children?: React.ReactNode;
  onCopy: (text: string) => void;
}) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const language = extractCodeLanguage(children);

  const handleCopyCode = () => {
    const raw = extractTextContent(children).replace(/\n$/, '');
    if (!raw) return;
    onCopy(raw);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div
      className="my-3 rounded-[10px] border overflow-hidden"
      style={{
        backgroundColor: 'var(--code-bg)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <div
        className="flex items-center justify-between gap-2 px-3 py-1.5 border-b"
        style={{
          backgroundColor: 'var(--code-header-bg)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <span
          className="font-mono-tabular text-[11px] font-medium select-none truncate"
          style={{ color: 'var(--text-muted)' }}
        >
          {language}
        </span>
        <button
          type="button"
          onClick={handleCopyCode}
          className="fm-pressable inline-flex items-center gap-1 px-2 py-0.5 rounded-[6px] text-[11.5px] hover:bg-[var(--bg-hover)] cursor-pointer shrink-0"
          style={{ color: copied ? 'var(--success)' : 'var(--text-secondary)' }}
          title={t('复制代码', 'Copy code')}
        >
          {copied ? (
            <Check strokeWidth={2} className="w-3.5 h-3.5" />
          ) : (
            <Copy strokeWidth={1.85} className="w-3.5 h-3.5" />
          )}
          <span>{copied ? t('已复制', 'Copied') : t('复制', 'Copy')}</span>
        </button>
      </div>
      <pre>{children}</pre>
    </div>
  );
}

const REHYPE_PLUGINS = [
  [
    rehypeHighlight,
    {
      detect: true,
      ignoreMissing: true,
      plainText: ['txt', 'text', 'plaintext', 'plain'],
    },
  ] as [typeof rehypeHighlight, Record<string, unknown>],
];

export function StreamingMessage({
  message,
  isFirstMessage = false,
  isVideo = false,
  paragraphs,
  showThinkingTrace,
  onCiteClick,
  onSeekVideo,
  onFollowUpClick,
  onRegenerate,
  onCopy,
}: StreamingMessageProps) {
  const { locale, isZh, t } = useI18n();
  const [copied, setCopied] = useState(false);
  const [showPlainText, setShowPlainText] = useState(false);

  const paragraphMap = useMemo(() => {
    const map = new Map<number, PageParagraph>();
    for (const p of paragraphs) map.set(p.index, p);
    return map;
  }, [paragraphs]);

  const cleanText = useMemo(
    () =>
      message.role === 'assistant'
        ? extractFollowUps(message.content).cleanText
        : '',
    [message.role, message.content],
  );

  const segments = useMemo(
    () => (message.role === 'assistant' ? parseMessageSegments(cleanText) : []),
    [message.role, cleanText],
  );
  const hasIUI = useMemo(() => hasIntelligentUIBlocks(segments), [segments]);
  const plainMarkdown = useMemo(
    () => (hasIUI ? messageToCleanMarkdown(cleanText) : cleanText),
    [hasIUI, cleanText],
  );

  if (message.hidden) {
    if (isFirstMessage) return null;
    const inferredBuiltinId =
      message.displayPromptId ||
      (message.displayPromptName === '默认总结'
        ? 'builtin-summary'
        : message.displayPromptName === '精简速览'
          ? 'builtin-tldr'
          : message.displayPromptName === '深度拆解'
            ? 'builtin-deep'
            : message.displayPromptName === '技术拆解'
              ? 'builtin-tech'
              : 'custom');
    const isBuiltin =
      message.displayPromptBuiltin ?? inferredBuiltinId.startsWith('builtin-');

    const displayDividerName = message.displayPromptName
      ? localizePromptNameById(inferredBuiltinId, message.displayPromptName, locale)
      : undefined;

    return (
      <motion.div
        variants={LIST_ITEM_VARIANTS}
        initial="initial"
        animate="animate"
        className="flex items-center gap-3 pt-2 pb-0.5 select-none"
        role="separator"
      >
        <span
          className="h-px flex-1"
          style={{ backgroundColor: 'var(--border-strong)' }}
        />
        {displayDividerName ? (
          <span
            className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[11.5px] font-medium shrink-0"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-strong)',
              color: 'var(--text-secondary)',
            }}
          >
            <PromptIcon
              template={{ id: inferredBuiltinId, isBuiltin }}
              className="w-3.5 h-3.5 shrink-0"
            />
            <span>{displayDividerName}</span>
          </span>
        ) : (
          <span
            className="w-1.5 h-1.5 rounded-full shrink-0"
            style={{ backgroundColor: 'var(--border-strong)' }}
          />
        )}
        <span
          className="h-px flex-1"
          style={{ backgroundColor: 'var(--border-strong)' }}
        />
      </motion.div>
    );
  }

  if (message.role === 'user') {
    return (
      <motion.div
        variants={LIST_ITEM_VARIANTS}
        initial="initial"
        animate="animate"
        className={`flex justify-end ${isFirstMessage ? '' : 'pt-5 border-t'}`}
        style={isFirstMessage ? undefined : { borderColor: 'var(--border-subtle)' }}
      >
        <div
          className="max-w-[88%] rounded-[12px] rounded-tr-[4px] px-3 py-2 leading-relaxed border"
          style={{
            fontSize: 'var(--zephyr-content-font-size, 13.5px)',
            backgroundColor: 'var(--bg-subtle)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-primary)',
          }}
        >
          {message.displayPromptName && (
            <div
              className="mb-1 inline-flex items-center gap-1 text-[11px] font-medium px-1.5 py-0.5 rounded-[5px]"
              style={{
                backgroundColor: 'var(--accent-soft)',
                color: 'var(--text-primary)',
              }}
            >
              <Sparkles strokeWidth={1.85} className="w-3 h-3" />
              {message.displayPromptName}
            </div>
          )}
          <div className="whitespace-pre-wrap break-words">{message.content}</div>
        </div>
      </motion.div>
    );
  }

  const isStreaming = message.status === 'streaming';

  const totalTokens =
    message.usage && (message.usage.inputTokens || message.usage.outputTokens)
      ? (message.usage.inputTokens || 0) + (message.usage.outputTokens || 0)
      : undefined;

  const handleCopy = () => {
    onCopy(plainMarkdown);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  const renderMarkdownBlock = (md: string, key: string) => (
    <div key={key} className="zephyr-md">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={REHYPE_PLUGINS}
        components={{
          pre: ({ children }) => <CodeBlock onCopy={onCopy}>{children}</CodeBlock>,
          p: ({ children }) => (
            <p>{injectCitations(children, paragraphMap, onCiteClick, isZh, isVideo, onSeekVideo)}</p>
          ),
          li: ({ children }) => (
            <li>{injectCitations(children, paragraphMap, onCiteClick, isZh, isVideo, onSeekVideo)}</li>
          ),
          blockquote: ({ children }) => (
            <blockquote>
              {injectCitations(children, paragraphMap, onCiteClick, isZh, isVideo, onSeekVideo)}
            </blockquote>
          ),
          a: ({ href, children }) => (
            <a
              href={href}
              target="_blank"
              rel="noreferrer"
              className="underline decoration-dotted underline-offset-2 hover:opacity-80"
              style={{ color: 'var(--cite-fg)' }}
            >
              {children}
            </a>
          ),
        }}
      >
        {md}
      </ReactMarkdown>
    </div>
  );

  return (
    <motion.div
      variants={LIST_ITEM_VARIANTS}
      initial="initial"
      animate="animate"
      className="group"
    >
      {showThinkingTrace ? (
        <ThinkingTrace
          steps={message.steps}
          thinking={message.thinking}
          isStreaming={isStreaming}
          startedAt={message.createdAt}
          durationMs={message.durationMs}
        />
      ) : (
        isStreaming &&
        !cleanText && (
          <div className="mb-2 py-0.5">
            <PixelLoader label={t('生成中', 'Generating')} startedAt={message.createdAt} compact />
          </div>
        )
      )}

      {cleanText && (
        showPlainText && hasIUI ? (
          renderMarkdownBlock(plainMarkdown, 'plain-md')
        ) : (
          <div className="space-y-3">
            {segments.map((seg, idx) =>
              seg.kind === 'markdown' ? (
                renderMarkdownBlock(seg.content, `md-${idx}`)
              ) : (
                <IntelligentUIBlock
                  key={`iui-${idx}`}
                  widgets={seg.widgets}
                  isClosed={seg.isClosed}
                  paragraphMap={paragraphMap}
                  onCiteClick={onCiteClick}
                  onSeekVideo={isVideo ? onSeekVideo : undefined}
                  onAsk={onFollowUpClick}
                />
              ),
            )}
          </div>
        )
      )}

      {message.status === 'error' && message.error && (
        <div
          className="mt-2 flex items-start gap-2 rounded-[9px] border px-2.5 py-2 text-[12px]"
          style={{
            backgroundColor: 'var(--danger-soft)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--danger)',
          }}
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <div className="min-w-0 flex-1 break-words">{message.error}</div>
        </div>
      )}

      {message.status === 'aborted' && (
        <div
          className="mt-1.5 text-[11.5px]"
          style={{ color: 'var(--text-muted)' }}
        >
          {t('已中止生成', 'Generation stopped')}
        </div>
      )}

      {/* Action & telemetry footer */}
      {!isStreaming && (cleanText || message.status === 'error') && (
        <div
          className="mt-3 pt-1 flex items-center justify-between gap-2 text-[12px]"
          style={{ color: 'var(--text-muted)' }}
        >
          <div className="flex items-center gap-1 shrink-0">
            {cleanText && (
              <button
                type="button"
                onClick={handleCopy}
                className="fm-pressable inline-flex items-center gap-1.5 px-2 py-1 rounded-[7px] whitespace-nowrap hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
                style={{ color: copied ? 'var(--success)' : 'var(--text-secondary)' }}
              >
                {copied ? (
                  <Check strokeWidth={2} className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <Copy strokeWidth={1.85} className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>{copied ? t('已复制', 'Copied') : t('复制', 'Copy')}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onRegenerate(message.id)}
              className="fm-pressable inline-flex items-center gap-1.5 px-2 py-1 rounded-[7px] whitespace-nowrap hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
              style={{ color: 'var(--text-secondary)' }}
            >
              <RotateCcw strokeWidth={1.85} className="w-3.5 h-3.5 shrink-0" />
              <span>{t('重试', 'Retry')}</span>
            </button>
            {hasIUI && (
              <button
                type="button"
                onClick={() => setShowPlainText((v) => !v)}
                className="fm-pressable inline-flex items-center gap-1.5 px-2 py-1 rounded-[7px] whitespace-nowrap hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
                style={{ color: 'var(--text-secondary)' }}
                title={
                  showPlainText
                    ? t('切回智能视图', 'Switch to Intelligent UI')
                    : t('切换为纯文本 Markdown', 'Switch to plain Markdown')
                }
              >
                {showPlainText ? (
                  <LayoutGrid strokeWidth={1.85} className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <FileText strokeWidth={1.85} className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>{showPlainText ? t('视图', 'View') : t('纯文本', 'Text')}</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 text-[11.5px] font-mono-tabular min-w-0 truncate">
            {message.modelLabel && (
              <span className="truncate max-w-[100px]">{message.modelLabel}</span>
            )}
            {totalTokens !== undefined && <span>· {totalTokens.toLocaleString()} tok</span>}
            {message.durationMs !== undefined && (
              <span>· {(message.durationMs / 1000).toFixed(1)}s</span>
            )}
          </div>
        </div>
      )}
    </motion.div>
  );
}
