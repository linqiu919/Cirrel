import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronRight, CheckCircle2, AlertCircle, Brain } from 'lucide-react';
import type { TraceStep } from '../types';
import { useI18n } from '../lib/i18n';
import { EASE_FUNCTIONAL } from '../lib/motion';
import { PixelLoader } from './PixelLoader';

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
  // Once finished, only keep the trace bar when the model actually produced reasoning text
  if (!isStreaming && !hasThinking) return null;
  if (!hasContent && !isStreaming) return null;

  const isReasoningActive = isStreaming && thinking.trim().length > 0;
  const headerLabel = isStreaming
    ? isReasoningActive
      ? t('深度思考中', 'Reasoning...')
      : t('处理网页与生成中', 'Reading & generating...')
    : thinking.trim()
      ? t('思考轨迹', 'Thought Process')
      : t('处理步骤', 'Steps');

  return (
    <div
      className="mb-2.5 rounded-[10px] border overflow-hidden"
      style={{
        backgroundColor: 'var(--bg-subtle)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="fm-pressable w-full flex items-center justify-between gap-2 px-2.5 py-1.5 text-left cursor-pointer"
      >
        <div className="flex items-center gap-2 min-w-0">
          {isStreaming ? (
            <PixelLoader label={headerLabel} startedAt={startedAt} compact />
          ) : (
            <>
              <Brain
                strokeWidth={1.85}
                className="w-4 h-4 shrink-0"
                style={{ color: 'var(--text-secondary)' }}
              />
              <span
                className="text-[12.5px] font-medium truncate"
                style={{ color: 'var(--text-secondary)' }}
              >
                {headerLabel}
              </span>
              {durationMs !== undefined && (
                <span
                  className="font-mono-tabular text-[11.5px]"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {(durationMs / 1000).toFixed(1)}s
                </span>
              )}
            </>
          )}
        </div>

        <motion.span
          animate={{ rotate: expanded ? 90 : 0 }}
          transition={{ duration: 0.16, ease: EASE_FUNCTIONAL }}
          className="shrink-0"
          style={{ color: 'var(--text-muted)' }}
        >
          <ChevronRight strokeWidth={1.85} className="w-4 h-4" />
        </motion.span>
      </button>

      <AnimatePresence initial={false}>
        {expanded && hasContent && (
          <motion.div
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
              className="px-2.5 pb-2.5 pt-1.5 space-y-2 border-t text-[12px]"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              {steps.length > 0 && (
                <div className="space-y-1">
                  {steps.map((step) => (
                    <div
                      key={step.id}
                      className="flex items-center justify-between gap-2"
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        {step.status === 'done' ? (
                          <CheckCircle2
                            strokeWidth={1.85}
                            className="w-3.5 h-3.5 shrink-0"
                            style={{ color: 'var(--success)' }}
                          />
                        ) : step.status === 'error' ? (
                          <AlertCircle
                            strokeWidth={1.85}
                            className="w-3.5 h-3.5 shrink-0"
                            style={{ color: 'var(--danger)' }}
                          />
                        ) : (
                          <span
                            className="w-2 h-2 rounded-full shrink-0 animate-pulse"
                            style={{ backgroundColor: 'var(--accent)' }}
                          />
                        )}
                        <span
                          className="truncate"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          {step.label}
                        </span>
                        {step.detail && (
                          <span
                            className="truncate text-[11px]"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            {step.detail}
                          </span>
                        )}
                      </div>
                      {step.durationMs !== undefined && (
                        <span
                          className="font-mono-tabular text-[11px] shrink-0"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          {step.durationMs < 1000
                            ? `${step.durationMs}ms`
                            : `${(step.durationMs / 1000).toFixed(1)}s`}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {thinking.trim().length > 0 && (
                <div
                  className="max-h-48 overflow-y-auto whitespace-pre-wrap rounded-[7px] p-2 text-[11.5px] leading-relaxed border"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  {thinking.trim()}
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
