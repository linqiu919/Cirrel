import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ChevronDown,
  FileText,
  Globe,
  RefreshCw,
  Lock,
  ArrowRight,
  X,
  Trash2,
  ScrollText,
  Settings,
} from 'lucide-react';
import type { PageContext } from '../types';
import { useI18n } from '../lib/i18n';
import { EASE_FUNCTIONAL, SPRING_SNAPPY } from '../lib/motion';

interface PendingTabNotice {
  tabId: number;
  url: string;
  title: string;
  favIconUrl?: string;
}

interface ContextCardProps {
  page: PageContext | null;
  extracting: boolean;
  hasMessages: boolean;
  pendingTab: PendingTabNotice | null;
  onRefresh: () => void;
  onClearChat: () => void;
  onOpenPrompts: () => void;
  onOpenSettings: () => void;
  onSwitchToPendingTab: (autoSummarize: boolean) => void;
  onDismissPendingTab: () => void;
}

function formatCharCount(n: number, isZh: boolean): string {
  if (isZh) {
    if (n >= 1000) return `${(n / 1000).toFixed(1)}k 字`;
    return `${n} 字`;
  }
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k chars`;
  return `${n} chars`;
}

function safeHostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

export function ContextCard({
  page,
  extracting,
  hasMessages,
  pendingTab,
  onRefresh,
  onClearChat,
  onOpenPrompts,
  onOpenSettings,
  onSwitchToPendingTab,
  onDismissPendingTab,
}: ContextCardProps) {
  const { isZh, t } = useI18n();
  const [expanded, setExpanded] = useState(false);

  const host = page?.url ? safeHostname(page.url) : '';
  const estimatedTokens = page ? Math.round(page.charCount / 2.2) : 0;
  const canExpand = Boolean(page && !page.restricted && page.paragraphs.length > 0);

  return (
    <div className="shrink-0">
      {/* Unified single top bar directly beneath Chrome's native side panel header */}
      <div
        className="border-b"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="flex items-center gap-2 pl-5 pr-3 py-2.5">
          <button
            type="button"
            onClick={() => canExpand && setExpanded((v) => !v)}
            disabled={!canExpand}
            title={
              page?.restricted
                ? t(
                    '浏览器受限页面，无法自动读取正文，可直接粘贴文本提问',
                    'Restricted browser page — paste text directly to ask',
                  )
                : page?.title
            }
            className={`flex items-center gap-2.5 min-w-0 flex-1 text-left rounded-[8px] px-1.5 py-1 -mx-1.5 transition-colors ${
              canExpand ? 'cursor-pointer hover:bg-[var(--bg-subtle)]' : 'cursor-default'
            }`}
          >
            <span
              className="w-6 h-6 rounded-[6px] flex items-center justify-center shrink-0 p-[2px]"
              style={{ backgroundColor: 'var(--bg-subtle)' }}
            >
              {page?.favIconUrl ? (
                <img
                  src={page.favIconUrl}
                  alt=""
                  className="w-full h-full object-contain"
                  onError={(e) => {
                    (e.currentTarget as HTMLImageElement).style.display = 'none';
                  }}
                />
              ) : (
                <Globe
                  strokeWidth={1.8}
                  className="w-4 h-4 shrink-0"
                  style={{ color: 'var(--text-muted)' }}
                />
              )}
            </span>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1">
                <span
                  className="text-[13px] font-medium truncate leading-snug"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {extracting
                    ? t('正在提取网页正文...', 'Extracting page content...')
                    : page?.title || t('未绑定网页', 'No active page')}
                </span>
                {canExpand && (
                  <motion.span
                    animate={{ rotate: expanded ? 180 : 0 }}
                    transition={{ duration: 0.16, ease: EASE_FUNCTIONAL }}
                    className="shrink-0"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <ChevronDown strokeWidth={1.85} className="w-3.5 h-3.5" />
                  </motion.span>
                )}
              </div>

              <div
                className="flex items-center gap-1.5 text-[11px] font-mono-tabular leading-tight mt-[1px]"
                style={{ color: 'var(--text-muted)' }}
              >
                {host && <span className="truncate max-w-[120px]">{host}</span>}
                {page && !page.restricted && page.charCount > 0 && (
                  <>
                    <span>·</span>
                    <span>{formatCharCount(page.charCount, isZh)}</span>
                    <span>·</span>
                    <span>
                      {isZh ? `${page.paragraphs.length} 段` : `${page.paragraphs.length} ¶`}
                    </span>
                    {page.truncated && (
                      <span
                        className="px-1 py-[0.5px] rounded text-[10px]"
                        style={{
                          backgroundColor: 'var(--bg-subtle)',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        {t('已截断', 'Trimmed')}
                      </span>
                    )}
                  </>
                )}
                {page?.restricted && (
                  <span
                    className="inline-flex items-center gap-1"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <span>·</span>
                    <Lock strokeWidth={1.85} className="w-3 h-3 shrink-0" />
                    <span>{t('受限页面', 'Restricted')}</span>
                  </span>
                )}
              </div>
            </div>
          </button>

          {/* Right-side utility actions */}
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={onRefresh}
              disabled={extracting}
              title={t('重新提取当前网页正文', 'Re-extract page content')}
              className="fm-pressable inline-flex items-center justify-center w-8 h-8 rounded-[8px] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer disabled:opacity-45"
              style={{ color: 'var(--text-secondary)' }}
            >
              <RefreshCw
                strokeWidth={1.8}
                className={`w-[18px] h-[18px] ${extracting ? 'animate-spin' : ''}`}
              />
            </button>

            {hasMessages && (
              <button
                type="button"
                onClick={onClearChat}
                title={t('清空并开始新对话', 'Clear & start new chat')}
                className="fm-pressable inline-flex items-center justify-center w-8 h-8 rounded-[8px] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
                style={{ color: 'var(--text-secondary)' }}
              >
                <Trash2 strokeWidth={1.8} className="w-[18px] h-[18px]" />
              </button>
            )}

            <button
              type="button"
              onClick={onOpenPrompts}
              title={t('提示词管理', 'Manage prompts')}
              className="fm-pressable inline-flex items-center justify-center w-8 h-8 rounded-[8px] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
              style={{ color: 'var(--text-secondary)' }}
            >
              <ScrollText strokeWidth={1.8} className="w-[18px] h-[18px]" />
            </button>

            <button
              type="button"
              onClick={onOpenSettings}
              title={t('模型与参数设置', 'Models & settings')}
              className="fm-pressable inline-flex items-center justify-center w-8 h-8 rounded-[8px] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
              style={{ color: 'var(--text-secondary)' }}
            >
              <Settings strokeWidth={1.8} className="w-[18px] h-[18px]" />
            </button>
          </div>
        </div>

        <AnimatePresence initial={false}>
          {expanded && canExpand && page && (
            <motion.div
              key="context-preview"
              initial={{ height: 0, opacity: 0 }}
              animate={{
                height: 'auto',
                opacity: 1,
                transition: {
                  height: { duration: 0.22, ease: EASE_FUNCTIONAL },
                  opacity: { duration: 0.16, delay: 0.04 },
                },
              }}
              exit={{
                height: 0,
                opacity: 0,
                transition: {
                  opacity: { duration: 0.1 },
                  height: { duration: 0.18, delay: 0.04, ease: EASE_FUNCTIONAL },
                },
              }}
              className="overflow-hidden border-t"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <div
                className="p-2.5 space-y-2 max-h-48 overflow-y-auto text-[11.5px]"
                style={{ backgroundColor: 'var(--bg-subtle)' }}
              >
                <div
                  className="flex items-center justify-between font-mono-tabular text-[11px]"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <span className="inline-flex items-center gap-1.5">
                    <FileText strokeWidth={1.85} className="w-3.5 h-3.5" />
                    {isZh
                      ? `已提取正文切片 (${page.paragraphs.length})`
                      : `Extracted paragraphs (${page.paragraphs.length})`}
                  </span>
                  <span>
                    {isZh
                      ? `约 ${estimatedTokens.toLocaleString()} tok`
                      : `~${estimatedTokens.toLocaleString()} tok`}
                  </span>
                </div>
                <div className="space-y-1.5">
                  {page.paragraphs.slice(0, 8).map((p) => (
                    <div
                      key={p.index}
                      className="rounded-[7px] px-2 py-1.5 border leading-relaxed"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      <span
                        className="font-mono-tabular text-[10.5px] font-semibold mr-1.5"
                        style={{ color: 'var(--cite-fg)' }}
                      >
                        [{p.index}]
                      </span>
                      <span className="line-clamp-2">{p.text}</span>
                    </div>
                  ))}
                  {page.paragraphs.length > 8 && (
                    <div
                      className="text-center text-[11px] py-0.5"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {isZh
                        ? `其余 ${page.paragraphs.length - 8} 段已同步至上下文`
                        : `${page.paragraphs.length - 8} more paragraphs synced to context`}
                    </div>
                  )}
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Non-intrusive banner when user switches browser tabs while chatting */}
      <AnimatePresence>
        {pendingTab && (
          <motion.div
            key={pendingTab.url}
            initial={{ opacity: 0, y: -6, height: 0 }}
            animate={{
              opacity: 1,
              y: 0,
              height: 'auto',
              transition: SPRING_SNAPPY,
            }}
            exit={{
              opacity: 0,
              y: -4,
              height: 0,
              transition: { duration: 0.16, ease: EASE_FUNCTIONAL },
            }}
            className="overflow-hidden px-3 pt-2"
          >
            <div
              className="flex items-center gap-2 px-2.5 py-1.5 rounded-[9px] border text-[12px]"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                borderColor: 'var(--border-strong)',
              }}
            >
              <span
                className="truncate flex-1"
                style={{ color: 'var(--text-primary)' }}
                title={pendingTab.title}
              >
                {t('新页面：', 'New page: ')}
                {pendingTab.title || safeHostname(pendingTab.url)}
              </span>
              <button
                type="button"
                onClick={() => onSwitchToPendingTab(true)}
                className="fm-pressable inline-flex items-center gap-1 px-2.5 py-1 rounded-[7px] text-[11.5px] font-medium shrink-0 cursor-pointer hover:opacity-90"
                style={{
                  backgroundColor: 'var(--btn-primary-bg)',
                  color: 'var(--btn-primary-fg)',
                }}
              >
                {t('切换总结', 'Switch')}
                <ArrowRight strokeWidth={2} className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={onDismissPendingTab}
                className="p-1 rounded-[6px] hover:bg-[var(--bg-hover)] shrink-0 cursor-pointer"
                style={{ color: 'var(--text-muted)' }}
                title={t('继续留在当前对话', 'Stay in current chat')}
              >
                <X strokeWidth={1.85} className="w-4 h-4" />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
