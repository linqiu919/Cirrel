import { ChevronLeft } from 'lucide-react';
import type { ProviderProfile } from '../../types';
import { PROTOCOL_META, formatTokenPreset } from '../../lib/defaults';
import {
  formatCompactTokens,
  formatTokenSpeed,
  formatWindowLabel,
  type ContextUsageStats,
} from '../../lib/contextUsage';
import { useI18n } from '../../lib/i18n';

export function formatUsagePercent(percent: number): string {
  return percent > 0 && percent < 1 ? `${percent.toFixed(1)}%` : `${Math.round(percent)}%`;
}

export function UsageBar({ usage }: { usage: ContextUsageStats }) {
  const color =
    usage.ratio >= 0.85 ? 'var(--danger)' : usage.ratio >= 0.65 ? 'var(--warning)' : 'var(--fill)';
  return (
    <div className="h-1 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--bg-hover)' }}>
      <div
        className="h-full rounded-full transition-[width] duration-300"
        style={{
          width: `${Math.min(100, Math.max(usage.usedTokens > 0 ? 2 : 0, usage.percent))}%`,
          backgroundColor: color,
        }}
      />
    </div>
  );
}

function UsageRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1">
      <span className="min-w-0 truncate" style={{ color: 'var(--text-muted)' }} title={label}>
        {label}
      </span>
      <span className="font-mono-tabular shrink-0">{value}</span>
    </div>
  );
}

interface ContextUsagePanelProps {
  usage: ContextUsageStats;
  profile: ProviderProfile;
  maxOutputTokens: number;
  onBack: () => void;
}

/** Usage breakdown shown inside the top bar's "more" menu. */
export function ContextUsagePanel({
  usage,
  profile,
  maxOutputTokens,
  onBack,
}: ContextUsagePanelProps) {
  const { t } = useI18n();
  const speed = usage.lastTokenSpeed;
  const windowLabel = formatWindowLabel(usage.contextWindow);
  const modelLabel = profile.model.trim() || PROTOCOL_META[profile.protocol].shortLabel;

  return (
    <div className="px-2.5 pb-2 text-[13px]">
      <div className="flex items-center gap-1 -ml-2 mb-1.5">
        <button
          type="button"
          onClick={onBack}
          title={t('返回', 'Back')}
          aria-label={t('返回', 'Back')}
          className="ui-ib ui-ib-sm"
        >
          <ChevronLeft strokeWidth={1.6} className="w-[18px] h-[18px]" />
        </button>
        <span className="flex-1 text-[14px] font-semibold">{t('上下文用量', 'Context usage')}</span>
        <span className="font-mono-tabular">{formatUsagePercent(usage.percent)}</span>
      </div>

      <UsageBar usage={usage} />

      <div className="mt-2.5">
        {usage.pageTokens > 0 && (
          <UsageRow
            label={
              usage.sourceCount > 1
                ? t(`网页正文，${usage.sourceCount} 页`, `Page text, ${usage.sourceCount} tabs`)
                : t('网页正文', 'Page text')
            }
            value={`~${formatCompactTokens(usage.pageTokens)}`}
          />
        )}
        {usage.pageBreakdown && usage.pageBreakdown.length > 1 && (
          <div className="pl-3 text-[12px]">
            {usage.pageBreakdown.map((item, idx) => (
              <UsageRow
                key={`${item.url}-${idx}`}
                label={`${idx + 1}. ${item.title}`}
                value={`~${formatCompactTokens(item.tokens)}`}
              />
            ))}
          </div>
        )}
        {usage.messageCount > 0 && (
          <UsageRow
            label={t(`对话历史，${usage.messageCount} 条`, `Chat history, ${usage.messageCount}`)}
            value={`~${formatCompactTokens(usage.historyTokens)}`}
          />
        )}
        {usage.systemTokens > 0 && (
          <UsageRow
            label={t('提示词', 'Prompts')}
            value={`~${formatCompactTokens(usage.systemTokens)}`}
          />
        )}
        {usage.draftTokens > 0 && (
          <UsageRow
            label={t('正在输入的内容', 'Current draft')}
            value={`~${formatCompactTokens(usage.draftTokens)}`}
          />
        )}
      </div>

      <div className="ui-sep !mx-0" />

      <UsageRow
        label={t('已用 / 上限', 'Used / limit')}
        value={`${formatCompactTokens(usage.usedTokens)} / ${windowLabel}`}
      />
      <UsageRow
        label={t('单次最大输出', 'Max output')}
        value={formatTokenPreset(maxOutputTokens)}
      />
      {speed && (
        <UsageRow
          label={t('生成速度', 'Output speed')}
          value={`${speed.source === 'estimate' ? '~' : ''}${formatTokenSpeed(speed.tokensPerSec)}`}
        />
      )}

      <p className="ui-sub mt-2">
        {usage.source === 'api'
          ? t('总用量来自接口，分项为估算值。', 'The total comes from the API; the breakdown is estimated.')
          : t('以上均为估算值。', 'All figures are estimates.')}
        {usage.windowSource === 'custom'
          ? t('上限为手动设置。', ' The limit was set manually.')
          : t(
              `上限按 ${modelLabel} 推断，可在模型设置中修改。`,
              ` The limit is inferred from ${modelLabel}; change it in model settings.`,
            )}
        {usage.ratio >= 0.75 &&
          t('占用较高，建议清空对话。', ' Usage is high; consider clearing the chat.')}
      </p>
    </div>
  );
}
