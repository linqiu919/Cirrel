import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, m } from 'motion/react';
import { Check, Copy, ExternalLink } from 'lucide-react';
import type { TelegraphPublishInfo } from '../types';
import { useI18n } from '../lib/i18n';
import { BACKDROP_VARIANTS, OVERLAY_VARIANTS, SHEET_VARIANTS } from '../lib/motion';
import { sanitizeHttpUrl } from '../lib/webSearchRouting';
import { Segmented } from './settings/primitives';

export type TelegraphPublishScope = 'message' | 'conversation';

interface TelegraphPublishModalProps {
  open: boolean;
  defaultTitle: string;
  defaultAuthorName: string;
  hasMultipleTurns: boolean;
  conversationCount: number;
  existingMessagePublish?: TelegraphPublishInfo;
  existingConversationPublish?: TelegraphPublishInfo;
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
  onClose,
  onPublish,
  onCopyUrl,
}: TelegraphPublishModalProps) {
  const { t } = useI18n();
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
      if (e.key !== 'Escape' || e.isComposing) return;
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
          className="fixed inset-0 z-40 flex items-end justify-center overflow-hidden"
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
            aria-label={t('发布为公开网页', 'Publish as a public page')}
            variants={SHEET_VARIANTS}
            className="ui-pop relative w-full max-w-[520px] max-h-full overflow-y-auto !rounded-b-none !rounded-t-[20px] p-5"
          >
            {safePublishedUrl ? (
              <>
                <h2 className="text-[17px] font-semibold flex items-center gap-2">
                  <Check
                    strokeWidth={2.2}
                    className="w-5 h-5 shrink-0"
                    style={{ color: 'var(--success)' }}
                  />
                  {t('已发布，链接已复制', 'Published, link copied')}
                </h2>
                <a
                  href={safePublishedUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="ui-note mt-4 break-all hover:underline"
                >
                  {safePublishedUrl}
                </a>
                <div className="mt-5 flex gap-2.5">
                  <button
                    type="button"
                    onClick={() => handleCopy(safePublishedUrl)}
                    className="ui-btn fm-pressable flex-1 !px-3"
                  >
                    {copiedUrl ? t('已复制', 'Copied') : t('再复制一次', 'Copy again')}
                  </button>
                  <a
                    href={safePublishedUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="ui-btn ui-btn-pri fm-pressable flex-1 !px-3"
                  >
                    {t('打开网页', 'Open page')}
                  </a>
                </div>
              </>
            ) : (
              <>
                <h2 className="text-[17px] font-semibold">
                  {t('发布为公开网页', 'Publish as a public page')}
                </h2>
                <p className="mt-1 text-[13px]" style={{ color: 'var(--text-muted)' }}>
                  {t(
                    '发布到 Telegra.ph，知道链接的人都能看。发布后不能删除，只能覆盖更新，请不要放私密内容。',
                    'Goes to Telegra.ph, where anyone with the link can read it. Pages cannot be deleted, only overwritten, so leave out anything private.',
                  )}
                </p>

                <div className="mt-4 space-y-4">
                  {hasMultipleTurns && (
                    <Segmented<TelegraphPublishScope>
                      label={t('发布范围', 'What to publish')}
                      disabled={publishing}
                      value={scope}
                      onChange={(next) => {
                        setScope(next);
                        setErrorMsg(null);
                      }}
                      options={[
                        { value: 'message', label: t('这条回答', 'This answer') },
                        {
                          value: 'conversation',
                          label: t(
                            `整段对话，${conversationCount} 条`,
                            `Whole chat, ${conversationCount}`,
                          ),
                        },
                      ]}
                    />
                  )}

                  {safeExistingUrl && (
                    <div className="ui-note !py-1.5 !pr-1.5 !gap-0.5">
                      <span className="min-w-0 flex-1 truncate" title={safeExistingUrl}>
                        <span style={{ color: 'var(--text-muted)' }}>{t('已发布 ', 'Published ')}</span>
                        {safeExistingUrl.replace(/^https?:\/\//, '')}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCopy(safeExistingUrl)}
                        title={t('复制链接', 'Copy link')}
                        aria-label={t('复制链接', 'Copy link')}
                        className="ui-ib ui-ib-sm hover:!bg-[var(--bg-hover)]"
                      >
                        {copiedUrl ? (
                          <Check
                            strokeWidth={2.2}
                            className="w-4 h-4"
                            style={{ color: 'var(--success)' }}
                          />
                        ) : (
                          <Copy strokeWidth={1.6} className="w-4 h-4" />
                        )}
                      </button>
                      <a
                        href={safeExistingUrl}
                        target="_blank"
                        rel="noreferrer"
                        title={t('打开网页', 'Open page')}
                        aria-label={t('打开网页', 'Open page')}
                        className="ui-ib ui-ib-sm hover:!bg-[var(--bg-hover)]"
                      >
                        <ExternalLink strokeWidth={1.6} className="w-4 h-4" />
                      </a>
                    </div>
                  )}

                  <label className="block">
                    <span className="ui-label">{t('标题', 'Title')}</span>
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
                      className="ui-input"
                    />
                  </label>

                  <label className="block">
                    <span className="ui-label">
                      {t('署名', 'Author')}
                      <span className="ui-sub">{t('可不填', 'Optional')}</span>
                    </span>
                    <input
                      type="text"
                      value={authorName}
                      disabled={publishing}
                      maxLength={128}
                      onChange={(e) => setAuthorName(e.target.value)}
                      placeholder="Cirrel"
                      className="ui-input"
                    />
                  </label>

                  {errorMsg && (
                    <div role="alert" className="ui-note ui-note-error break-words">
                      {errorMsg}
                    </div>
                  )}
                </div>

                <div className="mt-5 flex gap-2.5">
                  <button
                    type="button"
                    disabled={publishing}
                    onClick={activeExisting ? () => handleSubmit(true) : onClose}
                    className="ui-btn fm-pressable flex-1 !px-3"
                  >
                    {activeExisting ? t('另发新页', 'New page') : t('取消', 'Cancel')}
                  </button>
                  <button
                    type="button"
                    disabled={publishing || !title.trim()}
                    onClick={() => handleSubmit(false)}
                    className="ui-btn ui-btn-pri fm-pressable flex-[1.4] !px-3"
                  >
                    {publishing
                      ? t('发布中', 'Publishing')
                      : activeExisting
                        ? t('覆盖更新', 'Update page')
                        : t('发布并复制链接', 'Publish and copy link')}
                  </button>
                </div>
              </>
            )}
          </m.div>
        </m.div>
      )}
    </AnimatePresence>
  );
}
