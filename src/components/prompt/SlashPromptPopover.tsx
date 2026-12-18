import { m } from 'motion/react';
import { SlidersHorizontal } from 'lucide-react';
import type { PromptTemplate } from '../../types';
import { POPOVER_VARIANTS } from '../../lib/motion';
import { localizePromptDisplay, useI18n } from '../../lib/i18n';
import { PromptIcon } from '../PromptIcon';

interface SlashPromptPopoverProps {
  prompts: PromptTemplate[];
  selectedIndex: number;
  onHoverIndex: (idx: number) => void;
  onSelect: (tpl: PromptTemplate) => void;
  onManagePrompts?: () => void;
}

export function SlashPromptPopover({
  prompts,
  selectedIndex,
  onHoverIndex,
  onSelect,
  onManagePrompts,
}: SlashPromptPopoverProps) {
  const { locale, t } = useI18n();

  return (
    <m.div
      key="slash-popover"
      variants={POPOVER_VARIANTS}
      initial="initial"
      animate="animate"
      exit="exit"
      className="origin-bottom-left absolute bottom-full left-0 right-0 mb-2 rounded-[12px] border overflow-hidden z-30"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-strong)',
        boxShadow: 'var(--shadow-popover)',
      }}
    >
      <div
        className="px-2.5 py-1.5 border-b flex items-center justify-between gap-2 text-[11px]"
        style={{
          borderColor: 'var(--border-subtle)',
          color: 'var(--text-muted)',
        }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <span className="truncate">{t('选择提示词模板', 'Prompt Templates')}</span>
          <span className="font-mono-tabular opacity-75 hidden sm:inline shrink-0">
            {t('↑↓ · ⏎', '↑↓ · ⏎')}
          </span>
        </div>
        {onManagePrompts ? (
          <button
            type="button"
            onClick={onManagePrompts}
            className="fm-pressable inline-flex items-center gap-1 px-1.5 py-0.5 -mr-1 rounded-[5px] text-[11px] font-medium shrink-0 hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer transition-colors"
            style={{ color: 'var(--text-secondary)' }}
            title={t('管理自定义提示词', 'Manage custom prompts')}
          >
            <SlidersHorizontal strokeWidth={1.85} className="w-3 h-3" />
            <span>{t('管理', 'Manage')}</span>
          </button>
        ) : (
          <span className="font-mono-tabular shrink-0">
            {t('↑↓ 选择 · ⏎ 触发', '↑↓ Select · ⏎ Run')}
          </span>
        )}
      </div>

      <div className="max-h-[min(220px,38vh)] overflow-y-auto p-1">
        {prompts.length === 0 ? (
          <div
            className="px-3 py-4 text-center text-[12px]"
            style={{ color: 'var(--text-muted)' }}
          >
            {t('未找到匹配的提示词模板', 'No matching prompt templates')}
          </div>
        ) : (
          prompts.map((tpl, idx) => {
            const selected = idx === selectedIndex;
            const tplDisplay = localizePromptDisplay(tpl, locale);
            return (
              <button
                key={tpl.id}
                type="button"
                onMouseEnter={() => onHoverIndex(idx)}
                onClick={() => onSelect(tpl)}
                className="w-full flex items-start justify-between gap-2 px-2.5 py-1.5 rounded-[8px] text-left cursor-pointer transition-colors"
                style={{
                  backgroundColor: selected ? 'var(--bg-subtle)' : 'transparent',
                }}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <PromptIcon template={tpl} className="w-[17px] h-[17px] shrink-0" />
                    <span
                      className="text-[13px] font-medium truncate"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {tplDisplay.name}
                    </span>
                    {!tpl.isBuiltin && (
                      <span
                        className="text-[10px] px-1.5 py-[0.5px] rounded font-medium"
                        style={{
                          backgroundColor: 'var(--accent-soft)',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        {t('自定义', 'Custom')}
                      </span>
                    )}
                  </div>
                  {tplDisplay.description && (
                    <div
                      className="text-[11.5px] truncate mt-0.5 pl-[25px]"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {tplDisplay.description}
                    </div>
                  )}
                </div>
                {tpl.slashCommand && (
                  <span
                    className="font-mono-tabular text-[11px] shrink-0 mt-0.5"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    /{tpl.slashCommand}
                  </span>
                )}
              </button>
            );
          })
        )}
      </div>
    </m.div>
  );
}
