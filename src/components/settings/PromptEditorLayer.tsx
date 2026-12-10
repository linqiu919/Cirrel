import { useRef } from 'react';
import { m } from 'motion/react';
import { ArrowLeft, Check, Sparkles } from 'lucide-react';
import type { PromptTemplate } from '../../types';
import { PROMPT_VARIABLES } from '../../lib/defaults';
import { DRAWER_VARIANTS } from '../../lib/motion';
import { localizePromptDisplay, useI18n } from '../../lib/i18n';
import { normalizeSlashCommand } from '../../lib/prompts';
import { Switch } from './primitives';
import type { NotifyFn } from './shared';

interface PromptEditorLayerProps {
  editingPrompt: PromptTemplate;
  allPrompts: PromptTemplate[];
  onChange: (next: PromptTemplate) => void;
  onSave: (saved: PromptTemplate) => void;
  onCancel: () => void;
  onNotify: NotifyFn;
}

export function PromptEditorLayer({
  editingPrompt,
  allPrompts,
  onChange,
  onSave,
  onCancel,
  onNotify,
}: PromptEditorLayerProps) {
  const { locale, isZh, t } = useI18n();
  const promptTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  const handleInsertVariable = (token: string) => {
    const el = promptTextareaRef.current;
    if (!el) {
      onChange({ ...editingPrompt, content: `${editingPrompt.content}${token}` });
      return;
    }
    const start = el.selectionStart ?? editingPrompt.content.length;
    const end = el.selectionEnd ?? editingPrompt.content.length;
    const next =
      editingPrompt.content.slice(0, start) + token + editingPrompt.content.slice(end);
    onChange({ ...editingPrompt, content: next });
    window.requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + token.length, start + token.length);
    });
  };

  const handleSave = () => {
    const name = editingPrompt.name.trim();
    const content = editingPrompt.content.trim();
    if (!name) {
      onNotify('error', t('请填写提示词名称', 'Please enter a prompt name'));
      return;
    }
    if (!content) {
      onNotify('error', t('请填写提示词正文内容', 'Please enter the prompt content'));
      return;
    }

    const slashCommand = normalizeSlashCommand(editingPrompt.slashCommand);
    if (slashCommand) {
      const conflict = allPrompts.find(
        (p) => p.id !== editingPrompt.id && p.slashCommand?.toLowerCase() === slashCommand,
      );
      if (conflict) {
        const conflictName = localizePromptDisplay(conflict, locale).name;
        onNotify(
          'error',
          isZh
            ? `指令 /${slashCommand} 已被「${conflictName}」占用`
            : `Command /${slashCommand} is already used by "${conflictName}"`,
        );
        return;
      }
    }

    onSave({
      ...editingPrompt,
      name,
      slashCommand,
      description: editingPrompt.description.trim(),
      content,
      overrideSystem: editingPrompt.overrideSystem?.trim() || undefined,
      isBuiltin: false,
    });
  };

  return (
    <m.div
      key="prompt-editor"
      variants={DRAWER_VARIANTS}
      initial="initial"
      animate="animate"
      exit="exit"
      className="absolute inset-0 z-20 flex flex-col"
      style={{ backgroundColor: 'var(--bg-canvas)' }}
    >
      <div
        className="flex items-center justify-between px-3 py-2.5 border-b"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <button
          type="button"
          onClick={onCancel}
          className="fm-pressable inline-flex items-center gap-1.5 text-[13px] font-semibold cursor-pointer"
        >
          <ArrowLeft strokeWidth={1.85} className="w-[18px] h-[18px]" />
          {t('编辑自定义提示词', 'Edit Custom Prompt')}
        </button>
        <button
          type="button"
          onClick={handleSave}
          className="fm-pressable inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[8px] text-[12px] font-medium cursor-pointer hover:opacity-90"
          style={{
            backgroundColor: 'var(--btn-primary-bg)',
            color: 'var(--btn-primary-fg)',
          }}
        >
          <Check strokeWidth={2.2} className="w-4 h-4" />
          {t('保存', 'Save')}
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1">
            <label
              className="text-[11.5px] font-medium"
              style={{ color: 'var(--text-secondary)' }}
            >
              {t('提示词名称', 'Prompt Name')}
            </label>
            <input
              type="text"
              value={editingPrompt.name}
              onChange={(e) => onChange({ ...editingPrompt, name: e.target.value })}
              placeholder={t('如：论文精读', 'e.g. Paper Digest')}
              className="w-full rounded-[8px] border px-2.5 py-1.5 text-[12.5px] outline-none focus:border-[var(--accent)]"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
              }}
            />
          </div>

          <div className="space-y-1">
            <label
              className="text-[11.5px] font-medium"
              style={{ color: 'var(--text-secondary)' }}
            >
              {t('/ 快捷指令（可选）', '/ Slash Command (optional)')}
            </label>
            <div className="relative">
              <span
                className="absolute left-2.5 top-1/2 -translate-y-1/2 font-mono-tabular text-[12px]"
                style={{ color: 'var(--text-muted)' }}
              >
                /
              </span>
              <input
                type="text"
                value={editingPrompt.slashCommand || ''}
                onChange={(e) => onChange({ ...editingPrompt, slashCommand: e.target.value })}
                placeholder="paper"
                className="w-full rounded-[8px] border pl-5 pr-2.5 py-1.5 text-[12.5px] font-mono-tabular outline-none focus:border-[var(--accent)]"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                }}
              />
            </div>
          </div>
        </div>

        <div className="space-y-1">
          <label
            className="text-[11.5px] font-medium"
            style={{ color: 'var(--text-secondary)' }}
          >
            {t('简短说明（用于指令面板预览）', 'Short Description')}
          </label>
          <input
            type="text"
            value={editingPrompt.description}
            onChange={(e) => onChange({ ...editingPrompt, description: e.target.value })}
            placeholder={t(
              '提炼研究问题、实验方法与核心结论',
              'Extract research question, methodology & key findings',
            )}
            className="w-full rounded-[8px] border px-2.5 py-1.5 text-[12.5px] outline-none focus:border-[var(--accent)]"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
            }}
          />
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label
              className="text-[11.5px] font-medium"
              style={{ color: 'var(--text-secondary)' }}
            >
              {t('提示词正文', 'Prompt Content')}
            </label>
            <span className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
              {t('点击变量插入光标处', 'Click variable to insert')}
            </span>
          </div>
          <div className="flex flex-wrap gap-1">
            {PROMPT_VARIABLES.map((v) => (
              <button
                key={v.token}
                type="button"
                onClick={() => handleInsertVariable(v.token)}
                className="fm-pressable inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[6px] text-[11px] border hover:bg-[var(--bg-subtle)] cursor-pointer"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)',
                }}
              >
                <Sparkles strokeWidth={1.85} className="w-3 h-3" style={{ color: 'var(--text-primary)' }} />
                <span className="font-mono-tabular">{v.token}</span>
                <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                  {isZh ? v.label : v.labelEn}
                </span>
              </button>
            ))}
          </div>
          <textarea
            ref={promptTextareaRef}
            rows={7}
            value={editingPrompt.content}
            onChange={(e) => onChange({ ...editingPrompt, content: e.target.value })}
            placeholder={t(
              '直接写自然语言提示词即可。若未包含 {{content}}，系统会自动附带当前网页正文作为上下文。',
              'Write your prompt in plain language. If {{content}} is omitted, the current webpage content is attached automatically.',
            )}
            className="w-full rounded-[8px] border p-2.5 text-[12.5px] leading-relaxed outline-none focus:border-[var(--accent)]"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
            }}
          />
        </div>

        <div className="space-y-1">
          <label
            className="text-[11.5px] font-medium"
            style={{ color: 'var(--text-secondary)' }}
          >
            {t(
              '覆盖全局 System Prompt（可选，留空沿用全局）',
              'Override Global System Prompt (optional)',
            )}
          </label>
          <textarea
            rows={3}
            value={editingPrompt.overrideSystem || ''}
            onChange={(e) => onChange({ ...editingPrompt, overrideSystem: e.target.value })}
            placeholder={t(
              '仅当该提示词需要特殊角色设定时填写...',
              'Leave blank to inherit the global System Prompt...',
            )}
            className="w-full rounded-[8px] border p-2 text-[12px] leading-relaxed outline-none focus:border-[var(--accent)]"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
            }}
          />
        </div>

        <div
          className="rounded-[10px] border p-2.5 flex items-center justify-between"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div>
            <div className="text-[12px] font-medium">
              {t('置顶到快捷提示词', 'Pin Prompt')}
            </div>
            <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              {t('优先展示在 / 指令列表顶部', 'Shown first in the / command menu')}
            </div>
          </div>
          <Switch
            size="sm"
            checked={editingPrompt.pinned}
            onChange={(pinned) => onChange({ ...editingPrompt, pinned })}
          />
        </div>
      </div>
    </m.div>
  );
}
