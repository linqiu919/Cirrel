import { m } from 'motion/react';
import type { ProviderProfile } from '../../types';
import { PROTOCOL_META, formatTokenPreset } from '../../lib/defaults';
import {
  formatCompactTokens,
  formatTokenSpeed,
  formatWindowLabel,
  type ContextUsageStats,
} from '../../lib/contextUsage';
import { POPOVER_VARIANTS } from '../../lib/motion';
import { useI18n } from '../../lib/i18n';

interface ContextUsagePopoverProps {
  contextUsage: ContextUsageStats;
  activeProfile: ProviderProfile;
  effectiveMaxTokens: number;
  ringStrokeColor: string;
  percentLabel: string;
}

export function ContextUsagePopover({
  contextUsage,
  activeProfile,
  effectiveMaxTokens,
  ringStrokeColor,
  percentLabel,
}: ContextUsagePopoverProps) {
  const { isZh, t } = useI18n();

  return (
    <m.div
      key="context-popover"
      variants={POPOVER_VARIANTS}
      initial="initial"
      animate="animate"
      exit="exit"
      className="origin-bottom-right absolute bottom-full right-2.5 mb-1.5 w-[264px] max-w-[calc(100%-20px)] max-h-[min(65vh,460px)] overflow-y-auto rounded-[12px] border p-3 z-30 space-y-2.5"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-strong)',
        boxShadow: 'var(--shadow-popover)',
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <span
            className="text-[12.5px] font-semibold"
            style={{ color: 'var(--text-primary)' }}
          >
            {t('上下文占用', 'Context Usage')}
          </span>
          <span
            className="text-[10px] px-1.5 py-[0.5px] rounded font-medium"
            style={{
              backgroundColor: 'var(--bg-subtle)',
              color: 'var(--text-muted)',
            }}
          >
            {contextUsage.source === 'api'
              ? t('接口统计', 'API usage')
              : t('实时估算', 'Estimated')}
          </span>
        </div>
        <span
          className="font-mono-tabular text-[13px] font-semibold"
          style={{ color: ringStrokeColor }}
        >
          {percentLabel}
        </span>
      </div>

      <div
        className="h-1.5 w-full rounded-full overflow-hidden"
        style={{ backgroundColor: 'var(--bg-subtle)' }}
      >
        <div
          className="h-full rounded-full transition-all duration-300"
          style={{
            width: `${Math.min(100, Math.max(contextUsage.usedTokens > 0 ? 2 : 0, contextUsage.percent))}%`,
            backgroundColor: ringStrokeColor,
          }}
        />
      </div>

      <div className="space-y-1.5 text-[11.5px]">
        <div className="flex items-center justify-between">
          <span style={{ color: 'var(--text-secondary)' }}>
            {t('已用 / 窗口上限', 'Used / Context Window')}
          </span>
          <span
            className="font-mono-tabular font-semibold"
            style={{ color: 'var(--text-primary)' }}
          >
            {formatCompactTokens(contextUsage.usedTokens)} /{' '}
            {formatWindowLabel(contextUsage.contextWindow)} tok
          </span>
        </div>

        {contextUsage.pageTokens > 0 && (
          <div className="flex items-center justify-between">
            <span style={{ color: 'var(--text-muted)' }}>
              {t('网页正文（估算）', 'Page content (est.)')}
            </span>
            <span
              className="font-mono-tabular"
              style={{ color: 'var(--text-secondary)' }}
            >
              ~{formatCompactTokens(contextUsage.pageTokens)} tok
            </span>
          </div>
        )}

        {contextUsage.messageCount > 0 && (
          <div className="flex items-center justify-between">
            <span style={{ color: 'var(--text-muted)' }}>
              {isZh
                ? `对话历史（${contextUsage.messageCount} 条）`
                : `Chat history (${contextUsage.messageCount})`}
            </span>
            <span
              className="font-mono-tabular"
              style={{ color: 'var(--text-secondary)' }}
            >
              ~{formatCompactTokens(contextUsage.historyTokens)} tok
            </span>
          </div>
        )}

        {contextUsage.draftTokens > 0 && (
          <div className="flex items-center justify-between">
            <span style={{ color: 'var(--text-muted)' }}>
              {t('当前输入草稿', 'Current draft')}
            </span>
            <span
              className="font-mono-tabular"
              style={{ color: 'var(--text-secondary)' }}
            >
              +{formatCompactTokens(contextUsage.draftTokens)} tok
            </span>
          </div>
        )}
        <div className="flex items-center justify-between">
          <span style={{ color: 'var(--text-muted)' }}>
            {t('单次最大输出', 'Max output tokens')}
          </span>
          <span
            className="font-mono-tabular"
            style={{ color: 'var(--text-secondary)' }}
          >
            {formatTokenPreset(effectiveMaxTokens)} tok
          </span>
        </div>

        {contextUsage.lastTokenSpeed && (
          <div className="flex items-center justify-between">
            <span style={{ color: 'var(--text-muted)' }}>
              {contextUsage.lastTokenSpeed.streaming
                ? t('生成速度（实时）', 'Output speed (live)')
                : t('生成速度', 'Output speed')}
            </span>
            <span
              className="font-mono-tabular font-medium"
              style={{ color: 'var(--text-primary)' }}
            >
              {contextUsage.lastTokenSpeed.source === 'estimate' ? '~' : ''}
              {formatTokenSpeed(contextUsage.lastTokenSpeed.tokensPerSec)}
            </span>
          </div>
        )}
      </div>

      <div
        className="pt-2 border-t text-[10.5px] leading-relaxed"
        style={{
          borderColor: 'var(--border-subtle)',
          color: 'var(--text-muted)',
        }}
      >
        {contextUsage.windowSource === 'custom' ? (
          <>
            {t('窗口上限已手动设为 ', 'Context window manually set to ')}
            <span className="font-mono-tabular">
              {formatWindowLabel(contextUsage.contextWindow)}
            </span>
          </>
        ) : (
          <>
            {t('窗口上限按 ', 'Window auto-inferred from ')}
            <span className="font-mono-tabular">
              {activeProfile.model.trim() || PROTOCOL_META[activeProfile.protocol].shortLabel}
            </span>
            {t(' 自动推断为 ', ' as ')}
            <span className="font-mono-tabular">
              {formatWindowLabel(contextUsage.contextWindow)}
            </span>
            {t('（可在模型设置中自定义）', ' (customizable in model settings)')}
          </>
        )}
        {contextUsage.ratio >= 0.75
          ? t(
              '；当前占用较高，建议清空对话以保持回答质量。',
              '. Context usage is high — consider clearing chat for best quality.',
            )
          : t('。', '.')}
      </div>
    </m.div>
  );
}
