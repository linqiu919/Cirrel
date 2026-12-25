import React, { createContext, memo, useContext, useMemo, useState } from 'react';
import { m } from 'motion/react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  MessageSquarePlus,
  Minus,
  Plus,
  Search,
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
import { parseTimestampToSeconds } from '../../lib/extractors/common';
import { Citation, TimeCitation } from '../Citation';
import { FeatherMark } from '../FeatherMark';

export interface IUISourceCitationEntry {
  sourceIndex: number;
  sourceTitle: string;
  para: PageParagraph;
}

const SourceCitationMapContext = createContext<
  Map<string, IUISourceCitationEntry> | undefined
>(undefined);

interface SharedWidgetCallbacks {
  messageId: string;
  widgetKeyPrefix: string;
  paragraphMap: Map<number, PageParagraph>;
  onCiteClick: (index: number, snippet?: string, sourceIndex?: number) => void;
  onSeekVideo?: (seconds: number) => void;
  onAsk: (question: string) => void;
  onViewStateChange?: (entry: IUIViewStateEntry) => void;
}

const TONE_COLOR: Record<IUISemanticTone, string> = {
  accent: 'var(--ac)',
  success: 'var(--success)',
  warning: 'var(--warning)',
  danger: 'var(--danger)',
  neutral: 'var(--text-muted)',
};

const QUIET_FILL = 'color-mix(in srgb, var(--text-muted) 45%, transparent)';

/** Parts of a whole: the accent first, then quieter steps, so the biggest message stands out. */
const SERIES_FILLS = [
  'var(--fill)',
  'color-mix(in srgb, var(--fill) 52%, var(--bg-canvas))',
  QUIET_FILL,
  'color-mix(in srgb, var(--fill) 26%, var(--bg-canvas))',
  'color-mix(in srgb, var(--text-muted) 24%, transparent)',
];

function seriesFill(idx: number): string {
  return SERIES_FILLS[idx % SERIES_FILLS.length];
}

/* ---------- Shared Primitives ---------- */

function CitePill({
  index,
  paragraphMap,
  onCiteClick,
  sourceEntry,
}: {
  index?: number;
  paragraphMap: Map<number, PageParagraph>;
  onCiteClick: (index: number, snippet?: string, sourceIndex?: number) => void;
  sourceEntry?: IUISourceCitationEntry;
}) {
  const resolvedIdx = sourceEntry ? sourceEntry.para.index : index;
  if (!resolvedIdx) return null;
  return (
    <Citation
      index={resolvedIdx}
      para={sourceEntry ? sourceEntry.para : paragraphMap.get(resolvedIdx)}
      sourceIndex={sourceEntry?.sourceIndex}
      sourceTitle={sourceEntry?.sourceTitle}
      onCiteClick={onCiteClick}
    />
  );
}

function AskButton({
  label,
  onClick,
  className = '',
}: {
  label: string;
  onClick: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      className={`ui-ib ui-ib-xs fm-pressable ${className}`}
    >
      <MessageSquarePlus strokeWidth={1.6} className="w-[15px] h-[15px]" />
    </button>
  );
}

const REVEAL_ON_HOVER =
  'opacity-0 group-hover/ask:opacity-100 focus-visible:opacity-100 transition-opacity';

/**
 * Lightweight, safe inline rich-text renderer for IUI widget text:
 * supports **bold**, `inline code`, [n] / [s-n] clickable citations, [mm:ss] video seek pills, and multi-line lists.
 */
function renderInlineTokens(
  text: string,
  paragraphMap: Map<number, PageParagraph>,
  onCiteClick: (index: number, snippet?: string, sourceIndex?: number) => void,
  onSeekVideo?: (seconds: number) => void,
  keyPrefix = 'rt',
  sourceCitationMap?: Map<string, IUISourceCitationEntry>,
): React.ReactNode[] {
  const tokenRe = /(\*\*[^*]+\*\*|`[^`]+`|\[\d{1,2}:\d{2}(?::\d{2})?\]|\[\d{1,2}-\d{1,3}\]|\[\d{1,4}\])/g;
  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let seq = 0;

  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > lastIndex) {
      const before = text.slice(lastIndex, match.index);
      nodes.push(match[0].startsWith('[') ? before.replace(/ +$/, '\u00a0') : before);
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
          className="px-1 py-[0.5px] rounded-[5px] font-mono text-[0.9em]"
          style={{ backgroundColor: 'var(--bg-subtle)' }}
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith('[') && token.endsWith(']')) {
      const inner = token.slice(1, -1);
      if (/^\d{1,2}-\d{1,3}$/.test(inner)) {
        const entry = sourceCitationMap?.get(inner);
        if (entry) {
          nodes.push(
            <CitePill
              key={k}
              paragraphMap={paragraphMap}
              onCiteClick={onCiteClick}
              sourceEntry={entry}
            />,
          );
        } else {
          nodes.push(token);
        }
      } else if (/^\d+$/.test(inner)) {
        const idx = Number(inner);
        if (paragraphMap.has(idx)) {
          nodes.push(
            <CitePill
              key={k}
              index={idx}
              paragraphMap={paragraphMap}
              onCiteClick={onCiteClick}
            />,
          );
        } else {
          nodes.push(token);
        }
      } else {
        const sec = parseTimestampToSeconds(inner);
        if (sec !== null && onSeekVideo) {
          nodes.push(
            <TimeCitation key={k} label={inner} seconds={sec} onSeek={onSeekVideo} />,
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
  text: rawText,
  paragraphMap,
  onCiteClick,
  onSeekVideo,
  multiline = false,
  cite,
}: {
  text: string;
  /** Shown after the last word, unless the text already cites it */
  cite?: number;
  paragraphMap: Map<number, PageParagraph>;
  onCiteClick: (index: number, snippet?: string, sourceIndex?: number) => void;
  onSeekVideo?: (seconds: number) => void;
  multiline?: boolean;
}) {
  const sourceCitationMap = useContext(SourceCitationMapContext);
  const text =
    cite && paragraphMap.has(cite) && !rawText.includes(`[${cite}]`)
      ? `${rawText} [${cite}]`
      : rawText;
  if (!multiline || !text.includes('\n')) {
    return (
      <>
        {renderInlineTokens(
          text,
          paragraphMap,
          onCiteClick,
          onSeekVideo,
          'rt',
          sourceCitationMap,
        )}
      </>
    );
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
                className="w-1 h-1 rounded-full shrink-0 mt-[9px]"
                style={{ backgroundColor: 'var(--text-muted)' }}
              />
              <span className="min-w-0 flex-1">
                {renderInlineTokens(
                  bulletMatch[1],
                  paragraphMap,
                  onCiteClick,
                  onSeekVideo,
                  `l-${i}`,
                  sourceCitationMap,
                )}
              </span>
            </div>
          );
        }
        return (
          <div key={i}>
            {renderInlineTokens(
              line,
              paragraphMap,
              onCiteClick,
              onSeekVideo,
              `l-${i}`,
              sourceCitationMap,
            )}
          </div>
        );
      })}
    </div>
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
  return (
    <section className="text-[13px] leading-[1.65]">
      {(title || subtitle || right) && (
        <header className="flex items-baseline justify-between gap-3 mb-2">
          <div className="min-w-0 flex-1">
            {title && <h4 className="text-[14px] font-semibold leading-[1.5]">{title}</h4>}
            {subtitle && <div className="ui-sub">{subtitle}</div>}
          </div>
          {right && <div className="shrink-0">{right}</div>}
        </header>
      )}
      {children}
      {streaming && (
        <div className="ui-sub flex items-center gap-1.5 mt-2">
          <FeatherMark live className="w-3.5 h-3.5" />
          {t('还在生成', 'Still writing')}
        </div>
      )}
    </section>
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

  const rich = (text: string) => (
    <InlineRichText
      text={text}
      paragraphMap={paragraphMap}
      onCiteClick={onCiteClick}
      onSeekVideo={onSeekVideo}
    />
  );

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
            aria-pressed={matrixMode}
            className="ui-link"
          >
            {matrixMode ? t('逐个看', 'One by one') : t('列成表格', 'As a table')}
          </button>
        ) : undefined
      }
    >
      {matrixMode ? (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse leading-[1.5]">
            <thead>
              <tr>
                <th />
                {widget.options.map((opt, idx) => (
                  <th
                    key={`${opt.name}-${idx}`}
                    className="text-left font-semibold pr-3 pb-2 whitespace-nowrap"
                  >
                    <button
                      type="button"
                      onClick={() => handleSelectOption(idx)}
                      className="cursor-pointer hover:underline underline-offset-[3px]"
                      style={{ color: idx === safeIdx ? 'var(--ac)' : undefined }}
                    >
                      {opt.name}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {allSpecLabels.map((label) => (
                <tr key={label} className="border-t" style={{ borderColor: 'var(--border-subtle)' }}>
                  <td
                    className="py-2 pr-3 align-top text-[12px] whitespace-nowrap"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {label}
                  </td>
                  {widget.options.map((opt, idx) => {
                    const matched = opt.specs.find((spec) => spec.label === label);
                    return (
                      <td
                        key={`${opt.name}-${label}-${idx}`}
                        className="py-2 pr-3 align-top font-mono-tabular"
                      >
                        {matched ? rich(matched.value) : '–'}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <>
          {widget.options.length > 1 && (
            <div className="grid grid-cols-2 min-[560px]:grid-cols-3 gap-2.5">
              {widget.options.map((opt, idx) => (
                <button
                  key={`${opt.name}-${idx}`}
                  type="button"
                  aria-pressed={idx === safeIdx}
                  onClick={() => handleSelectOption(idx)}
                  className="fm-pressable flex flex-col justify-start rounded-[14px] px-3.5 py-3 text-left cursor-pointer bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] aria-pressed:bg-[var(--acs)]"
                >
                  <span className="w-full flex items-baseline justify-between gap-2">
                    <span className="text-[14px] font-semibold min-w-0 break-words">{opt.name}</span>
                    {opt.badge && (
                      <span
                        className="text-[12px] font-medium shrink-0"
                        style={{ color: TONE_COLOR[opt.badgeTone || 'accent'] }}
                      >
                        {opt.badge}
                      </span>
                    )}
                  </span>
                  {opt.specs[0] && (
                    <span className="ui-sub line-clamp-2">
                      {opt.specs[0].label} {opt.specs[0].value.replace(/\[[\d:-]+\]/g, '')}
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}

          {current && (
            <div className={widget.options.length > 1 ? 'mt-3' : ''}>
              {widget.options.length === 1 && (
                <div className="flex items-baseline gap-2">
                  <span className="text-[14px] font-semibold">{current.name}</span>
                  {current.badge && (
                    <span
                      className="text-[12px] font-medium"
                      style={{ color: TONE_COLOR[current.badgeTone || 'accent'] }}
                    >
                      {current.badge}
                    </span>
                  )}
                </div>
              )}
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  {current.summary && rich(current.summary)}
                  <CitePill
                    index={current.cite}
                    paragraphMap={paragraphMap}
                    onCiteClick={onCiteClick}
                  />
                </div>
                <AskButton
                  label={t(`追问「${current.name}」`, `Ask about ${current.name}`)}
                  onClick={() =>
                    onAsk(
                      isZh
                        ? `请针对「${current.name}」详细分析适用场景、优势与潜在风险`
                        : `Analyze "${current.name}" in more detail — best use cases, strengths, and caveats`,
                    )
                  }
                />
              </div>

              {current.specs.length > 0 && (
                <dl className="mt-1">
                  {current.specs.map((spec, sIdx) => (
                    <div
                      key={`${spec.label}-${sIdx}`}
                      className="flex items-baseline justify-between gap-4 py-1.5 border-t first:border-t-0"
                      style={{ borderColor: 'var(--border-subtle)' }}
                    >
                      <dt className="shrink-0 max-w-[45%]" style={{ color: 'var(--text-muted)' }}>
                        {spec.label}
                      </dt>
                      <dd className="font-medium font-mono-tabular text-right min-w-0 break-words">
                        {rich(spec.value)}
                      </dd>
                    </div>
                  ))}
                </dl>
              )}

              {current.highlights && current.highlights.length > 0 && (
                <ul className="mt-1.5">
                  {current.highlights.map((h, hIdx) => (
                    <li key={hIdx} className="flex items-start gap-2 py-[3px]">
                      <Check
                        strokeWidth={2.2}
                        className="w-[15px] h-[15px] shrink-0 mt-[3px]"
                        style={{ color: 'var(--success)' }}
                      />
                      <span className="min-w-0 flex-1">{rich(h)}</span>
                    </li>
                  ))}
                </ul>
              )}

              {current.caveat && (
                <div className="flex items-start gap-2 py-[3px]" style={{ color: 'var(--warning)' }}>
                  <AlertTriangle strokeWidth={1.8} className="w-[15px] h-[15px] shrink-0 mt-[3px]" />
                  <span className="min-w-0 flex-1">{rich(current.caveat)}</span>
                </div>
              )}
            </div>
          )}
        </>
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
      <div className="flex h-3.5 w-full rounded-[5px] overflow-hidden gap-[2px]">
        {widget.segments.map((seg, idx) => (
          <button
            key={`${seg.label}-${idx}`}
            type="button"
            onClick={() => handleSelectSegment(idx)}
            title={`${seg.label}: ${seg.value}${unit}`}
            aria-label={`${seg.label}: ${seg.value}${unit}`}
            style={{
              width: `${Math.max(4, (seg.value / total) * 100)}%`,
              backgroundColor: seriesFill(idx),
            }}
            className="h-full cursor-pointer"
          />
        ))}
      </div>

      <div className="flex flex-wrap gap-x-3.5 mt-1">
        {widget.segments.map((seg, idx) => (
          <button
            key={`${seg.label}-${idx}`}
            type="button"
            onClick={() => handleSelectSegment(idx)}
            aria-pressed={idx === safeIdx}
            className="inline-flex items-center gap-1.5 min-h-[28px] text-[12px] text-[var(--text-muted)] hover:text-[var(--text-primary)] aria-pressed:text-[var(--text-primary)] aria-pressed:font-medium cursor-pointer"
          >
            <span
              className="w-2 h-2 rounded-[2px] shrink-0"
              style={{ backgroundColor: seriesFill(idx) }}
            />
            <span>{seg.label}</span>
            <span className="font-mono-tabular">
              {unit ? `${seg.value}${unit}` : `${Math.round((seg.value / total) * 100)}%`}
            </span>
          </button>
        ))}
      </div>

      {focused && (focused.detail || focused.cite) && (
        <div className="flex items-start gap-2 mt-1.5">
          <div className="min-w-0 flex-1">
            <InlineRichText
              text={focused.detail ?? ''}
              cite={focused.cite}
              paragraphMap={paragraphMap}
              onCiteClick={onCiteClick}
              onSeekVideo={onSeekVideo}
              multiline
            />
          </div>
          <AskButton
            label={t(`追问「${focused.label}」`, `Ask about ${focused.label}`)}
            onClick={() =>
              onAsk(
                isZh
                  ? `请展开说说关于「${focused.label}」的具体论据和代表性细节`
                  : `Elaborate on the key arguments and details behind "${focused.label}"`,
              )
            }
          />
        </div>
      )}
    </WidgetShell>
  );
}

/* ---------- 3. Metrics Card ---------- */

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
      <dl
        className={`grid gap-x-5 gap-y-3.5 ${
          widget.items.length === 1
            ? 'grid-cols-1'
            : widget.items.length === 3 || widget.items.length > 4
              ? 'grid-cols-2 min-[360px]:grid-cols-3'
              : 'grid-cols-2'
        }`}
      >
        {widget.items.map((item, idx) => {
          const TrendIcon = item.trend === 'up' ? ArrowUp : item.trend === 'down' ? ArrowDown : null;
          return (
            <div key={`${item.label}-${idx}`} className="group/ask relative min-w-0">
              <dt className="ui-sub pr-5">
                {item.label}
                <CitePill index={item.cite} paragraphMap={paragraphMap} onCiteClick={onCiteClick} />
              </dt>
              <dd className="font-mono-tabular text-[22px] font-semibold leading-[1.35] tracking-[-0.01em] break-words">
                {item.value}
              </dd>
              {(item.delta || item.note) && (
                <dd className="ui-sub">
                  {item.delta && (
                    <span
                      className="inline-flex items-center gap-0.5 mr-1.5 font-medium"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {TrendIcon && <TrendIcon strokeWidth={2} className="w-3 h-3" />}
                      {item.delta}
                    </span>
                  )}
                  {item.note && (
                    <InlineRichText
                      text={item.note}
                      paragraphMap={paragraphMap}
                      onCiteClick={onCiteClick}
                      onSeekVideo={onSeekVideo}
                    />
                  )}
                </dd>
              )}
              <AskButton
                className={`!absolute -top-0.5 right-0 ${REVEAL_ON_HOVER}`}
                label={t(`追问「${item.label}」`, `Ask about ${item.label}`)}
                onClick={() =>
                  onAsk(
                    isZh
                      ? `请进一步解释「${item.label}（${item.value}）」的背景与依据`
                      : `Please explain the context and evidence behind "${item.label} (${item.value})"`,
                  )
                }
              />
            </div>
          );
        })}
      </dl>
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
      <div className="ui-seg flex-wrap mb-2.5" role="group" aria-label={widget.title}>
        {widget.items.map((item, idx) => (
          <button
            key={`${item.label}-${idx}`}
            type="button"
            aria-pressed={idx === safeIndex}
            onClick={() => handleSelectTab(idx)}
            className="!basis-auto"
          >
            <span className="truncate">{item.label}</span>
            {item.badge && (
              <span className="text-[12px] font-normal" style={{ color: 'var(--text-muted)' }}>
                {item.badge}
              </span>
            )}
          </button>
        ))}
      </div>

      {current && (
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <InlineRichText
              text={current.content}
              cite={current.cite}
              paragraphMap={paragraphMap}
              onCiteClick={onCiteClick}
              onSeekVideo={onSeekVideo}
              multiline
            />
          </div>
          <AskButton
            label={t(`追问「${current.label}」`, `Ask about ${current.label}`)}
            onClick={() =>
              onAsk(
                isZh
                  ? `请基于当前页面展开讲讲「${current.label}」的更多细节`
                  : `Tell me more about "${current.label}" based on this page`,
              )
            }
          />
        </div>
      )}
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
          <div className="ui-find !w-[116px] !h-[30px] !px-2.5 !gap-1.5 text-[13px]">
            <Search strokeWidth={1.6} className="w-3.5 h-3.5 shrink-0" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('筛选', 'Filter')}
              aria-label={t('筛选表格', 'Filter the table')}
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="cursor-pointer"
                aria-label={t('清空筛选', 'Clear filter')}
              >
                <X strokeWidth={1.6} className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        ) : undefined
      }
    >
      <div className="overflow-x-auto">
        <table className="w-full border-collapse leading-[1.5]">
          <thead>
            <tr>
              {widget.columns.map((col, cIdx) => {
                const isSorted = sortCol === cIdx;
                const SortIcon = sortDir === 'asc' ? ArrowUp : ArrowDown;
                return (
                  <th
                    key={`${col}-${cIdx}`}
                    aria-sort={
                      isSorted ? (sortDir === 'asc' ? 'ascending' : 'descending') : undefined
                    }
                    className="text-left font-normal pr-3 pb-2 whitespace-nowrap"
                  >
                    <button
                      type="button"
                      onClick={() => handleHeaderSort(cIdx)}
                      title={t('点击排序', 'Click to sort')}
                      className="inline-flex items-center gap-1 text-[12px] cursor-pointer hover:text-[var(--text-primary)]"
                      style={{ color: isSorted ? 'var(--text-primary)' : 'var(--text-muted)' }}
                    >
                      {col}
                      {isSorted && <SortIcon strokeWidth={2} className="w-3 h-3 shrink-0" />}
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {displayRows.length === 0 ? (
              <tr>
                <td colSpan={widget.columns.length} className="ui-sub py-3">
                  {isZh ? `没有包含「${query}」的行` : `No rows matching "${query}"`}
                </td>
              </tr>
            ) : (
              displayRows.map((row, rIdx) => (
                <tr key={rIdx} className="border-t" style={{ borderColor: 'var(--border-subtle)' }}>
                  {row.map((cell, cIdx) => (
                    <td
                      key={cIdx}
                      className={`py-[9px] pr-3 align-top ${
                        cIdx === 0 || widget.highlightCol === cIdx ? 'font-medium' : ''
                      }`}
                      style={{
                        color:
                          widget.highlightCol === cIdx && cIdx !== 0 ? 'var(--ac)' : undefined,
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
  const { t } = useI18n();
  return (
    <WidgetShell title={widget.title} streaming={streaming}>
      <ol>
        {widget.items.map((item, idx) => {
          const isLast = idx === widget.items.length - 1;
          const stepSeconds = item.step ? parseTimestampToSeconds(item.step) : null;
          return (
            <li
              key={`${item.title}-${idx}`}
              className={`relative grid grid-cols-[minmax(20px,auto)_8px_1fr] gap-x-3 ${isLast ? '' : 'pb-3'}`}
            >
              <span
                className="max-w-[84px] text-right font-mono-tabular"
                style={{ color: 'var(--text-muted)' }}
              >
                {stepSeconds !== null && onSeekVideo ? (
                  <button
                    type="button"
                    onClick={() => onSeekVideo(stepSeconds)}
                    title={t('从这里播放', 'Play from here')}
                    className="ui-link"
                  >
                    {item.step}
                  </button>
                ) : (
                  item.step || idx + 1
                )}
              </span>
              <span className="relative">
                <span
                  className="block w-2 h-2 rounded-full mt-[7px]"
                  style={{ backgroundColor: idx === 0 ? 'var(--fill)' : QUIET_FILL }}
                />
                {!isLast && (
                  <span
                    className="absolute left-[3.5px] top-[19px] -bottom-[15px] w-px"
                    style={{ backgroundColor: 'var(--border-strong)' }}
                  />
                )}
              </span>
              <div className="min-w-0">
                <span className={item.detail ? 'font-medium' : ''}>
                  <InlineRichText
                    text={item.title}
                    paragraphMap={paragraphMap}
                    onCiteClick={onCiteClick}
                    onSeekVideo={onSeekVideo}
                  />
                </span>
                <CitePill index={item.cite} paragraphMap={paragraphMap} onCiteClick={onCiteClick} />
                {item.detail && (
                  <div style={{ color: 'var(--text-muted)' }}>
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
            </li>
          );
        })}
      </ol>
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
  const sides = [
    {
      key: 'pros',
      title: widget.prosTitle || t('优点', 'Pros'),
      items: widget.pros,
      Icon: Plus,
      color: 'var(--success)',
      ask: (text: string) =>
        isZh ? `请进一步说明这条优势：「${text}」` : `Elaborate on this pro: "${text}"`,
    },
    {
      key: 'cons',
      title: widget.consTitle || t('局限', 'Cons'),
      items: widget.cons,
      Icon: Minus,
      color: 'var(--danger)',
      ask: (text: string) =>
        isZh ? `请进一步说明这条局限/风险：「${text}」` : `Elaborate on this con/risk: "${text}"`,
    },
  ].filter((side) => side.items.length > 0);

  return (
    <WidgetShell title={widget.title} streaming={streaming}>
      <div
        className={`grid gap-x-5 gap-y-3 ${
          sides.length > 1 ? 'grid-cols-1 min-[360px]:grid-cols-2' : 'grid-cols-1'
        }`}
      >
        {sides.map(({ key, title, items, Icon, color, ask }) => (
          <div key={key} className="min-w-0">
            <div className="ui-sub mb-0.5">{title}</div>
            <ul>
              {items.map((text, idx) => (
                <li key={idx} className="group/ask relative flex items-start gap-[7px] py-[3px]">
                  <Icon
                    strokeWidth={2.2}
                    className="w-[15px] h-[15px] shrink-0 mt-[3px]"
                    style={{ color }}
                  />
                  <span className="min-w-0 flex-1 break-words">
                    <InlineRichText
                      text={text}
                      paragraphMap={paragraphMap}
                      onCiteClick={onCiteClick}
                      onSeekVideo={onSeekVideo}
                    />
                  </span>
                  <AskButton
                    className={`!absolute top-[2px] right-0 !bg-[var(--bg-subtle)] ${REVEAL_ON_HOVER}`}
                    label={t('追问这一条', 'Ask about this')}
                    onClick={() => onAsk(ask(text))}
                  />
                </li>
              ))}
            </ul>
          </div>
        ))}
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
        for (const v of s.values) vals.push(Math.abs(v ?? 0));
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

  // One bar carries the accent: the one the model marked, otherwise the largest
  const highlightIdx = useMemo(() => {
    const marked = widget.items.findIndex((it) => it.tone && it.tone !== 'neutral');
    if (marked >= 0) return marked;
    return widget.items.reduce(
      (best, it, idx) => (it.value > widget.items[best].value ? idx : best),
      0,
    );
  }, [widget.items]);

  return (
    <WidgetShell
      title={widget.title}
      streaming={streaming}
      right={
        unit ? (
          <span className="ui-sub">{unit}</span>
        ) : undefined
      }
    >
      {widget.kind === 'donut' ? (
        <div className="flex flex-wrap items-center gap-5">
          {(() => {
            const size = 104;
            const radius = 38;
            const circumference = 2 * Math.PI * radius;
            const focused = widget.items[hoveredIdx ?? 0] ?? widget.items[0];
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
                      const active = hoveredIdx === null || hoveredIdx === idx;
                      return (
                        <circle
                          key={`${item.label}-${idx}`}
                          cx={size / 2}
                          cy={size / 2}
                          r={radius}
                          fill="none"
                          stroke={seriesFill(idx)}
                          strokeWidth={12}
                          strokeDasharray={`${segLen} ${circumference}`}
                          strokeDashoffset={dashOffset}
                          opacity={active ? 1 : 0.35}
                          className="transition-opacity duration-200"
                          onMouseEnter={() => setHoveredIdx(idx)}
                          onMouseLeave={() => setHoveredIdx(null)}
                        />
                      );
                    })}
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-2 pointer-events-none">
                    <span className="font-mono-tabular text-[14px] font-semibold leading-none">
                      {focusedPct}%
                    </span>
                    <span className="ui-sub max-w-full truncate">{focused?.label}</span>
                  </div>
                </div>

                <div className="min-w-[140px] flex-1">
                  {widget.items.map((item, idx) => {
                    const pct = Math.round((Math.max(0, item.value) / totalPositive) * 100);
                    return (
                      <div
                        key={`${item.label}-${idx}`}
                        onMouseEnter={() => setHoveredIdx(idx)}
                        onMouseLeave={() => setHoveredIdx(null)}
                        className="flex items-center justify-between gap-2 min-h-[28px]"
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-2 h-2 rounded-[2px] shrink-0"
                            style={{ backgroundColor: seriesFill(idx) }}
                          />
                          <span className="truncate">{item.label}</span>
                        </span>
                        <span className="font-mono-tabular font-medium shrink-0">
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
      ) : widget.kind === 'line' && widget.items.length >= 2 && !((widget.series?.length ?? 0) > 1) ? (
        <div className="space-y-2">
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
            const activePt = pts[hoveredIdx ?? pts.length - 1] ?? pts[pts.length - 1];

            return (
              <>
                <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-[112px] overflow-visible">
                  <path d={areaPath} fill="var(--acs)" opacity="0.6" />
                  <path
                    d={linePath}
                    fill="none"
                    stroke="var(--fill)"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  {pts.map((p, idx) => (
                    <g
                      key={idx}
                      onMouseEnter={() => setHoveredIdx(idx)}
                      onMouseLeave={() => setHoveredIdx(null)}
                      >
                      <circle cx={p.x} cy={p.y} r="10" fill="transparent" />
                      <circle
                        cx={p.x}
                        cy={p.y}
                        r={hoveredIdx === idx ? 4.5 : 3}
                        fill={hoveredIdx === idx ? 'var(--fill)' : 'var(--bg-canvas)'}
                        stroke="var(--fill)"
                        strokeWidth="2"
                      />
                    </g>
                  ))}
                </svg>
                <div className="flex items-center justify-between gap-2 font-mono-tabular">
                  <span style={{ color: 'var(--text-muted)' }} className="truncate">
                    {activePt.item.label}
                    {activePt.item.note ? ` · ${activePt.item.note}` : ''}
                  </span>
                  <span className="font-medium shrink-0">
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
        <div>
          <div className="flex flex-wrap gap-x-3.5 gap-y-1 mb-2">
            {widget.series.map((ser, sIdx) => (
              <span
                key={`${ser.name}-${sIdx}`}
                className="ui-sub inline-flex items-center gap-1.5"
              >
                <span
                  className="w-2 h-2 rounded-[2px]"
                  style={{ backgroundColor: seriesFill(sIdx) }}
                />
                {ser.name}
              </span>
            ))}
          </div>
          <div className="space-y-3">
            {widget.items.map((item, idx) => (
              <div key={`${item.label}-${idx}`}>
                <div className="truncate">{item.label}</div>
                {widget.series!.map((ser, sIdx) => {
                  const val = ser.values[idx] ?? null;
                  return (
                    <div key={`${ser.name}-${sIdx}`} className="flex items-center gap-2.5 h-5">
                      <div className="flex-1">
                        {val !== null && (
                          <Bar pct={(Math.abs(val) / maxVal) * 100} fill={seriesFill(sIdx)} />
                        )}
                      </div>
                      <span className="min-w-[44px] text-right font-mono-tabular font-medium shrink-0">
                        {val !== null ? `${val}${unit}` : '–'}
                      </span>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      ) : (
        /* Single-series bar chart */
        <div>
          {widget.items.map((item, idx) => (
            <div
              key={`${item.label}-${idx}`}
              className="group/ask grid grid-cols-[minmax(0,92px)_1fr_auto] items-center gap-x-2.5 min-h-[30px]"
            >
              <span className="truncate" title={item.label}>
                {item.label}
              </span>
              <Bar
                pct={(Math.abs(item.value) / maxVal) * 100}
                fill={idx === highlightIdx ? 'var(--fill)' : QUIET_FILL}
                delay={idx * 0.03}
              />
              <span className="inline-flex items-center gap-1">
                <AskButton
                  className={REVEAL_ON_HOVER}
                  label={t(`追问「${item.label}」`, `Ask about ${item.label}`)}
                  onClick={() =>
                    onAsk(
                      isZh
                        ? `请解读数据项「${item.label}：${item.value}${unit}」背后的原因`
                        : `Explain the context behind "${item.label}: ${item.value}${unit}"`,
                    )
                  }
                />
                <span className="min-w-[36px] text-right font-mono-tabular font-medium">
                  {item.value}
                  {unit}
                </span>
              </span>
              {item.note && <span className="ui-sub col-span-3 -mt-0.5 pb-1">{item.note}</span>}
            </div>
          ))}
        </div>
      )}
    </WidgetShell>
  );
}

function Bar({ pct, fill, delay = 0 }: { pct: number; fill: string; delay?: number }) {
  return (
    <m.div
      initial={{ scaleX: 0 }}
      animate={{ scaleX: 1 }}
      transition={{ duration: 0.34, delay, ease: EASE_FUNCTIONAL }}
      className="h-2.5 rounded-[3px] origin-left"
      style={{ width: `${Math.max(2, Math.min(100, pct))}%`, backgroundColor: fill }}
    />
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
        <span className="ui-sub font-mono-tabular">
          {doneCount} / {widget.items.length}
        </span>
      }
    >
      <div>
        {widget.items.map((item, idx) => {
          const checked = isItemChecked(idx);
          return (
            // A div, not a button: the text can hold citation buttons
            <div
              key={`${item.text}-${idx}`}
              role="checkbox"
              aria-checked={checked}
              tabIndex={0}
              onClick={() => toggleItem(idx)}
              onKeyDown={(e) => {
                if (e.target !== e.currentTarget || (e.key !== ' ' && e.key !== 'Enter')) return;
                e.preventDefault();
                toggleItem(idx);
              }}
              className="flex items-start gap-2.5 py-1.5 rounded-[8px] cursor-pointer"
            >
              <span className="ui-check mt-px" data-checked={checked}>
                <Check strokeWidth={2.6} className="w-3.5 h-3.5" />
              </span>
              <div className="min-w-0 flex-1">
                <span style={{ color: checked ? 'var(--text-muted)' : undefined }}>
                  <InlineRichText
                    text={item.text}
                    paragraphMap={paragraphMap}
                    onCiteClick={onCiteClick}
                    onSeekVideo={onSeekVideo}
                  />
                </span>
                <CitePill index={item.cite} paragraphMap={paragraphMap} onCiteClick={onCiteClick} />
                {item.detail && (
                  <div className="ui-sub">
                    <InlineRichText
                      text={item.detail}
                      paragraphMap={paragraphMap}
                      onCiteClick={onCiteClick}
                      onSeekVideo={onSeekVideo}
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

/* ---------- Public Block Renderer ---------- */

interface IntelligentUIBlockProps {
  messageId: string;
  segmentIndex: number;
  widgets: IUIWidget[];
  isClosed: boolean;
  hasPartialTail?: boolean;
  paragraphMap: Map<number, PageParagraph>;
  sourceCitationMap?: Map<string, IUISourceCitationEntry>;
  onCiteClick: (index: number, snippet?: string, sourceIndex?: number) => void;
  onSeekVideo?: (seconds: number) => void;
  onAsk: (question: string) => void;
  onViewStateChange?: (entry: IUIViewStateEntry) => void;
}

export const IntelligentUIBlock = memo(function IntelligentUIBlock({
  messageId,
  segmentIndex,
  widgets,
  isClosed,
  hasPartialTail = false,
  paragraphMap,
  sourceCitationMap,
  onCiteClick,
  onSeekVideo,
  onAsk,
  onViewStateChange,
}: IntelligentUIBlockProps) {
  const { t } = useI18n();
  if (widgets.length === 0 && !isClosed) {
    return (
      <div className="flex items-center gap-2 text-[13px]" style={{ color: 'var(--text-muted)' }}>
        <FeatherMark live className="w-4 h-4" />
        {t('正在生成视图', 'Building the view')}
      </div>
    );
  }

  return (
    <SourceCitationMapContext.Provider value={sourceCitationMap}>
    <div className="space-y-6">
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
    </SourceCitationMapContext.Provider>
  );
});
