import { m } from 'motion/react';
import { PenLine } from 'lucide-react';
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
      className="ui-pop origin-bottom-left absolute bottom-full left-0 right-0 mb-2 max-w-[440px] p-1.5 z-30"
    >
      <div className="max-h-[min(300px,44vh)] overflow-y-auto">
        {prompts.length === 0 ? (
          <div className="ui-sub px-2.5 py-3">{t('没有匹配的提示词', 'No matching prompts')}</div>
        ) : (
          prompts.map((tpl, idx) => {
            const display = localizePromptDisplay(tpl, locale);
            return (
              <button
                key={tpl.id}
                type="button"
                data-active={idx === selectedIndex}
                onMouseEnter={() => onHoverIndex(idx)}
                onClick={() => onSelect(tpl)}
                className="ui-mi"
              >
                <PromptIcon template={tpl} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{display.name}</span>
                  {display.description && (
                    <span className="ui-sub block truncate">{display.description}</span>
                  )}
                </span>
                {tpl.slashCommand && (
                  <span className="ui-sub shrink-0 font-mono">/{tpl.slashCommand}</span>
                )}
              </button>
            );
          })
        )}
      </div>
      {onManagePrompts && (
        <>
          <div className="ui-sep" />
          <button type="button" onClick={onManagePrompts} className="ui-mi">
            <PenLine strokeWidth={1.6} className="w-[18px] h-[18px]" />
            <span>{t('管理提示词', 'Manage prompts')}</span>
          </button>
        </>
      )}
    </m.div>
  );
}
