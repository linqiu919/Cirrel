import { useState } from 'react';
import { AnimatePresence, m } from 'motion/react';
import { Check, ChevronRight, AlertCircle } from 'lucide-react';
import type { TraceStep } from '../types';
import { useI18n } from '../lib/i18n';
import { EASE_FUNCTIONAL } from '../lib/motion';
import { ReadingLoader } from './FeatherMark';

interface ThinkingTraceProps {
  steps?: TraceStep[];
  thinking?: string;
  isStreaming: boolean;
  startedAt: number;
  durationMs?: number;
}

export function ThinkingTrace({
  steps = [],
  thinking = '',
  isStreaming,
  startedAt,
  durationMs,
}: ThinkingTraceProps) {
  const { t } = useI18n();
  const [expanded, setExpanded] = useState(false);

  const hasThinking = thinking.trim().length > 0;
  const hasContent = steps.length > 0 || hasThinking;
  // Once finished, only keep the trace row when the model actually produced reasoning text
  if (!isStreaming && !hasThinking) return null;

  const seconds = durationMs !== undefined ? (durationMs / 1000).toFixed(1) : null;

  return (
    <div className="mb-3">
      <button
        type="button"
        disabled={!hasContent}
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className="inline-flex items-center gap-1.5 max-w-full min-h-[28px] text-[13px] text-left cursor-pointer disabled:cursor-default"
      >
        {isStreaming ? (
          <ReadingLoader
            label={
              hasThinking
                ? t('正在思考', 'Thinking')
                : t('正在读网页和生成', 'Reading and generating')
            }
            startedAt={startedAt}
          />
        ) : (
          <span style={{ color: 'var(--text-muted)' }}>
            {seconds
              ? t(`思考过程 · 共 ${seconds} 秒`, `Reasoning · ${seconds}s total`)
              : t('思考过程', 'Reasoning')}
          </span>
        )}
        {hasContent && (
          <ChevronRight
            strokeWidth={1.6}
            className={`w-4 h-4 shrink-0 transition-transform duration-150 ${expanded ? 'rotate-90' : ''}`}
            style={{ color: 'var(--text-muted)' }}
          />
        )}
      </button>

      <AnimatePresence initial={false}>
        {expanded && hasContent && (
          <m.div
            key="trace-body"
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
            className="overflow-hidden"
          >
            <div
              className="mt-1.5 ml-2 pl-4 border-l space-y-2 text-[13px]"
              style={{ borderColor: 'var(--border-strong)', color: 'var(--text-muted)' }}
            >
              {steps.map((step) => (
                <div key={step.id} className="flex items-center gap-2">
                  {step.status === 'done' ? (
                    <Check strokeWidth={2} className="w-3.5 h-3.5 shrink-0" />
                  ) : step.status === 'error' ? (
                    <AlertCircle
                      strokeWidth={1.8}
                      className="w-3.5 h-3.5 shrink-0"
                      style={{ color: 'var(--danger)' }}
                    />
                  ) : (
                    <span className="w-3.5 flex justify-center shrink-0">
                      <span
                        className="w-1.5 h-1.5 rounded-full animate-pulse"
                        style={{ backgroundColor: 'var(--ac)' }}
                      />
                    </span>
                  )}
                  <span
                    className="truncate"
                    style={step.status === 'running' ? { color: 'var(--text-primary)' } : undefined}
                  >
                    {step.label}
                    {step.detail ? ` · ${step.detail}` : ''}
                  </span>
                  {step.durationMs !== undefined && (
                    <span className="font-mono-tabular ml-auto shrink-0 text-[12px]">
                      {step.durationMs < 1000
                        ? `${step.durationMs}ms`
                        : `${(step.durationMs / 1000).toFixed(1)}s`}
                    </span>
                  )}
                </div>
              ))}

              {hasThinking && (
                <div className="max-h-56 overflow-y-auto whitespace-pre-wrap leading-[1.7]">
                  {thinking.trim()}
                </div>
              )}
            </div>
          </m.div>
        )}
      </AnimatePresence>
    </div>
  );
}
