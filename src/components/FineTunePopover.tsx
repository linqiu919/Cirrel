import { useEffect, useState, type CSSProperties } from 'react';
import { m } from 'motion/react';
import { ChevronLeft } from 'lucide-react';
import type { ProviderProfile, SessionParamsOverride } from '../types';
import {
  DEFAULT_MAX_OUTPUT_TOKENS,
  MAX_OUTPUT_TOKENS_MAX,
  MAX_OUTPUT_TOKENS_MIN,
  formatTokenPreset,
} from '../lib/defaults';
import { getModelSpecRecommendation } from '../lib/modelSpecs';
import { POPOVER_VARIANTS } from '../lib/motion';
import { useI18n } from '../lib/i18n';
import { Segmented } from './settings/primitives';

interface FineTunePopoverProps {
  profile: ProviderProfile;
  override: SessionParamsOverride;
  onChangeOverride: (next: SessionParamsOverride) => void;
  onBack: () => void;
  onSaveToProfile: () => void;
}

export function FineTunePopover({
  profile,
  override,
  onChangeOverride,
  onBack,
  onSaveToProfile,
}: FineTunePopoverProps) {
  const { t } = useI18n();
  const temperature = override.temperature ?? profile.temperature;
  const maxTokens = override.maxTokens ?? profile.maxTokens;
  const thinkingEnabled = override.thinkingEnabled ?? profile.thinkingEnabled;
  const [maxTokensInput, setMaxTokensInput] = useState(String(maxTokens));

  useEffect(() => {
    setMaxTokensInput(String(maxTokens));
  }, [maxTokens]);

  const maxTemp = profile.protocol === 'anthropic' ? 1.0 : 2.0;
  const modelSpec = getModelSpecRecommendation(profile.model, profile.protocol, {
    availableModels: profile.availableModels,
    thinkingEnabled,
  });
  const hasOverride =
    override.temperature !== undefined ||
    override.maxTokens !== undefined ||
    override.thinkingEnabled !== undefined;

  const shownTemp = Math.min(maxTemp, temperature);

  const commitMaxTokens = () => {
    const parsed = Number(maxTokensInput);
    const clamped = Math.min(
      MAX_OUTPUT_TOKENS_MAX,
      Math.max(
        MAX_OUTPUT_TOKENS_MIN,
        Math.round(
          !Number.isNaN(parsed) && parsed > 0 ? parsed : maxTokens || DEFAULT_MAX_OUTPUT_TOKENS,
        ),
      ),
    );
    setMaxTokensInput(String(clamped));
    if (clamped !== maxTokens) onChangeOverride({ ...override, maxTokens: clamped });
  };

  return (
    <m.div
      variants={POPOVER_VARIANTS}
      initial="initial"
      animate="animate"
      exit="exit"
      className="ui-pop origin-bottom-right absolute bottom-full right-0 mb-2 w-[320px] max-w-full max-h-[min(65vh,460px)] overflow-y-auto px-4 pt-2.5 pb-3 z-30"
    >
      <div className="flex items-center gap-1 -ml-2 mb-2.5">
        <button
          type="button"
          onClick={onBack}
          title={t('返回', 'Back')}
          aria-label={t('返回', 'Back')}
          className="ui-ib ui-ib-sm"
        >
          <ChevronLeft strokeWidth={1.6} className="w-[18px] h-[18px]" />
        </button>
        <span className="flex-1 font-semibold">{t('回答参数', 'Answer settings')}</span>
        <span className="ui-sub">{t('只影响这段对话', 'This chat only')}</span>
      </div>

      <label className="block mb-4">
        <span className="flex items-center justify-between">
          <span>{t('温度', 'Temperature')}</span>
          <span className="font-mono-tabular font-semibold">{temperature.toFixed(1)}</span>
        </span>
        <input
          type="range"
          min={0}
          max={maxTemp}
          step={0.1}
          value={shownTemp}
          onChange={(e) => onChangeOverride({ ...override, temperature: Number(e.target.value) })}
          className="zephyr-slider my-3"
          style={{ '--pct': `${(shownTemp / maxTemp) * 100}%` } as CSSProperties}
        />
        <span className="ui-sub flex justify-between">
          <span>{t('严谨', 'Precise')}</span>
          <span>{t('发散', 'Creative')}</span>
        </span>
      </label>

      <div className="mb-3">
        <div className="flex items-center justify-between gap-2 mb-2">
          <span>{t('单次最大输出', 'Max output')}</span>
          <input
            type="number"
            min={MAX_OUTPUT_TOKENS_MIN}
            max={MAX_OUTPUT_TOKENS_MAX}
            step={1024}
            value={maxTokensInput}
            onChange={(e) => {
              const raw = e.target.value;
              setMaxTokensInput(raw);
              const n = Number(raw);
              if (raw.trim() && !Number.isNaN(n) && n > 0) {
                onChangeOverride({ ...override, maxTokens: n });
              }
            }}
            onBlur={commitMaxTokens}
            aria-label={t('单次最大输出 token 数', 'Max output tokens')}
            className="ui-input font-mono-tabular text-right !w-[96px] !h-[30px] !px-2.5 !text-[13px] !rounded-[9px]"
          />
        </div>
        <Segmented
          label={t('单次最大输出', 'Max output')}
          options={modelSpec.outputPresets.map((val) => ({
            value: val,
            label: formatTokenPreset(val),
          }))}
          value={maxTokens}
          onChange={(val) => onChangeOverride({ ...override, maxTokens: val })}
        />
        {maxTokens !== modelSpec.recommendedMaxOutput && (
          <button
            type="button"
            onClick={() =>
              onChangeOverride({ ...override, maxTokens: modelSpec.recommendedMaxOutput })
            }
            className="ui-link !text-[12px] mt-1.5"
          >
            {t(
              `用这个模型的推荐值 ${formatTokenPreset(modelSpec.recommendedMaxOutput)}`,
              `Use the recommended ${formatTokenPreset(modelSpec.recommendedMaxOutput)}`,
            )}
          </button>
        )}
      </div>

      {hasOverride && (
        <div
          className="flex items-center justify-between gap-3 mt-2 pt-2.5 pb-1 border-t"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <button
            type="button"
            onClick={() => onChangeOverride({})}
            className="ui-link"
            style={{ color: 'var(--text-muted)' }}
          >
            {t('恢复默认', 'Reset')}
          </button>
          <button type="button" onClick={onSaveToProfile} className="ui-link">
            {t('存为此模型的默认值', 'Save as model default')}
          </button>
        </div>
      )}
    </m.div>
  );
}
