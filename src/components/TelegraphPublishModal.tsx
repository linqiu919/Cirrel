import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, m } from 'motion/react';
import {
  AlertTriangle,
  Check,
  Copy,
  ExternalLink,
  Loader2,
  Send,
  X,
} from 'lucide-react';
import type { TelegraphPublishInfo } from '../types';
import { useI18n } from '../lib/i18n';
import { BACKDROP_VARIANTS, OVERLAY_VARIANTS, POPOVER_VARIANTS } from '../lib/motion';
import { sanitizeHttpUrl } from '../lib/webSearchRouting';

export type TelegraphPublishScope = 'message' | 'conversation';

interface TelegraphPublishModalProps {
  open: boolean;
  defaultTitle: string;
  defaultAuthorName: string;
  hasMultipleTurns: boolean;
  conversationCount: number;
  existingMessagePublish?: TelegraphPublishInfo;
  existingConversationPublish?: TelegraphPublishInfo;
  hasCustomToken: boolean;
  onClose: () => void;
  onPublish: (opts: {
    scope: TelegraphPublishScope;
    title: string;
    authorName: string;
    editPath?: string;
  }) => Promise<{ ok: boolean; url?: string; path?: string; message?: string }>;
  onCopyUrl: (url: string) => void;
}

export function TelegraphPublishModal({
  open,
  defaultTitle,
  defaultAuthorName,
  hasMultipleTurns,
  conversationCount,
  existingMessagePublish,
  existingConversationPublish,
  hasCustomToken,
  onClose,
  onPublish,
  onCopyUrl,
}: TelegraphPublishModalProps) {
  const { isZh, t } = useI18n();
  const [scope, setScope] = useState<TelegraphPublishScope>('message');
  const [title, setTitle] = useState(defaultTitle);
  const [authorName, setAuthorName] = useState(defaultAuthorName);
  const [publishing, setPublishing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [publishedUrl, setPublishedUrl] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const prevOpenRef = useRef(false);
  const copyTimerRef = useRef<number | null>(null);

  // Only reset modal form state on false -> true open transitions so updating the published
  // title in parent state never wipes out the freshly-shown success screen.
  useEffect(() => {
    const wasOpen = prevOpenRef.current;
    prevOpenRef.current = open;
    if (!open || wasOpen) return;
    setScope('message');
    setTitle(defaultTitle);
    setAuthorName(defaultAuthorName);
    setPublishing(false);
    setErrorMsg(null);
    setPublishedUrl(null);
    setCopiedUrl(false);
  }, [open, defaultTitle, defaultAuthorName]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      if (!publishing) onClose();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, publishing, onClose]);

  const activeExisting =
    scope === 'conversation' ? existingConversationPublish : existingMessagePublish;
  const safeExistingUrl = activeExisting?.url ? sanitizeHttpUrl(activeExisting.url) : null;
  const safePublishedUrl = publishedUrl ? sanitizeHttpUrl(publishedUrl) : null;

  const handleSubmit = async (forceNewPage = false) => {
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setErrorMsg(t('请填写文章标题', 'Please enter an article title'));
      return;
    }
    setPublishing(true);
    setErrorMsg(null);
    try {
      const res = await onPublish({
        scope,
        title: cleanTitle,
        authorName: authorName.trim(),
        editPath: forceNewPage ? undefined : activeExisting?.path,
      });
      if (res.ok && res.url) {
        setPublishedUrl(res.url);
      } else {
        setErrorMsg(res.message || t('发布失败，请重试', 'Publish failed. Please retry.'));
      }
    } finally {
      setPublishing(false);
    }
  };

  const handleCopy = (url: string) => {
    onCopyUrl(url);
    setCopiedUrl(true);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedUrl(false);
      copyTimerRef.current = null;
    }, 1600);
  };

  return (
    <AnimatePresence>
      {open && (
        <m.div
          key="telegraph-modal-overlay"
          variants={OVERLAY_VARIANTS}
          initial="initial"
          animate="animate"
          exit="exit"
          className="fixed inset-0 z-40 flex items-center justify-center p-3"
        >
          <m.div
            variants={BACKDROP_VARIANTS}
            onClick={() => !publishing && onClose()}
            className="absolute inset-0"
            style={{ backgroundColor: 'var(--backdrop-scrim)' }}
          />
          <m.div
            role="dialog"
            aria-modal="true"
            aria-label={t('发布到 Telegra.ph', 'Publish to Telegra.ph')}
            variants={POPOVER_VARIANTS}
            className="relative w-full max-w-[380px] rounded-[13px] border overflow-hidden"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-strong)',
              boxShadow: 'var(--shadow-popover)',
            }}
          >
            {/* Header */}
            <div
              className="flex items-center justify-between gap-2 px-3.5 py-2.5 border-b"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <div className="flex items-center gap-2 min-w-0">
                <Send
                  strokeWidth={1.85}
                  className="w-4 h-4 shrink-0"
                  style={{ color: 'var(--text-primary)' }}
                />
                <span
                  className="text-[13px] font-semibold truncate"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {t('发布到 Telegra.ph', 'Publish to Telegra.ph')}
                </span>
                <span
                  className="text-[10px] px-1.5 py-[0.5px] rounded font-medium shrink-0"
                  style={{
                    backgroundColor: 'var(--bg-subtle)',
                    color: 'var(--text-muted)',
                  }}
                >
                  {hasCustomToken ? t('自定义 Token', 'Custom Token') : t('免配置', 'Zero-config')}
                </span>
              </div>
              <button
                type="button"
                disabled={publishing}
                onClick={onClose}
                className="fm-pressable p-1 rounded-[7px] hover:bg-[var(--bg-subtle)] cursor-pointer disabled:opacity-50"
                style={{ color: 'var(--text-muted)' }}
                aria-label={t('关闭', 'Close')}
              >
                <X strokeWidth={1.9} className="w-4 h-4" />
              </button>
            </div>

            {safePublishedUrl ? (
              <div className="p-3.5 space-y-3">
                <div className="flex items-center gap-2 text-[12.5px] font-medium" style={{ color: 'var(--success)' }}>
                  <Check strokeWidth={2.2} className="w-4 h-4 shrink-0" />
                  <span>{t('已发布并自动复制链接', 'Published & link copied')}</span>
                </div>

                <a
                  href={safePublishedUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="block rounded-[9px] border px-2.5 py-2 text-[12px] font-mono-tabular break-all hover:bg-[var(--bg-subtle)] transition-colors"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--cite-fg)',
                  }}
                >
                  {safePublishedUrl}
                </a>

                <div className="flex items-center gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={() => handleCopy(safePublishedUrl)}
                    className="fm-pressable flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 rounded-[8px] border text-[12px] font-medium hover:bg-[var(--bg-subtle)] cursor-pointer"
                    style={{
                      borderColor: 'var(--border-strong)',
                      color: copiedUrl ? 'var(--success)' : 'var(--text-primary)',
                    }}
                  >
                    {copiedUrl ? (
                      <Check strokeWidth={2} className="w-3.5 h-3.5" />
                    ) : (
                      <Copy strokeWidth={1.85} className="w-3.5 h-3.5" />
                    )}
                    <span>{copiedUrl ? t('已复制', 'Copied') : t('复制链接', 'Copy Link')}</span>
                  </button>
                  <a
                    href={safePublishedUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="fm-pressable flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 rounded-[8px] text-[12px] font-medium hover:opacity-90"
                    style={{
                      backgroundColor: 'var(--btn-primary-bg)',
                      color: 'var(--btn-primary-fg)',
                    }}
                  >
                    <ExternalLink strokeWidth={1.9} className="w-3.5 h-3.5" />
                    <span>{t('打开页面', 'Open Page')}</span>
                  </a>
                </div>
              </div>
            ) : (
              <div className="p-3.5 space-y-3">
                {/* Publish Scope */}
                {hasMultipleTurns && (
                  <div className="space-y-1">
                    <div className="text-[11.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                      {t('发布范围', 'Publish Scope')}
                    </div>
                    <div
                      className="grid grid-cols-2 p-0.5 rounded-[8px]"
                      style={{ backgroundColor: 'var(--bg-subtle)' }}
                    >
                      {(
                        [
                          { id: 'message', label: t('仅本条总结', 'This reply only') },
                          {
                            id: 'conversation',
                            label: isZh
                              ? `整段对话 (${conversationCount} 条)`
                              : `Full chat (${conversationCount})`,
                          },
                        ] as const
                      ).map((opt) => {
                        const active = scope === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            disabled={publishing}
                            onClick={() => {
                              setScope(opt.id);
                              setErrorMsg(null);
                            }}
                            className="py-1 rounded-[6px] text-[12px] font-medium cursor-pointer transition-colors"
                            style={{
                              backgroundColor: active ? 'var(--bg-surface)' : 'transparent',
                              color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                              boxShadow: active ? '0 1px 2px rgba(0,0,0,0.06)' : 'none',
                            }}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Existing Published Link Bar */}
                {safeExistingUrl && (
                  <div
                    className="rounded-[9px] border px-2.5 py-2 flex items-center justify-between gap-2 text-[11.5px]"
                    style={{
                      backgroundColor: 'var(--bg-canvas)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <a
                      href={safeExistingUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="min-w-0 flex-1 truncate hover:underline font-mono-tabular"
                      style={{ color: 'var(--cite-fg)' }}
                      title={safeExistingUrl}
                    >
                      {safeExistingUrl.replace(/^https?:\/\//, '')}
                    </a>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleCopy(safeExistingUrl)}
                        className="fm-pressable p-1 rounded hover:bg-[var(--bg-subtle)] cursor-pointer"
                        style={{ color: copiedUrl ? 'var(--success)' : 'var(--text-muted)' }}
                        title={t('复制已发布链接', 'Copy existing link')}
                      >
                        {copiedUrl ? (
                          <Check strokeWidth={2} className="w-3.5 h-3.5" />
                        ) : (
                          <Copy strokeWidth={1.85} className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <a
                        href={safeExistingUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="fm-pressable p-1 rounded hover:bg-[var(--bg-subtle)]"
                        style={{ color: 'var(--text-muted)' }}
                        title={t('打开已发布页面', 'Open existing page')}
                      >
                        <ExternalLink strokeWidth={1.85} className="w-3.5 h-3.5" />
                      </a>
                    </div>
                  </div>
                )}

                {/* Title */}
                <div className="space-y-1">
                  <label className="text-[11.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    {t('文章标题', 'Page Title')}
                  </label>
                  <input
                    type="text"
                    value={title}
                    disabled={publishing}
                    maxLength={256}
                    onChange={(e) => setTitle(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        handleSubmit(false);
                      }
                    }}
                    placeholder={t('输入分享标题...', 'Enter share title...')}
                    className="w-full rounded-[8px] border px-2.5 py-1.5 text-[12.5px] outline-none focus:border-[var(--accent-border)]"
                    style={{
                      backgroundColor: 'var(--bg-canvas)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </div>

                {/* Author */}
                <div className="space-y-1">
                  <label className="text-[11.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    {t('署名（可选）', 'Author Name (Optional)')}
                  </label>
                  <input
                    type="text"
                    value={authorName}
                    disabled={publishing}
                    maxLength={128}
                    onChange={(e) => setAuthorName(e.target.value)}
                    placeholder="Cirrel"
                    className="w-full rounded-[8px] border px-2.5 py-1.5 text-[12.5px] outline-none focus:border-[var(--accent-border)]"
                    style={{
                      backgroundColor: 'var(--bg-canvas)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </div>

                {/* Public privacy notice */}
                <div
                  className="rounded-[8px] border px-2.5 py-2 flex items-start gap-2 text-[11px] leading-relaxed"
                  style={{
                    backgroundColor: 'color-mix(in srgb, var(--warning) 8%, transparent)',
                    borderColor: 'color-mix(in srgb, var(--warning) 24%, transparent)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <AlertTriangle
                    strokeWidth={1.85}
                    className="w-3.5 h-3.5 shrink-0 mt-0.5"
                    style={{ color: 'var(--warning)' }}
                  />
                  <span>
                    {t(
                      '内容将发布为 Telegra.ph 公开网页且不支持彻底删除（仅可覆盖更新），请勿发布私密或内部敏感内容。',
                      'Published pages on Telegra.ph are public and cannot be deleted (only overwritten). Avoid sensitive or private content.',
                    )}
                  </span>
                </div>

                {errorMsg && (
                  <div
                    className="rounded-[8px] border px-2.5 py-1.5 text-[11.5px] break-words"
                    style={{
                      backgroundColor: 'var(--danger-soft)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--danger)',
                    }}
                  >
                    {errorMsg}
                  </div>
                )}

                {/* Actions */}
                <div className="flex items-center gap-2 pt-0.5">
                  {activeExisting && (
                    <button
                      type="button"
                      disabled={publishing}
                      onClick={() => handleSubmit(true)}
                      className="fm-pressable px-2.5 py-1.5 rounded-[8px] border text-[12px] font-medium hover:bg-[var(--bg-subtle)] cursor-pointer disabled:opacity-55 shrink-0"
                      style={{
                        borderColor: 'var(--border-strong)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      {t('另发新页', 'New Page')}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={publishing || !title.trim()}
                    onClick={() => handleSubmit(false)}
                    className="fm-pressable flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 rounded-[8px] text-[12px] font-medium cursor-pointer hover:opacity-90 disabled:opacity-55"
                    style={{
                      backgroundColor: 'var(--btn-primary-bg)',
                      color: 'var(--btn-primary-fg)',
                    }}
                  >
                    {publishing ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Send strokeWidth={1.9} className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {publishing
                        ? t('发布中...', 'Publishing...')
                        : activeExisting
                          ? t('覆盖更新原页', 'Update Existing Page')
                          : t('发布并复制链接', 'Publish & Copy Link')}
                    </span>
                  </button>
                </div>
              </div>
            )}
          </m.div>
        </m.div>
      )}
    </AnimatePresence>
  );
}
