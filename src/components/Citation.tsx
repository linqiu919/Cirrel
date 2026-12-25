import { useEffect, useRef, useState, type ComponentProps } from 'react';
import { createPortal } from 'react-dom';
import type { PageParagraph } from '../types';
import { formatTimestamp } from '../lib/extractors/common';
import { useI18n } from '../lib/i18n';

const OPEN_DELAY_MS = 220;
const CLOSE_DELAY_MS = 160;
const POPOVER_WIDTH = 380;
const EDGE = 12;

/** Keeps a citation number on the same line as the word before it. */
const WORD_JOINER = '\u2060';

/**
 * The small superscript mark. A <button> is laid out as one block and may wrap to a line of its
 * own; an inline span stays next to the last word.
 */
export function CiteMark(props: ComponentProps<'span'>) {
  return (
    <>
      {WORD_JOINER}
      <span
        {...props}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' && e.key !== ' ') return;
          e.preventDefault();
          e.stopPropagation();
          e.currentTarget.click();
        }}
        className="zephyr-cite"
      />
    </>
  );
}

interface CitationProps {
  index: number;
  para?: PageParagraph;
  /** 1-based source number, only in multi-tab chats */
  sourceIndex?: number;
  sourceTitle?: string;
  onCiteClick: (index: number, snippet?: string, sourceIndex?: number) => void;
}

/** Superscript citation: hover shows the original paragraph, click jumps to it. */
export function Citation({ index, para, sourceIndex, sourceTitle, onCiteClick }: CitationProps) {
  const { t } = useI18n();
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const [copied, setCopied] = useState(false);
  const buttonRef = useRef<HTMLSpanElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const timerRef = useRef<number | undefined>(undefined);

  const time = typeof para?.startTime === 'number' ? formatTimestamp(para.startTime) : null;
  const label = `${sourceIndex ? `${sourceIndex}-` : ''}${time ?? index}`;

  const schedule = (open: boolean) => {
    window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(
      () => {
        setAnchor(open ? (buttonRef.current?.getBoundingClientRect() ?? null) : null);
        if (!open) setCopied(false);
      },
      open ? OPEN_DELAY_MS : CLOSE_DELAY_MS,
    );
  };

  useEffect(() => () => window.clearTimeout(timerRef.current), []);

  useEffect(() => {
    if (!anchor) return;
    const close = (e: Event) => {
      // Long paragraphs scroll inside the popover
      if (e.target instanceof Node && popoverRef.current?.contains(e.target)) return;
      setAnchor(null);
    };
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [anchor]);

  const jump = () => {
    window.clearTimeout(timerRef.current);
    setAnchor(null);
    onCiteClick(index, para?.text, sourceIndex);
  };

  const heading = [
    sourceIndex ? t(`来源 ${sourceIndex}`, `Source ${sourceIndex}`) : '',
    time ? t(`视频 ${time}`, `Video ${time}`) : t(`原文第 ${index} 段`, `Paragraph ${index}`),
    sourceTitle ?? '',
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <>
      <CiteMark
        ref={buttonRef}
        data-open={anchor !== null}
        aria-label={heading}
        onClick={(e) => {
          e.stopPropagation();
          jump();
        }}
        onPointerEnter={(e) => {
          if (para && e.pointerType === 'mouse') schedule(true);
        }}
        onPointerLeave={() => schedule(false)}
      >
        {label}
      </CiteMark>
      {anchor &&
        para &&
        createPortal(
          <div
            ref={popoverRef}
            role="tooltip"
            onClick={(e) => e.stopPropagation()}
            onPointerEnter={() => window.clearTimeout(timerRef.current)}
            onPointerLeave={() => schedule(false)}
            className="ui-pop fixed z-50 px-3.5 pt-3 pb-2 text-[13px] leading-[1.65]"
            style={getPopoverPosition(anchor)}
          >
            <div className="ui-sub truncate">{heading}</div>
            <div className="mt-0.5 max-h-[132px] overflow-y-auto break-words">{para.text}</div>
            <div className="flex justify-end gap-4 mt-1">
              <button
                type="button"
                className="ui-link min-h-[30px]"
                style={{ color: 'var(--text-muted)' }}
                onClick={() => {
                  navigator.clipboard
                    .writeText(para.text)
                    .then(() => setCopied(true))
                    .catch(() => {});
                }}
              >
                {copied ? t('已复制', 'Copied') : t('复制原文', 'Copy text')}
              </button>
              <button type="button" className="ui-link min-h-[30px]" onClick={jump}>
                {time ? t('从这里播放', 'Play from here') : t('在网页中定位', 'Find on page')}
              </button>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

function getPopoverPosition(anchor: DOMRect): React.CSSProperties {
  const width = Math.min(POPOVER_WIDTH, window.innerWidth - EDGE * 2);
  const centered = anchor.left + anchor.width / 2 - width / 2;
  const left = Math.max(EDGE, Math.min(centered, window.innerWidth - EDGE - width));
  const showBelow = anchor.top < window.innerHeight / 2;
  return showBelow
    ? { left, width, top: anchor.bottom + 6 }
    : { left, width, bottom: window.innerHeight - anchor.top + 6 };
}

/** Superscript timestamp that seeks the video. */
export function TimeCitation({
  label,
  seconds,
  onSeek,
}: {
  label: string;
  seconds: number;
  onSeek: (seconds: number) => void;
}) {
  const { t } = useI18n();
  return (
    <CiteMark
      title={t('从这里播放', 'Play from here')}
      onClick={(e) => {
        e.stopPropagation();
        onSeek(seconds);
      }}
    >
      {label}
    </CiteMark>
  );
}
