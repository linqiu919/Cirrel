import { useMemo, useState } from 'react';
import { m } from 'motion/react';
import {
  Check,
  Search,
  TrendingDown,
  TrendingUp,
  Minus,
  ThumbsUp,
  ThumbsDown,
  MessageSquarePlus,
  Play,
  X,
} from 'lucide-react';
import type {
  IUIChartWidget,
  IUIChecklistWidget,
  IUIMetricsWidget,
  IUIProsConsWidget,
  IUITableWidget,
  IUITabsWidget,
  IUITimelineWidget,
  IUIWidget,
  PageParagraph,
} from '../../types';
import { EASE_FUNCTIONAL, LIST_ITEM_VARIANTS } from '../../lib/motion';
import { useI18n } from '../../lib/i18n';
import { formatTimestamp, parseTimestampToSeconds } from '../../lib/extractors/common';

interface SharedWidgetCallbacks {
  paragraphMap: Map<number, PageParagraph>;
  onCiteClick: (index: number, snippet?: string) => void;
  onSeekVideo?: (seconds: number) => void;
  onAsk: (question: string) => void;
}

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
          ? 'fm-pressable zephyr-seek-pill inline-flex items-center justify-center gap-[3px] px-[5.5px] py-[0.5px] rounded-[5px] font-mono-tabular text-[10px] font-semibold leading-tight cursor-pointer shrink-0'
          : 'fm-pressable zephyr-cite-pill inline-flex items-center justify-center px-[5.5px] py-[0.5px] rounded-[5px] font-mono-tabular text-[10px] font-semibold leading-tight cursor-pointer shrink-0'
      }
    >
      {hasTimestamp && <Play strokeWidth={2.2} className="w-[8px] h-[8px] fill-current shrink-0" />}
      <span>{tsLabel ?? index}</span>
    </button>
  );
}

function CardHeader({
  title,
  right,
}: {
  title?: string;
  right?: React.ReactNode;
}) {
  if (!title && !right) return null;
  return (
    <div
      className="flex items-center justify-between gap-2 px-3 py-2 border-b"
      style={{ borderColor: 'var(--border-subtle)' }}
    >
      <span
        className="text-[12px] font-semibold truncate"
        style={{ color: 'var(--text-primary)' }}
      >
        {title || ''}
      </span>
      {right}
    </div>
  );
}

/* ---------- 1. Metrics Card ---------- */
function MetricsCard({
  widget,
  paragraphMap,
  onCiteClick,
  onAsk,
}: { widget: IUIMetricsWidget } & SharedWidgetCallbacks) {
  const { isZh, t } = useI18n();
  return (
    <div
      className="rounded-[11px] border overflow-hidden"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <CardHeader title={widget.title} />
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
                : 'var(--bg-subtle)';

          return (
            <div
              key={`${item.label}-${idx}`}
              className="group/metric relative rounded-[9px] border p-2.5 flex flex-col justify-between gap-1 transition-colors hover:border-[var(--border-strong)]"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-subtle)',
              }}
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
                    className="opacity-0 group-hover/metric:opacity-100 transition-opacity p-0.5 rounded hover:bg-[var(--bg-subtle)] cursor-pointer"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <MessageSquarePlus strokeWidth={1.85} className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="flex items-baseline justify-between gap-1.5 mt-0.5">
                <span
                  className="font-mono-tabular text-[16px] font-semibold tracking-tight truncate"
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
                      <Minus className="w-3 h-3" />
                    )}
                    {item.delta}
                  </span>
                )}
              </div>

              {item.note && (
                <div
                  className="text-[10.5px] leading-snug line-clamp-2"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {item.note}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ---------- 2. Tabs Card ---------- */
function TabsCard({
  widget,
  paragraphMap,
  onCiteClick,
  onAsk,
}: { widget: IUITabsWidget } & SharedWidgetCallbacks) {
  const { isZh, t } = useI18n();
  const [activeIdx, setActiveIdx] = useState(0);
  const current = widget.items[activeIdx] || widget.items[0];

  return (
    <div
      className="rounded-[11px] border overflow-hidden"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <CardHeader title={widget.title} />
      <div
        className="flex items-center gap-1 px-2 py-1.5 overflow-x-auto border-b"
        style={{
          backgroundColor: 'var(--bg-subtle)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        {widget.items.map((item, idx) => {
          const active = idx === activeIdx;
          return (
            <button
              key={`${item.label}-${idx}`}
              type="button"
              onClick={() => setActiveIdx(idx)}
              className="relative px-2.5 py-1 rounded-[7px] text-[11.5px] font-medium whitespace-nowrap cursor-pointer transition-colors"
              style={{
                color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
              }}
            >
              {active && (
                <span
                  className="absolute inset-0 rounded-[7px] border shadow-xs transition-opacity"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                  }}
                />
              )}
              <span className="relative z-10">{item.label}</span>
            </button>
          );
        })}
      </div>

      {current && (
        <m.div
          key={`${activeIdx}-${current.label}`}
          initial={{ opacity: 0, y: 3 }}
          animate={{ opacity: 1, y: 0, transition: { duration: 0.16, ease: EASE_FUNCTIONAL } }}
          className="p-3 space-y-2"
        >
          <div
            className="text-[12.5px] leading-relaxed whitespace-pre-wrap break-words"
            style={{ color: 'var(--text-primary)' }}
          >
            {current.content}
          </div>
          <div className="flex items-center justify-between pt-0.5">
            <div className="flex items-center gap-1.5">
              {current.cite && (
                <CitePill
                  index={current.cite}
                  paragraphMap={paragraphMap}
                  onCiteClick={onCiteClick}
                />
              )}
            </div>
            <button
              type="button"
              onClick={() =>
                onAsk(
                  isZh
                    ? `请围绕「${current.label}」这部分展开更详细的分析`
                    : `Please elaborate further on "${current.label}"`,
                )
              }
              className="fm-pressable inline-flex items-center gap-1 text-[11px] px-1.5 py-0.5 rounded-[5px] hover:bg-[var(--bg-subtle)] cursor-pointer"
              style={{ color: 'var(--text-muted)' }}
            >
              <MessageSquarePlus strokeWidth={1.85} className="w-3.5 h-3.5" />
              <span>{t('深挖此视角', 'Explore deeper')}</span>
            </button>
          </div>
        </m.div>
      )}
    </div>
  );
}

/* ---------- 3. Filterable Comparison Table ---------- */
function CompareTableCard({ widget }: { widget: IUITableWidget }) {
  const { isZh, t } = useI18n();
  const [query, setQuery] = useState('');

  const filteredRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return widget.rows;
    return widget.rows.filter((row) =>
      row.some((cell) => cell.toLowerCase().includes(q)),
    );
  }, [widget.rows, query]);

  return (
    <div
      className="rounded-[11px] border overflow-hidden"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <CardHeader
        title={widget.title}
        right={
          <span className="font-mono-tabular text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
            {isZh ? `${filteredRows.length} 行` : `${filteredRows.length} rows`}
          </span>
        }
      />

      {widget.rows.length >= 4 && (
        <div
          className="flex items-center gap-1.5 px-2.5 py-1.5 border-b"
          style={{
            backgroundColor: 'var(--bg-canvas)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <Search strokeWidth={1.85} className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('筛选表格内容...', 'Filter table rows...')}
            className="w-full bg-transparent text-[11.5px] outline-none placeholder:text-[var(--text-muted)]"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="p-0.5 cursor-pointer"
              style={{ color: 'var(--text-muted)' }}
            >
              <X strokeWidth={1.85} className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-[12px]">
          <thead>
            <tr style={{ backgroundColor: 'var(--bg-subtle)' }}>
              {widget.columns.map((col, cIdx) => (
                <th
                  key={`${col}-${cIdx}`}
                  className="text-left font-semibold px-2.5 py-1.5 border-b whitespace-nowrap"
                  style={{
                    borderColor: 'var(--border-subtle)',
                    color:
                      widget.highlightCol === cIdx
                        ? 'var(--accent)'
                        : 'var(--text-secondary)',
                  }}
                >
                  {col}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filteredRows.length === 0 ? (
              <tr>
                <td
                  colSpan={widget.columns.length}
                  className="px-3 py-3 text-center text-[11.5px]"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {t('无匹配记录', 'No matching rows')}
                </td>
              </tr>
            ) : (
              filteredRows.map((row, rIdx) => (
                <tr
                  key={rIdx}
                  className="transition-colors hover:bg-[var(--bg-canvas)]"
                  style={{
                    borderTop: rIdx > 0 ? '1px solid var(--border-subtle)' : undefined,
                  }}
                >
                  {row.map((cell, cIdx) => (
                    <td
                      key={cIdx}
                      className="px-2.5 py-1.5 align-top leading-snug"
                      style={{
                        color:
                          widget.highlightCol === cIdx
                            ? 'var(--text-primary)'
                            : cIdx === 0
                              ? 'var(--text-primary)'
                              : 'var(--text-secondary)',
                        fontWeight: cIdx === 0 || widget.highlightCol === cIdx ? 500 : 400,
                        backgroundColor:
                          widget.highlightCol === cIdx ? 'var(--accent-soft)' : undefined,
                      }}
                    >
                      {cell}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function extractStepSeekSeconds(step?: string): number | null {
  if (!step) return null;
  const match = step.match(/(\d{1,2}:\d{2}(?::\d{2})?)/);
  if (!match) return null;
  return parseTimestampToSeconds(match[1]);
}

/* ---------- 4. Timeline / Steps Card ---------- */
function TimelineCard({
  widget,
  paragraphMap,
  onCiteClick,
  onSeekVideo,
  onAsk,
}: { widget: IUITimelineWidget } & SharedWidgetCallbacks) {
  const { isZh, t } = useI18n();
  return (
    <div
      className="rounded-[11px] border overflow-hidden"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <CardHeader title={widget.title} />
      <div className="p-3 space-y-2.5">
        {widget.items.map((item, idx) => {
          const isLast = idx === widget.items.length - 1;
          const stepLabel = item.step || String(idx + 1);
          const seekSec = onSeekVideo ? extractStepSeekSeconds(item.step) : null;
          const isWideStep = stepLabel.length > 2;
          return (
            <div key={`${item.title}-${idx}`} className="group/step relative flex gap-2.5">
              {/* Rail + Badge */}
              <div className="flex flex-col items-center shrink-0">
                {seekSec !== null && onSeekVideo ? (
                  <button
                    type="button"
                    onClick={() => onSeekVideo(seekSec)}
                    title={
                      isZh
                        ? `跳转视频至 ${formatTimestamp(seekSec)}`
                        : `Seek video to ${formatTimestamp(seekSec)}`
                    }
                    className="fm-pressable zephyr-seek-pill min-w-5 h-5 px-1.5 rounded-full inline-flex items-center justify-center gap-[3px] font-mono-tabular text-[10px] font-semibold cursor-pointer"
                  >
                    <Play strokeWidth={2.2} className="w-[8px] h-[8px] fill-current shrink-0" />
                    <span>{stepLabel}</span>
                  </button>
                ) : (
                  <span
                    className={`min-w-5 h-5 ${isWideStep ? 'px-1.5' : 'w-5'} rounded-full flex items-center justify-center font-mono-tabular text-[10px] font-semibold border`}
                    style={{
                      backgroundColor: 'var(--bg-subtle)',
                      borderColor: 'var(--border-strong)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    {stepLabel}
                  </span>
                )}
                {!isLast && (
                  <span
                    className="w-[1px] flex-1 my-1"
                    style={{ backgroundColor: 'var(--border-subtle)' }}
                  />
                )}
              </div>

              {/* Body */}
              <div className={`min-w-0 flex-1 ${isLast ? '' : 'pb-1'}`}>
                <div className="flex items-start justify-between gap-1.5">
                  <span
                    className="text-[12.5px] font-medium leading-snug"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    {item.title}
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
                            ? `请详细说明步骤「${item.title}」的具体细节`
                            : `Please explain the details of step "${item.title}"`,
                        )
                      }
                      title={t('追问此步骤', 'Ask about this step')}
                      className="opacity-0 group-hover/step:opacity-100 transition-opacity p-0.5 rounded hover:bg-[var(--bg-subtle)] cursor-pointer"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <MessageSquarePlus strokeWidth={1.85} className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                {item.detail && (
                  <div
                    className="mt-0.5 text-[11.5px] leading-relaxed"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {item.detail}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ---------- 5. Pros & Cons Card ---------- */
function ProsConsCard({ widget }: { widget: IUIProsConsWidget }) {
  const { t } = useI18n();
  return (
    <div
      className="rounded-[11px] border overflow-hidden"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <CardHeader title={widget.title} />
      <div
        className={`grid gap-2 p-2.5 ${
          widget.pros.length > 0 && widget.cons.length > 0
            ? 'grid-cols-1 sm:grid-cols-2'
            : 'grid-cols-1'
        }`}
      >
        {widget.pros.length > 0 && (
          <div
            className="rounded-[9px] p-2.5 border space-y-1.5"
            style={{
              backgroundColor: 'var(--success-soft)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <div
              className="flex items-center gap-1.5 text-[11.5px] font-semibold"
              style={{ color: 'var(--success)' }}
            >
              <ThumbsUp strokeWidth={1.85} className="w-3.5 h-3.5" />
              <span>{widget.prosTitle || t('优势 / 支持点', 'Pros')}</span>
            </div>
            <ul className="space-y-1 text-[12px] leading-snug list-disc pl-4">
              {widget.pros.map((item, idx) => (
                <li key={idx} style={{ color: 'var(--text-primary)' }}>
                  {item}
                </li>
              ))}
            </ul>
          </div>
        )}

        {widget.cons.length > 0 && (
          <div
            className="rounded-[9px] p-2.5 border space-y-1.5"
            style={{
              backgroundColor: 'var(--danger-soft)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <div
              className="flex items-center gap-1.5 text-[11.5px] font-semibold"
              style={{ color: 'var(--danger)' }}
            >
              <ThumbsDown strokeWidth={1.85} className="w-3.5 h-3.5" />
              <span>{widget.consTitle || t('局限 / 风险点', 'Cons')}</span>
            </div>
            <ul className="space-y-1 text-[12px] leading-snug list-disc pl-4">
              {widget.cons.map((item, idx) => (
                <li key={idx} style={{ color: 'var(--text-primary)' }}>
                  {item}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}

/* ---------- 6. Pure-SVG Mini Chart (Bar & Line) ---------- */
function MiniChartCard({ widget }: { widget: IUIChartWidget }) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const unit = widget.unit || '';

  const maxVal = useMemo(() => {
    const m = Math.max(...widget.items.map((i) => Math.abs(i.value)), 0);
    return m === 0 ? 1 : m;
  }, [widget.items]);

  const activeItem =
    hoveredIdx !== null ? widget.items[hoveredIdx] : widget.items[widget.items.length - 1];

  if (widget.kind === 'line' && widget.items.length >= 2) {
    const W = 320;
    const H = 112;
    const padX = 16;
    const padY = 14;
    const vals = widget.items.map((i) => i.value);
    const minV = Math.min(...vals);
    const maxV = Math.max(...vals);
    const span = maxV - minV || 1;

    const points = widget.items.map((item, i) => {
      const x = padX + (i / (widget.items.length - 1)) * (W - padX * 2);
      const y = H - padY - ((item.value - minV) / span) * (H - padY * 2);
      return { x, y, item, i };
    });

    const polyline = points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
    const areaPath = `M ${points[0].x.toFixed(1)},${H - padY} L ${points
      .map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)
      .join(' L ')} L ${points[points.length - 1].x.toFixed(1)},${H - padY} Z`;

    return (
      <div
        className="rounded-[11px] border overflow-hidden"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <CardHeader
          title={widget.title}
          right={
            activeItem && (
              <span className="font-mono-tabular text-[11px]" style={{ color: 'var(--accent)' }}>
                {activeItem.label}: {activeItem.value}
                {unit}
              </span>
            )
          }
        />
        <div className="px-2.5 pt-2 pb-2.5">
          <div className="w-full max-w-[460px] mx-auto">
            <svg
              viewBox={`0 0 ${W} ${H}`}
              className="w-full aspect-[320/112] overflow-visible"
              onMouseLeave={() => setHoveredIdx(null)}
            >
              {/* Subtle horizontal reference lines */}
              {[0.25, 0.5, 0.75].map((ratio) => {
                const y = padY + ratio * (H - padY * 2);
                return (
                  <line
                    key={ratio}
                    x1={padX}
                    x2={W - padX}
                    y1={y}
                    y2={y}
                    stroke="var(--border-subtle)"
                    strokeDasharray="2 3"
                  />
                );
              })}

              <path d={areaPath} fill="var(--accent-soft)" />
              <polyline
                fill="none"
                stroke="var(--accent)"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                points={polyline}
              />

              {points.map((p) => {
                const active = hoveredIdx === p.i;
                return (
                  <g
                    key={p.i}
                    className="cursor-pointer"
                    onMouseEnter={() => setHoveredIdx(p.i)}
                  >
                    <circle cx={p.x} cy={p.y} r="10" fill="transparent" />
                    <circle
                      cx={p.x}
                      cy={p.y}
                      r={active ? 4.5 : 3}
                      fill="var(--bg-surface)"
                      stroke="var(--accent)"
                      strokeWidth={active ? 2.4 : 1.8}
                    />
                  </g>
                );
              })}
            </svg>
            <div
              className="flex items-center justify-between text-[10.5px] font-mono-tabular px-[5%] mt-0.5"
              style={{ color: 'var(--text-muted)' }}
            >
              <span className="truncate max-w-[45%]">{widget.items[0].label}</span>
              <span className="truncate max-w-[45%]">
                {widget.items[widget.items.length - 1].label}
              </span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Horizontal Bar Chart (ideal for narrow 400px side panel)
  return (
    <div
      className="rounded-[11px] border overflow-hidden"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <CardHeader title={widget.title} />
      <div className="p-3 space-y-2">
        {widget.items.map((item, idx) => {
          const pct = Math.max(4, Math.min(100, (Math.abs(item.value) / maxVal) * 100));
          return (
            <div key={`${item.label}-${idx}`} className="space-y-1">
              <div className="flex items-baseline justify-between gap-2 text-[11.5px]">
                <span className="truncate" style={{ color: 'var(--text-primary)' }}>
                  {item.label}
                  {item.note && (
                    <span className="ml-1 text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                      {item.note}
                    </span>
                  )}
                </span>
                <span
                  className="font-mono-tabular font-semibold shrink-0"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  {item.value}
                  {unit}
                </span>
              </div>
              <div
                className="h-[6px] w-full rounded-full overflow-hidden"
                style={{ backgroundColor: 'var(--bg-subtle)' }}
              >
                <m.div
                  initial={{ width: 0 }}
                  animate={{
                    width: `${pct}%`,
                    transition: { duration: 0.42, delay: idx * 0.04, ease: EASE_FUNCTIONAL },
                  }}
                  className="h-full rounded-full"
                  style={{ backgroundColor: 'var(--accent)' }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ---------- 7. Interactive Checklist Card ---------- */
function ChecklistCard({
  widget,
  paragraphMap,
  onCiteClick,
}: { widget: IUIChecklistWidget } & Omit<SharedWidgetCallbacks, 'onAsk'>) {
  const { t } = useI18n();
  const [checkedMap, setCheckedMap] = useState<Record<number, boolean>>(() => {
    const init: Record<number, boolean> = {};
    widget.items.forEach((it, i) => {
      if (it.checked) init[i] = true;
    });
    return init;
  });

  const doneCount = widget.items.filter((_, i) => checkedMap[i]).length;
  const pct = widget.items.length > 0 ? (doneCount / widget.items.length) * 100 : 0;

  return (
    <div
      className="rounded-[11px] border overflow-hidden"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <CardHeader
        title={widget.title || t('行动清单', 'Checklist')}
        right={
          <span className="font-mono-tabular text-[11px]" style={{ color: 'var(--text-muted)' }}>
            {doneCount}/{widget.items.length}
          </span>
        }
      />
      <div className="h-[2px] w-full" style={{ backgroundColor: 'var(--bg-subtle)' }}>
        <m.div
          animate={{ width: `${pct}%` }}
          transition={{ duration: 0.22, ease: EASE_FUNCTIONAL }}
          className="h-full"
          style={{ backgroundColor: 'var(--accent)' }}
        />
      </div>
      <div className="p-2 space-y-1">
        {widget.items.map((item, idx) => {
          const checked = Boolean(checkedMap[idx]);
          return (
            <div
              key={`${item.text}-${idx}`}
              role="checkbox"
              aria-checked={checked}
              tabIndex={0}
              onClick={() =>
                setCheckedMap((prev) => ({ ...prev, [idx]: !prev[idx] }))
              }
              onKeyDown={(e) => {
                if (e.key === ' ' || e.key === 'Enter') {
                  e.preventDefault();
                  setCheckedMap((prev) => ({ ...prev, [idx]: !prev[idx] }));
                }
              }}
              className="flex items-start gap-2 px-2 py-1.5 rounded-[8px] hover:bg-[var(--bg-subtle)] cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]"
            >
              <span
                className="mt-[2px] w-4 h-4 rounded-[5px] border flex items-center justify-center shrink-0 transition-colors"
                style={{
                  backgroundColor: checked ? 'var(--btn-primary-bg)' : 'var(--bg-surface)',
                  borderColor: checked ? 'var(--btn-primary-bg)' : 'var(--border-strong)',
                  color: 'var(--btn-primary-fg)',
                }}
              >
                {checked && <Check className="w-3 h-3 stroke-[2.6]" />}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-1.5">
                  <span
                    className={`text-[12.5px] leading-snug transition-opacity ${
                      checked ? 'line-through opacity-55' : ''
                    }`}
                    style={{ color: 'var(--text-primary)' }}
                  >
                    {item.text}
                  </span>
                  <CitePill
                    index={item.cite}
                    paragraphMap={paragraphMap}
                    onCiteClick={onCiteClick}
                  />
                </div>
                {item.detail && (
                  <div
                    className={`text-[11px] leading-snug mt-0.5 ${checked ? 'opacity-50' : ''}`}
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {item.detail}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ---------- Main Intelligent UI Block Renderer ---------- */
interface IntelligentUIBlockProps {
  widgets: IUIWidget[];
  isClosed: boolean;
  paragraphMap: Map<number, PageParagraph>;
  onCiteClick: (index: number, snippet?: string) => void;
  onSeekVideo?: (seconds: number) => void;
  onAsk: (question: string) => void;
}

export function IntelligentUIBlock({
  widgets,
  isClosed,
  paragraphMap,
  onCiteClick,
  onSeekVideo,
  onAsk,
}: IntelligentUIBlockProps) {
  const { t } = useI18n();
  if (isClosed && widgets.length === 0) return null;

  return (
    <div className="my-2.5 space-y-2.5">
      {widgets.map((widget, idx) => (
        <m.div
          key={`${widget.type}-${idx}`}
          variants={LIST_ITEM_VARIANTS}
          initial="initial"
          animate="animate"
        >
          {widget.type === 'metrics' && (
            <MetricsCard
              widget={widget}
              paragraphMap={paragraphMap}
              onCiteClick={onCiteClick}
              onSeekVideo={onSeekVideo}
              onAsk={onAsk}
            />
          )}
          {widget.type === 'tabs' && (
            <TabsCard
              widget={widget}
              paragraphMap={paragraphMap}
              onCiteClick={onCiteClick}
              onSeekVideo={onSeekVideo}
              onAsk={onAsk}
            />
          )}
          {widget.type === 'table' && <CompareTableCard widget={widget} />}
          {widget.type === 'timeline' && (
            <TimelineCard
              widget={widget}
              paragraphMap={paragraphMap}
              onCiteClick={onCiteClick}
              onSeekVideo={onSeekVideo}
              onAsk={onAsk}
            />
          )}
          {widget.type === 'proscons' && <ProsConsCard widget={widget} />}
          {widget.type === 'chart' && <MiniChartCard widget={widget} />}
          {widget.type === 'checklist' && (
            <ChecklistCard
              widget={widget}
              paragraphMap={paragraphMap}
              onCiteClick={onCiteClick}
            />
          )}
        </m.div>
      ))}

      {!isClosed && (
        <div
          className="rounded-[11px] border px-3 py-2.5 flex items-center gap-2 text-[11.5px]"
          style={{
            backgroundColor: 'var(--bg-subtle)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <span
            className="w-2 h-2 rounded-full animate-pulse shrink-0"
            style={{ backgroundColor: 'var(--accent)' }}
          />
          <span className="zephyr-shimmer-text font-medium">
            {t('正在构建智能视图组件...', 'Building visual component...')}
          </span>
        </div>
      )}
    </div>
  );
}
