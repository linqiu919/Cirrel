import { motion } from 'motion/react';
import { RotateCcw, Save } from 'lucide-react';
import type { ProviderProfile, SessionParamsOverride } from '../types';
import {
  DEFAULT_MAX_OUTPUT_TOKENS,
  MAX_OUTPUT_TOKEN_PRESETS,
  MAX_OUTPUT_TOKENS_MAX,
  MAX_OUTPUT_TOKENS_MIN,
  formatTokenPreset,
} from '../lib/defaults';
import { POPOVER_VARIANTS } from '../lib/motion';
import { useI18n } from '../lib/i18n';

interface FineTunePopoverProps {
  profile: ProviderProfile;
  override: SessionParamsOverride;
  onChangeOverride: (next: SessionParamsOverride) => void;
  onSaveToProfile: () => void;
}

function getTempHint(temp: number, isZh: boolean): string {
  if (temp <= 0.3) return isZh ? '精准克制' : 'Precise';
  if (temp <= 0.8) return isZh ? '均衡自然' : 'Balanced';
  if (temp <= 1.3) return isZh ? '发散创意' : 'Creative';
  return isZh ? '高随机性' : 'Exploratory';
}

export function FineTunePopover({
  profile,
  override,
  onChangeOverride,
  onSaveToProfile,
}: FineTunePopoverProps) {
  const { isZh, t } = useI18n();
  const temperature = override.temperature ?? profile.temperature;
  const maxTokens = override.maxTokens ?? profile.maxTokens;
  const thinkingEnabled = override.thinkingEnabled ?? profile.thinkingEnabled;

  const maxTemp = profile.protocol === 'anthropic' ? 1.0 : 2.0;
  const hasOverride =
    override.temperature !== undefined ||
    override.maxTokens !== undefined ||
    override.thinkingEnabled !== undefined;

  return (
    <motion.div
      variants={POPOVER_VARIANTS}
      initial="initial"
      animate="animate"
      exit="exit"
      className="origin-bottom-right absolute bottom-full right-0 mb-2 w-[276px] rounded-[12px] border p-3 z-30"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-strong)',
        boxShadow: 'var(--shadow-popover)',
      }}
    >
      <div className="flex items-center justify-between mb-2.5">
        <div>
          <div
            className="text-[12.5px] font-semibold"
            style={{ color: 'var(--text-primary)' }}
          >
            {t('当前会话参数微调', 'Session Fine-Tune')}
          </div>
          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            {t('仅影响当前对话，不污染全局配置', 'Applies to this conversation only')}
          </div>
        </div>
        {hasOverride && (
          <button
            type="button"
            onClick={() => onChangeOverride({})}
            title={t('重置为配置默认', 'Reset to profile defaults')}
            className="fm-pressable p-1.5 rounded-[7px] hover:bg-[var(--bg-subtle)] cursor-pointer"
            style={{ color: 'var(--text-secondary)' }}
          >
            <RotateCcw strokeWidth={1.85} className="w-4 h-4" />
          </button>
        )}
      </div>

      <div className="space-y-3">
        {/* Temperature */}
        <div>
          <div className="flex items-center justify-between text-[11.5px] mb-1">
            <span style={{ color: 'var(--text-secondary)' }}>Temperature</span>
            <span className="font-mono-tabular flex items-center gap-1.5">
              <span className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                {getTempHint(temperature, isZh)}
              </span>
              <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                {temperature.toFixed(1)}
              </span>
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={maxTemp}
            step={0.1}
            value={Math.min(maxTemp, temperature)}
            onChange={(e) =>
              onChangeOverride({
                ...override,
                temperature: Number(e.target.value),
              })
            }
            className="zephyr-slider"
          />
        </div>

        {/* Max Tokens */}
        <div>
          <div className="flex items-center justify-between text-[11.5px] mb-1.5">
            <span style={{ color: 'var(--text-secondary)' }}>Max Output Tokens</span>
            <input
              type="number"
              min={MAX_OUTPUT_TOKENS_MIN}
              max={MAX_OUTPUT_TOKENS_MAX}
              step={1024}
              value={maxTokens}
              onChange={(e) => {
                const n = Number(e.target.value);
                if (!Number.isNaN(n)) {
                  onChangeOverride({ ...override, maxTokens: n });
                }
              }}
              onBlur={() =>
                onChangeOverride({
                  ...override,
                  maxTokens: Math.min(
                    MAX_OUTPUT_TOKENS_MAX,
                    Math.max(
                      MAX_OUTPUT_TOKENS_MIN,
                      Math.round(maxTokens || DEFAULT_MAX_OUTPUT_TOKENS),
                    ),
                  ),
                })
              }
              className="w-24 text-right rounded border px-1.5 py-0.5 font-mono-tabular text-[11.5px] font-semibold outline-none focus:border-[var(--accent-border)]"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />
          </div>
          <div className="grid grid-cols-4 gap-1">
            {MAX_OUTPUT_TOKEN_PRESETS.map((val) => {
              const active = maxTokens === val;
              return (
                <button
                  key={val}
                  type="button"
                  onClick={() => onChangeOverride({ ...override, maxTokens: val })}
                  className="fm-pressable py-1 rounded-[7px] font-mono-tabular text-[11.5px] border cursor-pointer"
                  style={{
                    backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-subtle)',
                    borderColor: active ? 'var(--accent-border)' : 'transparent',
                    color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                    fontWeight: active ? 600 : 400,
                  }}
                >
                  {formatTokenPreset(val)}
                </button>
              );
            })}
          </div>
        </div>

        {/* Thinking toggle (all protocols; disabled by default) */}
        <div
          className="flex items-center justify-between pt-1 border-t"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div>
            <div className="text-[12px] font-medium" style={{ color: 'var(--text-primary)' }}>
              {t('深度思考（Thinking）', 'Deep Thinking')}
            </div>
            <div className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
              {t('默认关闭，手动开启后展示推理链', 'Off by default; enable for reasoning trace')}
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={thinkingEnabled}
            onClick={() =>
              onChangeOverride({
                ...override,
                thinkingEnabled: !thinkingEnabled,
              })
            }
            className="fm-switch fm-switch-sm relative w-8 h-[18px] rounded-full cursor-pointer"
            style={{
              backgroundColor: thinkingEnabled ? 'var(--switch-on-bg)' : 'var(--switch-off-bg)',
            }}
          >
            <span
              className="fm-switch-thumb block w-3.5 h-3.5 rounded-full shadow"
              style={{
                backgroundColor: thinkingEnabled
                  ? 'var(--switch-on-thumb)'
                  : 'var(--switch-off-thumb)',
                transform: thinkingEnabled ? 'translateX(16px)' : 'translateX(2px)',
              }}
            />
          </button>
        </div>
      </div>

      {hasOverride && (
        <div className="mt-3 pt-2 border-t flex justify-end" style={{ borderColor: 'var(--border-subtle)' }}>
          <button
            type="button"
            onClick={onSaveToProfile}
            className="fm-pressable inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[7px] text-[12px] font-medium hover:bg-[var(--bg-subtle)] cursor-pointer"
            style={{ color: 'var(--text-primary)' }}
          >
            <Save strokeWidth={1.85} className="w-3.5 h-3.5" />
            {t('存为当前模型默认值', 'Save as model default')}
          </button>
        </div>
      )}
    </motion.div>
  );
}
