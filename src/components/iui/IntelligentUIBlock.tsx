import React, { useMemo, useState } from 'react';
import { m } from 'motion/react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  Columns2,
  LayoutList,
  MessageSquarePlus,
  Minus,
  Play,
  Search,
  ThumbsDown,
  ThumbsUp,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import type {
  IUIBreakdownWidget,
  IUIChartWidget,
  IUIChecklistWidget,
  IUICompareWidget,
  IUIMetricsWidget,
  IUIProsConsWidget,
  IUISemanticTone,
  IUITableWidget,
  IUITabsWidget,
  IUITimelineWidget,
  IUIViewStateEntry,
  IUIWidget,
  PageParagraph,
} from '../../types';
import { EASE_FUNCTIONAL, LIST_ITEM_VARIANTS } from '../../lib/motion';
import { useI18n } from '../../lib/i18n';
import { formatTimestamp, parseTimestampToSeconds } from '../../lib/extractors/common';

interface SharedWidgetCallbacks {
  messageId: string;
  widgetKeyPrefix: string;
  paragraphMap: Map<number, PageParagraph>;
  onCiteClick: (index: number, snippet?: string) => void;
  onSeekVideo?: (seconds: number) => void;
  onAsk: (question: string) => void;
  onViewStateChange?: (entry: IUIViewStateEntry) => void;
}

const TONE_MAP: Record<
  IUISemanticTone,
  { fg: string; bg: string; solid: string; border: string }
> = {
  accent: {
    fg: 'var(--cite-fg)',
    bg: 'var(--cite-bg)',
    solid: 'var(--cite-fg)',
    border: 'var(--cite-border)',
  },
  success: {
    fg: 'var(--success)',
    bg: 'var(--success-soft)',
    solid: 'var(--success)',
    border: 'var(--border-subtle)',
  },
  warning: {
    fg: 'var(--warning)',
    bg: 'var(--warning-soft)',
    solid: 'var(--warning)',
    border: 'var(--border-subtle)',
  },
  danger: {
    fg: 'var(--danger)',
    bg: 'var(--danger-soft)',
    solid: 'var(--danger)',
    border: 'var(--border-subtle)',
  },
  neutral: {
    fg: 'var(--text-secondary)',
    bg: 'var(--bg-subtle)',
    solid: 'var(--text-muted)',
    border: 'var(--border-subtle)',
  },
};

const PALETTE_CYCLE: IUISemanticTone[] = ['accent', 'success', 'warning', 'danger', 'neutral'];

function getToneStyle(tone?: IUISemanticTone, fallbackIdx = 0) {
  return TONE_MAP[tone ?? PALETTE_CYCLE[fallbackIdx % PALETTE_CYCLE.length]];
}

/* ---------- Shared Primitives ---------- */

function CitePill({
  index,
  paragraphMap,
  onCiteClick,
}: {
  index?: number;
  paragraphMap: Map<number, PageParagraph>;
  onCiteClick: (index: number, snippet?: string) => void;
}) {
  const { isZh } = useI18n();
  if (!index) return null;
  const para = paragraphMap.get(index);
  const hasTimestamp = typeof para?.startTime === 'number';
  const tsLabel = hasTimestamp ? formatTimestamp(para!.startTime!) : null;
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onCiteClick(index, para?.text);
      }}
      title={
        hasTimestamp && tsLabel
          ? isZh
            ? `跳转视频至 ${tsLabel}：${para!.text.slice(0, 80)}`
            : `Seek video to ${tsLabel}: ${para!.text.slice(0, 80)}`
          : para
            ? isZh
              ? `定位到原网页第 ${index} 段：${para.text.slice(0, 80)}`
              : `Jump to paragraph ${index}: ${para.text.slice(0, 80)}`
            : isZh
              ? `定位到第 ${index} 段`
              : `Jump to paragraph ${index}`
      }
      className={
        hasTimestamp
          ? 'fm-pressable zephyr-seek-pill inline-flex items-center justify-center gap-[3px] px-[5.5px] py-[0.5px] rounded-[5px] font-mono-tabular text-[10px] font-semibold leading-tight cursor-pointer shrink-0 align-baseline'
          : 'fm-pressable zephyr-cite-pill inline-flex items-center justify-center px-[5.5px] py-[0.5px] rounded-[5px] font-mono-tabular text-[10px] font-semibold leading-tight cursor-pointer shrink-0 align-baseline'
      }
    >
      {hasTimestamp && <Play strokeWidth={2.2} className="w-[8px] h-[8px] fill-current shrink-0" />}
      <span>{tsLabel ?? index}</span>
    </button>
  );
}

/**
 * Lightweight, safe inline rich-text renderer for IUI widget text:
 * supports **bold**, `inline code`, [n] clickable citations, [mm:ss] video seek pills, and multi-line lists.
 */
function renderInlineTokens(
  text: string,
  paragraphMap: Map<number, PageParagraph>,
  onCiteClick: (index: number, snippet?: string) => void,
  onSeekVideo?: (seconds: number) => void,
  keyPrefix = 'rt',
): React.ReactNode[] {
  const tokenRe = /(\*\*[^*]+\*\*|`[^`]+`|\[\d{1,2}:\d{2}(?::\d{2})?\]|\[\d{1,4}\])/g;
  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let seq = 0;

  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    const k = `${keyPrefix}-${seq++}`;
    if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong key={k} className="font-semibold">
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={k}
          className="px-1 py-[0.5px] rounded-[4px] font-mono-tabular text-[0.9em]"
          style={{
            backgroundColor: 'var(--bg-subtle)',
            color: 'var(--text-primary)',
          }}
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith('[') && token.endsWith(']')) {
      const inner = token.slice(1, -1);
      if (/^\d+$/.test(inner)) {
        const idx = Number(inner);
        if (paragraphMap.has(idx)) {
          nodes.push(
            <span key={k} className="mx-0.5 inline-flex align-baseline">
              <CitePill index={idx} paragraphMap={paragraphMap} onCiteClick={onCiteClick} />
            </span>,
          );
        } else {
          nodes.push(token);
        }
      } else {
        const sec = parseTimestampToSeconds(inner);
        if (sec !== null && onSeekVideo) {
          nodes.push(
            <button
              key={k}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onSeekVideo(sec);
              }}
              className="fm-pressable zephyr-seek-pill mx-0.5 inline-flex items-center gap-[3px] px-[5px] py-[0.5px] rounded-[5px] font-mono-tabular text-[10px] font-semibold leading-tight cursor-pointer align-baseline"
            >
              <Play strokeWidth={2.2} className="w-[8px] h-[8px] fill-current shrink-0" />
              <span>{inner}</span>
            </button>,
          );
        } else {
          nodes.push(token);
        }
      }
    }
    lastIndex = tokenRe.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

function InlineRichText({
  text,
  paragraphMap,
  onCiteClick,
  onSeekVideo,
  multiline = false,
}: {
  text: string;
  paragraphMap: Map<number, PageParagraph>;
  onCiteClick: (index: number, snippet?: string) => void;
  onSeekVideo?: (seconds: number) => void;
  multiline?: boolean;
}) {
  if (!multiline || !text.includes('\n')) {
    return <>{renderInlineTokens(text, paragraphMap, onCiteClick, onSeekVideo)}</>;
  }
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  return (
    <div className="space-y-1.5">
      {lines.map((line, i) => {
        const bulletMatch = line.match(/^[-*•]\s+(.*)$/);
        if (bulletMatch) {
          return (
            <div key={i} className="flex items-start gap-1.5">
              <span
                className="w-1 h-1 rounded-full shrink-0 mt-[7px]"
                style={{ backgroundColor: 'var(--text-muted)' }}
              />
              <span className="min-w-0 flex-1">
                {renderInlineTokens(bulletMatch[1], paragraphMap, onCiteClick, onSeekVideo, `l-${i}`)}
              </span>
            </div>
          );
        }
        return (
          <div key={i}>
            {renderInlineTokens(line, paragraphMap, onCiteClick, onSeekVideo, `l-${i}`)}
          </div>
        );
      })}
    </div>
  );
}

function SemanticBadge({
  label,
  tone = 'neutral',
}: {
  label: string;
  tone?: IUISemanticTone;
}) {
  const s = TONE_MAP[tone];
  return (
    <span
      className="inline-flex items-center px-1.5 py-[1px] rounded-[5px] text-[10px] font-medium shrink-0 leading-snug"
      style={{ backgroundColor: s.bg, color: s.fg }}
    >
      {label}
    </span>
  );
}

function WidgetShell({
  title,
  subtitle,
  right,
  streaming,
  children,
}: {
  title?: string;
  subtitle?: string;
  right?: React.ReactNode;
  streaming?: boolean;
  children: React.ReactNode;
}) {
  const { t } = useI18n();
  const hasHeader = Boolean(title || subtitle || right);
  return (
    <div
      className="rounded-[12px] border overflow-hidden transition-colors"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: streaming ? 'var(--accent-border)' : 'var(--border-subtle)',
      }}
    >
      {hasHeader && (
        <div
          className="flex items-start justify-between gap-2 px-3 py-2 border-b"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="min-w-0 flex-1">
            {title && (
              <div
                className="text-[12.5px] font-semibold leading-snug truncate"
                style={{ color: 'var(--text-primary)' }}
              >
                {title}
              </div>
            )}
            {subtitle && (
              <div
                className="text-[11px] leading-snug mt-0.5 line-clamp-2"
                style={{ color: 'var(--text-muted)' }}
              >
                {subtitle}
              </div>
            )}
          </div>
          {right && <div className="shrink-0 flex items-center gap-1.5">{right}</div>}
        </div>
      )}
      {children}
      {streaming && (
        <div
          className="px-3 py-1 border-t flex items-center gap-1.5 text-[10.5px]"
          style={{
            borderColor: 'var(--border-subtle)',
            backgroundColor: 'var(--bg-subtle)',
            color: 'var(--text-muted)',
          }}
        >
          <span
            className="w-1.5 h-1.5 rounded-full animate-pulse"
            style={{ backgroundColor: 'var(--cite-fg)' }}
          />
          <span>{t('正在生成视图内容…', 'Building interactive view…')}</span>
        </div>
      )}
    </div>
  );
}

/* ---------- 1. Compare Card (Interactive Multi-Option Selector + Matrix) ---------- */

function CompareCard({
  widget,
  messageId,
  widgetKeyPrefix,
  paragraphMap,
  onCiteClick,
  onSeekVideo,
  onAsk,
  onViewStateChange,
  streaming,
}: { widget: IUICompareWidget; streaming?: boolean } & SharedWidgetCallbacks) {
  const { isZh, t } = useI18n();
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [matrixMode, setMatrixMode] = useState(false);

  const safeIdx = Math.min(selectedIdx, Math.max(0, widget.options.length - 1));
  const current = widget.options[safeIdx] || widget.options[0];

  const allSpecLabels = useMemo(() => {
    const labels: string[] = [];
    const seen = new Set<string>();
    for (const opt of widget.options) {
      for (const spec of opt.specs) {
        if (!seen.has(spec.label)) {
          seen.add(spec.label);
          labels.push(spec.label);
        }
      }
    }
    return labels;
  }, [widget.options]);

  const handleSelectOption = (idx: number) => {
    setSelectedIdx(idx);
    setMatrixMode(false);
    const chosen = widget.options[idx];
    if (chosen && onViewStateChange) {
      onViewStateChange({
        messageId,
        widgetKey: `${widgetKeyPrefix}:compare`,
        widgetTitle: widget.title || t('方案对比', 'Comparison'),
        summary: isZh ? `当前选中方案「${chosen.name}」` : `Selected option "${chosen.name}"`,
        updatedAt: Date.now(),
      });
    }
  };

  return (
    <WidgetShell
      title={widget.title}
      subtitle={widget.subtitle}
      streaming={streaming}
      right={
        widget.options.length >= 2 && allSpecLabels.length > 0 ? (
          <button
            type="button"
            onClick={() => setMatrixMode((v) => !v)}
            className="fm-pressable inline-flex items-center gap-1 px-2 py-0.5 rounded-[6px] text-[11px] font-medium cursor-pointer transition-colors hover:bg-[var(--bg-subtle)]"
            style={{
              color: matrixMode ? 'var(--cite-fg)' : 'var(--text-secondary)',
              backgroundColor: matrixMode ? 'var(--cite-bg)' : 'transparent',
            }}
            title={matrixMode ? t('切回单方案聚焦视图', 'Switch to focused view') : t('并排全览所有方案', 'Compare all side by side')}
          >
            {matrixMode ? (
              <LayoutList strokeWidth={1.85} className="w-3 h-3" />
            ) : (
              <Columns2 strokeWidth={1.85} className="w-3 h-3" />
            )}
            <span>{matrixMode ? t('聚焦', 'Focus') : t('全览', 'All')}</span>
          </button>
        ) : undefined
      }
    >
      {matrixMode ? (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-[11.5px]">
            <thead>
              <tr style={{ backgroundColor: 'var(--bg-subtle)' }}>
                <th
                  className="text-left font-medium px-2.5 py-1.5 border-b whitespace-nowrap"
                  style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}
                >
                  {t('维度', 'Dimension')}
                </th>
                {widget.options.map((opt, idx) => (
                  <th
                    key={`${opt.name}-${idx}`}
                    className="text-left font-semibold px-2.5 py-1.5 border-b whitespace-nowrap cursor-pointer hover:underline"
                    style={{
                      borderColor: 'var(--border-subtle)',
                      color: idx === safeIdx ? 'var(--cite-fg)' : 'var(--text-primary)',
                    }}
                    onClick={() => handleSelectOption(idx)}
                  >
                    <span>{opt.name}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {allSpecLabels.map((label) => (
                <tr key={label} className="hover:bg-[var(--bg-subtle)] transition-colors">
                  <td
                    className="px-2.5 py-1.5 border-b font-medium whitespace-nowrap"
                    style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
                  >
                    {label}
                  </td>
                  {widget.options.map((opt, idx) => {
                    const matched = opt.specs.find((s) => s.label === label);
                    return (
                      <td
                        key={`${opt.name}-${label}-${idx}`}
                        className="px-2.5 py-1.5 border-b font-mono-tabular align-top"
                        style={{
                          borderColor: 'var(--border-subtle)',
                          color: idx === safeIdx ? 'var(--text-primary)' : 'var(--text-secondary)',
                          backgroundColor: idx === safeIdx ? 'var(--accent-soft)' : undefined,
                        }}
                      >
                        {matched ? (
                          <InlineRichText
                            text={matched.value}
                            paragraphMap={paragraphMap}
                            onCiteClick={onCiteClick}
                            onSeekVideo={onSeekVideo}
                          />
                        ) : (
                          '—'
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="p-2.5 space-y-2.5">
          {/* Segmented option switcher */}
          {widget.options.length > 1 && (
            <div
              className="flex flex-wrap gap-1 p-1 rounded-[9px]"
              style={{ backgroundColor: 'var(--bg-subtle)' }}
            >
              {widget.options.map((opt, idx) => {
                const active = idx === safeIdx;
                return (
                  <button
                    key={`${opt.name}-${idx}`}
                    type="button"
                    onClick={() => handleSelectOption(idx)}
                    className="fm-pressable flex-1 min-w-[82px] inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-[7px] text-[12px] cursor-pointer transition-all"
                    style={{
                      backgroundColor: active ? 'var(--bg-surface)' : 'transparent',
                      color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                      fontWeight: active ? 600 : 500,
                      boxShadow: active ? '0 1px 2px rgba(15, 23, 42, 0.08)' : 'none',
                    }}
                  >
                    <span className="truncate">{opt.name}</span>
                    {opt.badge && (
                      <SemanticBadge label={opt.badge} tone={opt.badgeTone || 'accent'} />
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {/* Focused option card */}
          {current && (
            <div className="space-y-2.5 px-0.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1 space-y-1">
                  {widget.options.length === 1 && (
                    <div className="flex items-center gap-1.5">
                      <span
                        className="text-[13px] font-semibold"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        {current.name}
                      </span>
                      {current.badge && (
                        <SemanticBadge label={current.badge} tone={current.badgeTone || 'accent'} />
                      )}
                    </div>
                  )}
                  {current.summary && (
                    <div
                      className="text-[12.5px] leading-relaxed"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      <InlineRichText
                        text={current.summary}
                        paragraphMap={paragraphMap}
                        onCiteClick={onCiteClick}
                        onSeekVideo={onSeekVideo}
                      />
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-1 shrink-0 pt-0.5">
                  <CitePill
                    index={current.cite}
                    paragraphMap={paragraphMap}
                    onCiteClick={onCiteClick}
                  />
                  <button
                    type="button"
                    onClick={() =>
                      onAsk(
                        isZh
                          ? `请针对「${current.name}」详细分析适用场景、优势与潜在风险`
                          : `Analyze "${current.name}" in more detail — best use cases, strengths, and caveats`,
                      )
                    }
                    title={t('针对此方案追问', 'Ask about this option')}
                    className="fm-pressable p-1 rounded-[6px] hover:bg-[var(--bg-subtle)] cursor-pointer"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <MessageSquarePlus strokeWidth={1.85} className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Specs grid */}
              {current.specs.length > 0 && (
                <div
                  className={`grid gap-1.5 ${
                    current.specs.length === 1 ? 'grid-cols-1' : 'grid-cols-2'
                  }`}
                >
                  {current.specs.map((spec, sIdx) => (
                    <div
                      key={`${spec.label}-${sIdx}`}
                      className="rounded-[8px] px-2.5 py-2"
                      style={{ backgroundColor: 'var(--bg-subtle)' }}
                    >
                      <div
                        className="text-[10.5px] leading-tight truncate"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {spec.label}
                      </div>
                      <div
                        className="text-[12.5px] font-semibold font-mono-tabular leading-snug mt-0.5 break-words"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        <InlineRichText
                          text={spec.value}
                          paragraphMap={paragraphMap}
                          onCiteClick={onCiteClick}
                          onSeekVideo={onSeekVideo}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Highlights */}
              {current.highlights && current.highlights.length > 0 && (
                <ul className="space-y-1">
                  {current.highlights.map((h, hIdx) => (
                    <li
                      key={hIdx}
                      className="flex items-start gap-1.5 text-[12px] leading-relaxed"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      <Check
                        strokeWidth={2.3}
                        className="w-3.5 h-3.5 shrink-0 mt-[3px]"
                        style={{ color: 'var(--success)' }}
                      />
                      <span className="min-w-0 flex-1">
                        <InlineRichText
                          text={h}
                          paragraphMap={paragraphMap}
                          onCiteClick={onCiteClick}
                          onSeekVideo={onSeekVideo}
                        />
                      </span>
                    </li>
                  ))}
                </ul>
              )}

              {/* Caveat */}
              {current.caveat && (
                <div
                  className="flex items-start gap-1.5 rounded-[8px] px-2.5 py-1.5 text-[11.5px] leading-relaxed"
                  style={{
                    backgroundColor: 'var(--warning-soft)',
                    color: 'var(--warning)',
                  }}
                >
                  <AlertTriangle strokeWidth={1.9} className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span className="min-w-0 flex-1">
                    <InlineRichText
                      text={current.caveat}
                      paragraphMap={paragraphMap}
                      onCiteClick={onCiteClick}
                      onSeekVideo={onSeekVideo}
                    />
                  </span>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </WidgetShell>
  );
}

/* ---------- 2. Breakdown Card (Stacked Proportional Bar + Stance Focus) ---------- */

function BreakdownCard({
  widget,
  messageId,
  widgetKeyPrefix,
  paragraphMap,
  onCiteClick,
  onSeekVideo,
  onAsk,
  onViewStateChange,
  streaming,
}: { widget: IUIBreakdownWidget; streaming?: boolean } & SharedWidgetCallbacks) {
  const { isZh, t } = useI18n();
  const [activeIdx, setActiveIdx] = useState(0);

  const total = useMemo(
    () => Math.max(widget.segments.reduce((sum, s) => sum + Math.max(0, s.value), 0), 0.0001),
    [widget.segments],
  );
  const safeIdx = Math.min(activeIdx, Math.max(0, widget.segments.length - 1));
  const focused = widget.segments[safeIdx] || widget.segments[0];
  const unit = widget.unit || '';

  const handleSelectSegment = (idx: number) => {
    setActiveIdx(idx);
    const seg = widget.segments[idx];
    if (seg && onViewStateChange) {
      const pct = Math.round((seg.value / total) * 100);
      onViewStateChange({
        messageId,
        widgetKey: `${widgetKeyPrefix}:breakdown`,
        widgetTitle: widget.title || t('分布概览', 'Breakdown'),
        summary: isZh
          ? `当前聚焦「${seg.label} (${unit ? `${seg.value}${unit}` : `${pct}%`})」`
          : `Focused on "${seg.label} (${unit ? `${seg.value}${unit}` : `${pct}%`})"`,
        updatedAt: Date.now(),
      });
    }
  };

  return (
    <WidgetShell title={widget.title} subtitle={widget.subtitle} streaming={streaming}>
      <div className="p-3 space-y-2.5">
        {/* Stacked proportional bar */}
        <div
          className="flex h-2.5 w-full rounded-full overflow-hidden gap-[2px]"
          style={{ backgroundColor: 'var(--bg-subtle)' }}
        >
          {widget.segments.map((seg, idx) => {
            const pct = Math.max(4, (seg.value / total) * 100);
            const tone = getToneStyle(seg.tone, idx);
            const active = idx === safeIdx;
            return (
              <button
                key={`${seg.label}-${idx}`}
                type="button"
                onClick={() => handleSelectSegment(idx)}
                title={`${seg.label}: ${seg.value}${unit}`}
                style={{
                  width: `${pct}%`,
                  backgroundColor: tone.solid,
                  opacity: active ? 1 : 0.42,
                }}
                className="h-full transition-all duration-200 cursor-pointer first:rounded-l-full last:rounded-r-full"
              />
            );
          })}
        </div>

        {/* Interactive legend pills */}
        <div className="flex flex-wrap gap-1.5">
          {widget.segments.map((seg, idx) => {
            const pct = Math.round((seg.value / total) * 100);
            const tone = getToneStyle(seg.tone, idx);
            const active = idx === safeIdx;
            return (
              <button
                key={`${seg.label}-${idx}`}
                type="button"
                onClick={() => handleSelectSegment(idx)}
                className="fm-pressable inline-flex items-center gap-1.5 px-2 py-1 rounded-[7px] border text-[11.5px] cursor-pointer transition-colors"
                style={{
                  backgroundColor: active ? tone.bg : 'transparent',
                  borderColor: active ? tone.border : 'var(--border-subtle)',
                  color: active ? tone.fg : 'var(--text-secondary)',
                  fontWeight: active ? 600 : 500,
                }}
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: tone.solid }}
                />
                <span>{seg.label}</span>
                <span className="font-mono-tabular opacity-85">
                  {unit ? `${seg.value}${unit}` : `${pct}%`}
                </span>
              </button>
            );
          })}
        </div>

        {/* Focused segment detail card */}
        {focused && (focused.detail || focused.cite) && (
          <div
            className="rounded-[9px] px-2.5 py-2 flex items-start justify-between gap-2 text-[12.5px] leading-relaxed"
            style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-primary)' }}
          >
            <div className="min-w-0 flex-1">
              {focused.detail && (
                <InlineRichText
                  text={focused.detail}
                  paragraphMap={paragraphMap}
                  onCiteClick={onCiteClick}
                  onSeekVideo={onSeekVideo}
                  multiline
                />
              )}
            </div>
            <div className="flex items-center gap-1 shrink-0 pt-0.5">
              <CitePill
                index={focused.cite}
                paragraphMap={paragraphMap}
                onCiteClick={onCiteClick}
              />
              <button
                type="button"
                onClick={() =>
                  onAsk(
                    isZh
                      ? `请展开说说关于「${focused.label}」的具体论据和代表性细节`
                      : `Elaborate on the key arguments and details behind "${focused.label}"`,
                  )
                }
                title={t('针对此观点追问', 'Ask about this perspective')}
                className="fm-pressable p-1 rounded-[6px] hover:bg-[var(--bg-hover)] cursor-pointer"
                style={{ color: 'var(--text-muted)' }}
              >
                <MessageSquarePlus strokeWidth={1.85} className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </WidgetShell>
  );
}

/* ---------- 3. Metrics Card (Refined Surface Hierarchy) ---------- */

function MetricsCard({
  widget,
  paragraphMap,
  onCiteClick,
  onSeekVideo,
  onAsk,
  streaming,
}: { widget: IUIMetricsWidget; streaming?: boolean } & SharedWidgetCallbacks) {
  const { isZh, t } = useI18n();
  return (
    <WidgetShell title={widget.title} streaming={streaming}>
      <div
        className={`grid gap-2 p-2.5 ${
          widget.items.length === 1
            ? 'grid-cols-1'
            : widget.items.length >= 3
              ? 'grid-cols-2 sm:grid-cols-3'
              : 'grid-cols-2'
        }`}
      >
        {widget.items.map((item, idx) => {
          const trendColor =
            item.trend === 'up'
              ? 'var(--success)'
              : item.trend === 'down'
                ? 'var(--danger)'
                : 'var(--text-muted)';
          const trendBg =
            item.trend === 'up'
              ? 'var(--success-soft)'
              : item.trend === 'down'
                ? 'var(--danger-soft)'
                : 'var(--bg-surface)';

          return (
            <div
              key={`${item.label}-${idx}`}
              className="group/metric relative rounded-[9px] px-2.5 py-2 flex flex-col justify-between gap-1 transition-colors"
              style={{ backgroundColor: 'var(--bg-subtle)' }}
            >
              <div className="flex items-start justify-between gap-1">
                <span
                  className="text-[11px] leading-snug line-clamp-2"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  {item.label}
                </span>
                <div className="flex items-center gap-1 shrink-0">
                  <CitePill
                    index={item.cite}
                    paragraphMap={paragraphMap}
                    onCiteClick={onCiteClick}
                  />
                  <button
                    type="button"
                    onClick={() =>
                      onAsk(
                        isZh
                          ? `请进一步解释「${item.label}（${item.value}）」的背景与依据`
                          : `Please explain the context and evidence behind "${item.label} (${item.value})"`,
                      )
                    }
                    title={t('针对此指标追问', 'Ask about this metric')}
                    className="opacity-0 group-hover/metric:opacity-100 transition-opacity p-0.5 rounded hover:bg-[var(--bg-hover)] cursor-pointer"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <MessageSquarePlus strokeWidth={1.85} className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="flex items-baseline justify-between gap-1.5 mt-0.5">
                <span
                  className="font-mono-tabular text-[17px] font-semibold tracking-tight truncate"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {item.value}
                </span>
                {item.delta && (
                  <span
                    className="inline-flex items-center gap-0.5 px-1.5 py-[1px] rounded-[5px] font-mono-tabular text-[10.5px] font-medium shrink-0"
                    style={{ backgroundColor: trendBg, color: trendColor }}
                  >
                    {item.trend === 'up' ? (
                      <TrendingUp className="w-3 h-3" />
                    ) : item.trend === 'down' ? (
                      <TrendingDown className="w-3 h-3" />
                    ) : (
                      <Minus className="w-2.5 h-2.5" />
                    )}
                    {item.delta}
                  </span>
                )}
              </div>

              {item.note && (
                <div
                  className="text-[11px] leading-snug line-clamp-2"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <InlineRichText
                    text={item.note}
                    paragraphMap={paragraphMap}
                    onCiteClick={onCiteClick}
                    onSeekVideo={onSeekVideo}
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </WidgetShell>
  );
}

/* ---------- 4. Tabs Card (Segmented Pill Switcher + Rich Text + View State) ---------- */

function TabsCard({
  widget,
  messageId,
  widgetKeyPrefix,
  paragraphMap,
  onCiteClick,
  onSeekVideo,
  onAsk,
  onViewStateChange,
  streaming,
}: { widget: IUITabsWidget; streaming?: boolean } & SharedWidgetCallbacks) {
  const { isZh, t } = useI18n();
  const [activeIndex, setActiveIndex] = useState(0);
  const safeIndex = Math.min(activeIndex, Math.max(0, widget.items.length - 1));
  const current = widget.items[safeIndex] || widget.items[0];

  const handleSelectTab = (idx: number) => {
    setActiveIndex(idx);
    const chosen = widget.items[idx];
    if (chosen && onViewStateChange) {
      onViewStateChange({
        messageId,
        widgetKey: `${widgetKeyPrefix}:tabs`,
        widgetTitle: widget.title || t('分视角标签', 'Tabs'),
        summary: isZh ? `当前查看视角「${chosen.label}」` : `Viewing tab "${chosen.label}"`,
        updatedAt: Date.now(),
      });
    }
  };

  return (
    <WidgetShell title={widget.title} streaming={streaming}>
      <div className="p-2.5 space-y-2.5">
        <div
          className="flex flex-wrap gap-1 p-1 rounded-[9px]"
          style={{ backgroundColor: 'var(--bg-subtle)' }}
        >
          {widget.items.map((item, idx) => {
            const active = idx === safeIndex;
            return (
              <button
                key={`${item.label}-${idx}`}
                type="button"
                onClick={() => handleSelectTab(idx)}
                className="fm-pressable inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[7px] text-[12px] cursor-pointer transition-all"
                style={{
                  backgroundColor: active ? 'var(--bg-surface)' : 'transparent',
                  color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                  fontWeight: active ? 600 : 500,
                  boxShadow: active ? '0 1px 2px rgba(15, 23, 42, 0.08)' : 'none',
                }}
              >
                <span>{item.label}</span>
                {item.badge && <SemanticBadge label={item.badge} tone="accent" />}
              </button>
            );
          })}
        </div>

        {current && (
          <div className="px-1 space-y-2">
            <div
              className="text-[12.5px] leading-relaxed"
              style={{ color: 'var(--text-primary)' }}
            >
              <InlineRichText
                text={current.content}
                paragraphMap={paragraphMap}
                onCiteClick={onCiteClick}
                onSeekVideo={onSeekVideo}
                multiline
              />
            </div>
            <div className="flex items-center justify-between gap-2 pt-0.5">
              <div>
                <CitePill
                  index={current.cite}
                  paragraphMap={paragraphMap}
                  onCiteClick={onCiteClick}
                />
              </div>
              <button
                type="button"
                onClick={() =>
                  onAsk(
                    isZh
                      ? `请基于当前页面展开讲讲「${current.label}」的更多细节`
                      : `Tell me more about "${current.label}" based on this page`,
                  )
                }
                className="fm-pressable inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-[6px] hover:bg-[var(--bg-subtle)] cursor-pointer"
                style={{ color: 'var(--text-muted)' }}
              >
                <MessageSquarePlus strokeWidth={1.85} className="w-3 h-3" />
                <span>{t('继续深挖', 'Explore')}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </WidgetShell>
  );
}

/* ---------- 5. Table Card (Filter + Column Sort + Rich Cell Text) ---------- */

function parseSortableNumber(raw: string): number | null {
  const cleaned = raw.replace(/[,%$¥€£\s]/g, '');
  if (!cleaned || !/^-?\d+(\.\d+)?$/.test(cleaned)) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function TableCard({
  widget,
  paragraphMap,
  onCiteClick,
  onSeekVideo,
  streaming,
}: { widget: IUITableWidget; streaming?: boolean } & SharedWidgetCallbacks) {
  const { isZh, t } = useI18n();
  const [query, setQuery] = useState('');
  const [sortCol, setSortCol] = useState<number | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  const displayRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = q
      ? widget.rows.filter((r) => r.some((cell) => cell.toLowerCase().includes(q)))
      : [...widget.rows];

    if (sortCol !== null) {
      filtered.sort((a, b) => {
        const av = a[sortCol] || '';
        const bv = b[sortCol] || '';
        const an = parseSortableNumber(av);
        const bn = parseSortableNumber(bv);
        let cmp = 0;
        if (an !== null && bn !== null) {
          cmp = an - bn;
        } else {
          cmp = av.localeCompare(bv, undefined, { numeric: true, sensitivity: 'base' });
        }
        return sortDir === 'asc' ? cmp : -cmp;
      });
    }
    return filtered;
  }, [widget.rows, query, sortCol, sortDir]);

  const handleHeaderSort = (colIdx: number) => {
    if (sortCol !== colIdx) {
      setSortCol(colIdx);
      setSortDir('asc');
    } else if (sortDir === 'asc') {
      setSortDir('desc');
    } else {
      setSortCol(null);
    }
  };

  const showFilter = widget.rows.length >= 4;

  return (
    <WidgetShell
      title={widget.title || t('对比表', 'Comparison')}
      streaming={streaming}
      right={
        showFilter ? (
          <div className="relative flex items-center">
            <Search
              strokeWidth={1.85}
              className="w-3 h-3 absolute left-2 pointer-events-none"
              style={{ color: 'var(--text-muted)' }}
            />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('筛选...', 'Filter...')}
              className="w-24 focus:w-32 transition-all rounded-[6px] border pl-6 pr-5 py-0.5 text-[11px] focus:outline-none"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="absolute right-1.5 cursor-pointer"
                style={{ color: 'var(--text-muted)' }}
                aria-label={t('清空筛选', 'Clear filter')}
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
        ) : undefined
      }
    >
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-[12px]">
          <thead>
            <tr style={{ backgroundColor: 'var(--bg-subtle)' }}>
              {widget.columns.map((col, cIdx) => {
                const isSorted = sortCol === cIdx;
                return (
                  <th
                    key={`${col}-${cIdx}`}
                    onClick={() => handleHeaderSort(cIdx)}
                    className="text-left font-medium px-2.5 py-1.5 border-b whitespace-nowrap cursor-pointer select-none hover:text-[var(--text-primary)] transition-colors"
                    style={{
                      borderColor: 'var(--border-subtle)',
                      color:
                        isSorted || widget.highlightCol === cIdx
                          ? 'var(--text-primary)'
                          : 'var(--text-secondary)',
                    }}
                  >
                    <span className="inline-flex items-center gap-1">
                      <span>{col}</span>
                      {isSorted ? (
                        sortDir === 'asc' ? (
                          <ArrowUp className="w-3 h-3 shrink-0" />
                        ) : (
                          <ArrowDown className="w-3 h-3 shrink-0" />
                        )
                      ) : (
                        <ArrowUpDown className="w-2.5 h-2.5 shrink-0 opacity-35" />
                      )}
                    </span>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {displayRows.length === 0 ? (
              <tr>
                <td
                  colSpan={widget.columns.length}
                  className="px-3 py-4 text-center text-[11.5px]"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {isZh ? `未找到包含「${query}」的行` : `No rows matching "${query}"`}
                </td>
              </tr>
            ) : (
              displayRows.map((row, rIdx) => (
                <tr key={rIdx} className="hover:bg-[var(--bg-subtle)] transition-colors">
                  {row.map((cell, cIdx) => (
                    <td
                      key={cIdx}
                      className={`px-2.5 py-1.5 border-b align-top leading-snug ${
                        cIdx === 0 ? 'font-medium' : ''
                      }`}
                      style={{
                        borderColor: 'var(--border-subtle)',
                        color:
                          widget.highlightCol === cIdx || cIdx === 0
                            ? 'var(--text-primary)'
                            : 'var(--text-secondary)',
                        backgroundColor:
                          widget.highlightCol === cIdx ? 'var(--accent-soft)' : undefined,
                      }}
                    >
                      <InlineRichText
                        text={cell}
                        paragraphMap={paragraphMap}
                        onCiteClick={onCiteClick}
                        onSeekVideo={onSeekVideo}
                      />
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </WidgetShell>
  );
}

/* ---------- 6. Timeline / Process Card ---------- */

function TimelineCard({
  widget,
  paragraphMap,
  onCiteClick,
  onSeekVideo,
  streaming,
}: { widget: IUITimelineWidget; streaming?: boolean } & SharedWidgetCallbacks) {
  const { isZh } = useI18n();
  return (
    <WidgetShell title={widget.title} streaming={streaming}>
      <div className="p-3 space-y-2.5">
        {widget.items.map((item, idx) => {
          const isLast = idx === widget.items.length - 1;
          const stepSeconds = item.step ? parseTimestampToSeconds(item.step) : null;
          const isVideoStep = stepSeconds !== null && Boolean(onSeekVideo);
          return (
            <div key={`${item.title}-${idx}`} className="flex gap-2.5">
              <div className="flex flex-col items-center shrink-0">
                {isVideoStep ? (
                  <button
                    type="button"
                    onClick={() => onSeekVideo!(stepSeconds!)}
                    title={
                      isZh
                        ? `跳转视频至 ${item.step}`
                        : `Seek video to ${item.step}`
                    }
                    className="fm-pressable zephyr-seek-pill inline-flex items-center justify-center gap-[3px] min-w-[46px] h-[22px] px-1.5 rounded-[6px] font-mono-tabular text-[10px] font-semibold cursor-pointer"
                  >
                    <Play strokeWidth={2.2} className="w-[8px] h-[8px] fill-current shrink-0" />
                    <span>{item.step}</span>
                  </button>
                ) : (
                  <span
                    className="min-w-[22px] h-[22px] px-1 rounded-full flex items-center justify-center font-mono-tabular text-[10.5px] font-semibold"
                    style={{
                      backgroundColor: 'var(--cite-bg)',
                      color: 'var(--cite-fg)',
                    }}
                  >
                    {item.step || idx + 1}
                  </span>
                )}
                {!isLast && (
                  <span
                    className="w-[1.5px] flex-1 my-1 rounded-full"
                    style={{ backgroundColor: 'var(--border-subtle)' }}
                  />
                )}
              </div>
              <div className={`min-w-0 flex-1 ${isLast ? '' : 'pb-1'}`}>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span
                    className="text-[12.5px] font-semibold leading-snug"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    <InlineRichText
                      text={item.title}
                      paragraphMap={paragraphMap}
                      onCiteClick={onCiteClick}
                      onSeekVideo={onSeekVideo}
                    />
                  </span>
                  <CitePill
                    index={item.cite}
                    paragraphMap={paragraphMap}
                    onCiteClick={onCiteClick}
                  />
                </div>
                {item.detail && (
                  <div
                    className="text-[12px] leading-relaxed mt-0.5"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    <InlineRichText
                      text={item.detail}
                      paragraphMap={paragraphMap}
                      onCiteClick={onCiteClick}
                      onSeekVideo={onSeekVideo}
                      multiline
                    />
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </WidgetShell>
  );
}

/* ---------- 7. Pros & Cons Card ---------- */

function ProsConsCard({
  widget,
  paragraphMap,
  onCiteClick,
  onSeekVideo,
  onAsk,
  streaming,
}: { widget: IUIProsConsWidget; streaming?: boolean } & SharedWidgetCallbacks) {
  const { isZh, t } = useI18n();
  const total = Math.max(widget.pros.length + widget.cons.length, 1);
  const prosPct = Math.round((widget.pros.length / total) * 100);

  return (
    <WidgetShell
      title={widget.title}
      streaming={streaming}
      right={
        widget.pros.length > 0 && widget.cons.length > 0 ? (
          <div className="flex items-center gap-1.5 text-[10.5px] font-mono-tabular">
            <span style={{ color: 'var(--success)' }}>+{widget.pros.length}</span>
            <div className="w-12 h-1.5 rounded-full overflow-hidden flex" style={{ backgroundColor: 'var(--danger-soft)' }}>
              <div style={{ width: `${prosPct}%`, backgroundColor: 'var(--success)' }} />
              <div style={{ width: `${100 - prosPct}%`, backgroundColor: 'var(--danger)' }} />
            </div>
            <span style={{ color: 'var(--danger)' }}>-{widget.cons.length}</span>
          </div>
        ) : undefined
      }
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x" style={{ borderColor: 'var(--border-subtle)' }}>
        <div className="p-2.5 space-y-1.5">
          <div
            className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[6px] text-[11px] font-semibold"
            style={{ backgroundColor: 'var(--success-soft)', color: 'var(--success)' }}
          >
            <ThumbsUp strokeWidth={2} className="w-3 h-3" />
            <span>{widget.prosTitle || t('优势 / 亮点', 'Pros')}</span>
          </div>
          <ul className="space-y-1.5 pt-0.5">
            {widget.pros.map((p, idx) => (
              <li
                key={idx}
                className="group/pc text-[12px] leading-relaxed flex items-start gap-1.5"
                style={{ color: 'var(--text-primary)' }}
              >
                <span
                  className="w-1.5 h-1.5 rounded-full shrink-0 mt-[6px]"
                  style={{ backgroundColor: 'var(--success)' }}
                />
                <span className="min-w-0 flex-1">
                  <InlineRichText
                    text={p}
                    paragraphMap={paragraphMap}
                    onCiteClick={onCiteClick}
                    onSeekVideo={onSeekVideo}
                  />
                </span>
                <button
                  type="button"
                  onClick={() =>
                    onAsk(
                      isZh ? `请进一步说明这条优势：「${p}」` : `Elaborate on this pro: "${p}"`,
                    )
                  }
                  title={t('追问此项', 'Ask about this point')}
                  className="opacity-0 group-hover/pc:opacity-100 transition-opacity p-0.5 rounded hover:bg-[var(--bg-subtle)] cursor-pointer shrink-0"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <MessageSquarePlus strokeWidth={1.85} className="w-3 h-3" />
                </button>
              </li>
            ))}
          </ul>
        </div>

        <div className="p-2.5 space-y-1.5" style={{ borderColor: 'var(--border-subtle)' }}>
          <div
            className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[6px] text-[11px] font-semibold"
            style={{ backgroundColor: 'var(--danger-soft)', color: 'var(--danger)' }}
          >
            <ThumbsDown strokeWidth={2} className="w-3 h-3" />
            <span>{widget.consTitle || t('局限 / 风险', 'Cons')}</span>
          </div>
          <ul className="space-y-1.5 pt-0.5">
            {widget.cons.map((c, idx) => (
              <li
                key={idx}
                className="group/pc text-[12px] leading-relaxed flex items-start gap-1.5"
                style={{ color: 'var(--text-primary)' }}
              >
                <span
                  className="w-1.5 h-1.5 rounded-full shrink-0 mt-[6px]"
                  style={{ backgroundColor: 'var(--danger)' }}
                />
                <span className="min-w-0 flex-1">
                  <InlineRichText
                    text={c}
                    paragraphMap={paragraphMap}
                    onCiteClick={onCiteClick}
                    onSeekVideo={onSeekVideo}
                  />
                </span>
                <button
                  type="button"
                  onClick={() =>
                    onAsk(
                      isZh ? `请进一步说明这条局限/风险：「${c}」` : `Elaborate on this con/risk: "${c}"`,
                    )
                  }
                  title={t('追问此项', 'Ask about this point')}
                  className="opacity-0 group-hover/pc:opacity-100 transition-opacity p-0.5 rounded hover:bg-[var(--bg-subtle)] cursor-pointer shrink-0"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <MessageSquarePlus strokeWidth={1.85} className="w-3 h-3" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </WidgetShell>
  );
}

/* ---------- 8. Chart Card (Bar / Multi-Series / Line / Donut) ---------- */

function ChartCard({
  widget,
  onAsk,
  streaming,
}: { widget: IUIChartWidget; streaming?: boolean } & SharedWidgetCallbacks) {
  const { isZh, t } = useI18n();
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const unit = widget.unit || '';

  const maxVal = useMemo(() => {
    const vals: number[] = [];
    if (widget.series && widget.series.length > 0) {
      for (const s of widget.series) {
        for (const v of s.values) vals.push(Math.abs(v));
      }
    } else {
      for (const it of widget.items) vals.push(Math.abs(it.value));
    }
    return Math.max(...vals, 1);
  }, [widget.items, widget.series]);

  const totalPositive = useMemo(
    () => Math.max(widget.items.reduce((sum, i) => sum + Math.max(0, i.value), 0), 0.0001),
    [widget.items],
  );

  return (
    <WidgetShell
      title={widget.title}
      streaming={streaming}
      right={
        unit ? (
          <span
            className="text-[10.5px] font-mono-tabular px-1.5 py-0.5 rounded"
            style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)' }}
          >
            {unit}
          </span>
        ) : undefined
      }
    >
      {widget.kind === 'donut' ? (
        <div className="p-3 flex flex-wrap items-center justify-center sm:justify-start gap-3.5">
          {(() => {
            const size = 104;
            const radius = 38;
            const circumference = 2 * Math.PI * radius;
            const focused = hoveredIdx !== null ? widget.items[hoveredIdx] : widget.items[0];
            const focusedPct = focused
              ? Math.round((Math.max(0, focused.value) / totalPositive) * 100)
              : 0;
            let offsetAcc = 0;

            return (
              <>
                <div className="relative shrink-0" style={{ width: size, height: size }}>
                  <svg viewBox={`0 0 ${size} ${size}`} className="w-full h-full -rotate-90">
                    {widget.items.map((item, idx) => {
                      const frac = Math.max(0, item.value) / totalPositive;
                      const segLen = Math.max(2, frac * circumference - 2);
                      const dashOffset = -offsetAcc;
                      offsetAcc += frac * circumference;
                      const tone = getToneStyle(item.tone, idx);
                      const active = hoveredIdx === null || hoveredIdx === idx;
                      return (
                        <circle
                          key={`${item.label}-${idx}`}
                          cx={size / 2}
                          cy={size / 2}
                          r={radius}
                          fill="none"
                          stroke={tone.solid}
                          strokeWidth={hoveredIdx === idx ? 14 : 11}
                          strokeDasharray={`${segLen} ${circumference}`}
                          strokeDashoffset={dashOffset}
                          opacity={active ? 1 : 0.35}
                          className="transition-all duration-200 cursor-pointer"
                          onMouseEnter={() => setHoveredIdx(idx)}
                          onMouseLeave={() => setHoveredIdx(null)}
                        />
                      );
                    })}
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-2 pointer-events-none">
                    <span
                      className="font-mono-tabular text-[14px] font-semibold leading-none"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {focused ? `${focused.value}${unit}` : ''}
                    </span>
                    <span
                      className="text-[10px] font-mono-tabular mt-0.5"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {focusedPct}%
                    </span>
                  </div>
                </div>

                <div className="min-w-[140px] flex-1 space-y-1.5">
                  {widget.items.map((item, idx) => {
                    const tone = getToneStyle(item.tone, idx);
                    const pct = Math.round((Math.max(0, item.value) / totalPositive) * 100);
                    return (
                      <div
                        key={`${item.label}-${idx}`}
                        onMouseEnter={() => setHoveredIdx(idx)}
                        onMouseLeave={() => setHoveredIdx(null)}
                        className="flex items-center justify-between gap-2 px-1.5 py-0.5 rounded-[6px] text-[11.5px] transition-colors cursor-default"
                        style={{
                          backgroundColor: hoveredIdx === idx ? 'var(--bg-subtle)' : 'transparent',
                        }}
                      >
                        <span className="flex items-center gap-1.5 min-w-0 truncate" style={{ color: 'var(--text-primary)' }}>
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: tone.solid }}
                          />
                          <span className="truncate">{item.label}</span>
                        </span>
                        <span
                          className="font-mono-tabular text-[11px] shrink-0"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          {item.value}
                          {unit}
                          {!unit && ` (${pct}%)`}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </>
            );
          })()}
        </div>
      ) : widget.kind === 'line' && widget.items.length >= 2 ? (
        <div className="p-3 space-y-2">
          {(() => {
            const W = 320;
            const H = 112;
            const padX = 16;
            const padY = 14;
            const values = widget.items.map((i) => i.value);
            const minV = Math.min(...values);
            const maxV = Math.max(...values);
            const span = maxV - minV || 1;
            const pts = widget.items.map((item, idx) => {
              const x = padX + (idx / (widget.items.length - 1)) * (W - padX * 2);
              const y = H - padY - ((item.value - minV) / span) * (H - padY * 2);
              return { x, y, item };
            });
            const linePath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
            const areaPath = `${linePath} L${pts[pts.length - 1].x.toFixed(1)},${H - padY} L${pts[0].x.toFixed(1)},${H - padY} Z`;
            const activePt = hoveredIdx !== null ? pts[hoveredIdx] : pts[pts.length - 1];

            return (
              <>
                <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-[112px] overflow-visible">
                  <path d={areaPath} fill="var(--cite-bg)" opacity="0.65" />
                  <path
                    d={linePath}
                    fill="none"
                    stroke="var(--cite-fg)"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  {pts.map((p, idx) => (
                    <g
                      key={idx}
                      onMouseEnter={() => setHoveredIdx(idx)}
                      onMouseLeave={() => setHoveredIdx(null)}
                      className="cursor-pointer"
                    >
                      <circle cx={p.x} cy={p.y} r="10" fill="transparent" />
                      <circle
                        cx={p.x}
                        cy={p.y}
                        r={hoveredIdx === idx ? 4.5 : 3}
                        fill={hoveredIdx === idx ? 'var(--cite-fg)' : 'var(--bg-surface)'}
                        stroke="var(--cite-fg)"
                        strokeWidth="2"
                      />
                    </g>
                  ))}
                </svg>
                <div className="flex items-center justify-between gap-2 text-[11px] font-mono-tabular">
                  <span style={{ color: 'var(--text-secondary)' }} className="truncate">
                    {activePt.item.label}
                    {activePt.item.note ? ` · ${activePt.item.note}` : ''}
                  </span>
                  <span className="font-semibold shrink-0" style={{ color: 'var(--text-primary)' }}>
                    {activePt.item.value}
                    {unit}
                  </span>
                </div>
              </>
            );
          })()}
        </div>
      ) : widget.series && widget.series.length > 0 ? (
        /* Multi-series grouped bar chart */
        <div className="p-3 space-y-2.5">
          <div className="flex flex-wrap gap-3 text-[11px]">
            {widget.series.map((s, sIdx) => {
              const tone = getToneStyle(s.tone, sIdx);
              return (
                <span key={`${s.name}-${sIdx}`} className="inline-flex items-center gap-1.5" style={{ color: 'var(--text-secondary)' }}>
                  <span className="w-2.5 h-2.5 rounded-[3px]" style={{ backgroundColor: tone.solid }} />
                  <span>{s.name}</span>
                </span>
              );
            })}
          </div>
          <div className="space-y-2.5">
            {widget.items.map((item, idx) => (
              <div key={`${item.label}-${idx}`} className="space-y-1">
                <div className="text-[11.5px] font-medium truncate" style={{ color: 'var(--text-primary)' }}>
                  {item.label}
                </div>
                <div className="space-y-1">
                  {widget.series!.map((s, sIdx) => {
                    const hasVal = idx < s.values.length;
                    const val = hasVal ? s.values[idx] : 0;
                    const pct = hasVal ? Math.max(4, Math.min(100, (Math.abs(val) / maxVal) * 100)) : 0;
                    const tone = getToneStyle(s.tone, sIdx);
                    return (
                      <div key={`${s.name}-${sIdx}`} className="flex items-center gap-2">
                        <div
                          className="flex-1 h-2 rounded-full overflow-hidden"
                          style={{ backgroundColor: 'var(--bg-subtle)' }}
                        >
                          {hasVal && (
                            <m.div
                              initial={{ scaleX: 0 }}
                              animate={{ scaleX: 1 }}
                              transition={{ duration: 0.3, ease: EASE_FUNCTIONAL }}
                              className="h-full rounded-full origin-left"
                              style={{ width: `${pct}%`, backgroundColor: tone.solid }}
                            />
                          )}
                        </div>
                        <span
                          className="w-12 text-right font-mono-tabular text-[11px] shrink-0"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          {hasVal ? `${val}${unit}` : '—'}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        /* Single-series bar chart */
        <div className="p-3 space-y-2">
          {widget.items.map((item, idx) => {
            const pct = Math.max(4, Math.min(100, (Math.abs(item.value) / maxVal) * 100));
            const tone = getToneStyle(item.tone, 0);
            return (
              <div
                key={`${item.label}-${idx}`}
                className="group/bar space-y-1"
              >
                <div className="flex items-center justify-between gap-2 text-[11.5px]">
                  <span className="truncate font-medium" style={{ color: 'var(--text-primary)' }}>
                    {item.label}
                  </span>
                  <span className="inline-flex items-center gap-1.5 font-mono-tabular shrink-0">
                    {item.note && (
                      <span className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                        {item.note}
                      </span>
                    )}
                    <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                      {item.value}
                      {unit}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onAsk(
                          isZh
                            ? `请解读数据项「${item.label}：${item.value}${unit}」背后的原因`
                            : `Explain the context behind "${item.label}: ${item.value}${unit}"`,
                        )
                      }
                      title={t('追问此数据', 'Ask about this data point')}
                      className="opacity-0 group-hover/bar:opacity-100 transition-opacity p-0.5 rounded hover:bg-[var(--bg-subtle)] cursor-pointer"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <MessageSquarePlus strokeWidth={1.85} className="w-3 h-3" />
                    </button>
                  </span>
                </div>
                <div
                  className="h-2 rounded-full overflow-hidden"
                  style={{ backgroundColor: 'var(--bg-subtle)' }}
                >
                  <m.div
                    initial={{ scaleX: 0 }}
                    animate={{ scaleX: 1 }}
                    transition={{ duration: 0.34, delay: idx * 0.03, ease: EASE_FUNCTIONAL }}
                    className="h-full rounded-full origin-left"
                    style={{
                      width: `${pct}%`,
                      backgroundColor: tone.solid,
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </WidgetShell>
  );
}

/* ---------- 9. Checklist Card (Progress Bar + View State Loop) ---------- */

function ChecklistCard({
  widget,
  messageId,
  widgetKeyPrefix,
  paragraphMap,
  onCiteClick,
  onSeekVideo,
  onViewStateChange,
  streaming,
}: { widget: IUIChecklistWidget; streaming?: boolean } & SharedWidgetCallbacks) {
  const { isZh, t } = useI18n();
  // Store only explicit user overrides so streaming items with default `checked: true` update live
  const [overrides, setOverrides] = useState<Record<number, boolean>>({});

  const isItemChecked = (idx: number) =>
    overrides[idx] !== undefined ? overrides[idx] : Boolean(widget.items[idx]?.checked);

  const doneCount = widget.items.filter((_, i) => isItemChecked(i)).length;
  const pct = widget.items.length > 0 ? Math.round((doneCount / widget.items.length) * 100) : 0;

  const toggleItem = (idx: number) => {
    const nextVal = !isItemChecked(idx);
    const nextOverrides = { ...overrides, [idx]: nextVal };
    setOverrides(nextOverrides);
    if (onViewStateChange) {
      const doneLabels = widget.items
        .map((it, i) => ((nextOverrides[i] !== undefined ? nextOverrides[i] : Boolean(it.checked)) ? it.text : null))
        .filter((x): x is string => Boolean(x));
      onViewStateChange({
        messageId,
        widgetKey: `${widgetKeyPrefix}:checklist`,
        widgetTitle: widget.title || t('行动清单', 'Checklist'),
        summary: isZh
          ? `已完成 ${doneLabels.length}/${widget.items.length} 项${doneLabels.length > 0 ? `（已勾：${doneLabels.slice(0, 4).join('、')}）` : ''}`
          : `Completed ${doneLabels.length}/${widget.items.length}${doneLabels.length > 0 ? ` (checked: ${doneLabels.slice(0, 4).join(', ')})` : ''}`,
        updatedAt: Date.now(),
      });
    }
  };

  return (
    <WidgetShell
      title={widget.title || t('行动清单', 'Checklist')}
      streaming={streaming}
      right={
        <span
          className="font-mono-tabular text-[11px]"
          style={{ color: doneCount === widget.items.length && widget.items.length > 0 ? 'var(--success)' : 'var(--text-muted)' }}
        >
          {doneCount}/{widget.items.length}
        </span>
      }
    >
      {/* Subtle progress hairline */}
      <div className="h-[2px] w-full" style={{ backgroundColor: 'var(--bg-subtle)' }}>
        <div
          className="h-full transition-all duration-200"
          style={{
            width: `${pct}%`,
            backgroundColor: pct === 100 ? 'var(--success)' : 'var(--cite-fg)',
          }}
        />
      </div>

      <div className="p-2 space-y-1">
        {widget.items.map((item, idx) => {
          const checked = isItemChecked(idx);
          return (
            <button
              key={`${item.text}-${idx}`}
              type="button"
              onClick={() => toggleItem(idx)}
              className="fm-pressable w-full flex items-start gap-2 rounded-[8px] px-2 py-1.5 text-left hover:bg-[var(--bg-subtle)] cursor-pointer transition-colors"
            >
              <span
                className="w-4 h-4 rounded-[5px] border flex items-center justify-center shrink-0 mt-0.5 transition-colors"
                style={
                  checked
                    ? {
                        backgroundColor: 'var(--btn-primary-bg)',
                        borderColor: 'var(--btn-primary-bg)',
                        color: 'var(--btn-primary-fg)',
                      }
                    : {
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-strong)',
                      }
                }
              >
                {checked && <Check strokeWidth={2.5} className="w-3 h-3" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5 flex-wrap">
                  <span
                    className={`text-[12.5px] leading-snug ${checked ? 'line-through opacity-60' : ''}`}
                    style={{ color: 'var(--text-primary)' }}
                  >
                    <InlineRichText
                      text={item.text}
                      paragraphMap={paragraphMap}
                      onCiteClick={onCiteClick}
                      onSeekVideo={onSeekVideo}
                    />
                  </span>
                  <CitePill
                    index={item.cite}
                    paragraphMap={paragraphMap}
                    onCiteClick={onCiteClick}
                  />
                </span>
                {item.detail && (
                  <span
                    className="block text-[11px] leading-snug mt-0.5"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <InlineRichText
                      text={item.detail}
                      paragraphMap={paragraphMap}
                      onCiteClick={onCiteClick}
                      onSeekVideo={onSeekVideo}
                    />
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>
    </WidgetShell>
  );
}

/* ---------- Public Block Renderer ---------- */

interface IntelligentUIBlockProps {
  messageId: string;
  segmentIndex: number;
  widgets: IUIWidget[];
  isClosed: boolean;
  hasPartialTail?: boolean;
  paragraphMap: Map<number, PageParagraph>;
  onCiteClick: (index: number, snippet?: string) => void;
  onSeekVideo?: (seconds: number) => void;
  onAsk: (question: string) => void;
  onViewStateChange?: (entry: IUIViewStateEntry) => void;
}

export function IntelligentUIBlock({
  messageId,
  segmentIndex,
  widgets,
  isClosed,
  hasPartialTail = false,
  paragraphMap,
  onCiteClick,
  onSeekVideo,
  onAsk,
  onViewStateChange,
}: IntelligentUIBlockProps) {
  const { t } = useI18n();
  if (widgets.length === 0 && !isClosed) {
    return (
      <div
        className="rounded-[12px] border px-3 py-2.5 flex items-center gap-2 text-[12px]"
        style={{
          backgroundColor: 'var(--bg-subtle)',
          borderColor: 'var(--border-subtle)',
          color: 'var(--text-secondary)',
        }}
      >
        <span
          className="w-2 h-2 rounded-full animate-pulse"
          style={{ backgroundColor: 'var(--cite-fg)' }}
        />
        <span>{t('正在生成交互视图...', 'Building interactive view...')}</span>
      </div>
    );
  }

  return (
    <div className="space-y-2.5 my-1">
      {widgets.map((widget, idx) => {
        const isPartialThis = !isClosed && hasPartialTail && idx === widgets.length - 1;
        const shared: SharedWidgetCallbacks = {
          messageId,
          widgetKeyPrefix: `${messageId}:${segmentIndex}:${idx}`,
          paragraphMap,
          onCiteClick,
          onSeekVideo,
          onAsk,
          onViewStateChange,
        };
        return (
          <m.div
            key={`${widget.type}-${idx}`}
            variants={LIST_ITEM_VARIANTS}
            initial="initial"
            animate="animate"
          >
            {widget.type === 'compare' && (
              <CompareCard widget={widget} streaming={isPartialThis} {...shared} />
            )}
            {widget.type === 'breakdown' && (
              <BreakdownCard widget={widget} streaming={isPartialThis} {...shared} />
            )}
            {widget.type === 'metrics' && (
              <MetricsCard widget={widget} streaming={isPartialThis} {...shared} />
            )}
            {widget.type === 'tabs' && (
              <TabsCard widget={widget} streaming={isPartialThis} {...shared} />
            )}
            {widget.type === 'table' && (
              <TableCard widget={widget} streaming={isPartialThis} {...shared} />
            )}
            {widget.type === 'timeline' && (
              <TimelineCard widget={widget} streaming={isPartialThis} {...shared} />
            )}
            {widget.type === 'proscons' && (
              <ProsConsCard widget={widget} streaming={isPartialThis} {...shared} />
            )}
            {widget.type === 'chart' && (
              <ChartCard widget={widget} streaming={isPartialThis} {...shared} />
            )}
            {widget.type === 'checklist' && (
              <ChecklistCard widget={widget} streaming={isPartialThis} {...shared} />
            )}
          </m.div>
        );
      })}
    </div>
  );
}
