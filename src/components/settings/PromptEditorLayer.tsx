import { useRef, useState } from 'react';
import { m } from 'motion/react';
import { Trash2 } from 'lucide-react';
import type { PromptTemplate } from '../../types';
import { PROMPT_VARIABLES } from '../../lib/defaults';
import { DRAWER_VARIANTS } from '../../lib/motion';
import { localizePromptDisplay, useI18n } from '../../lib/i18n';
import { normalizeSlashCommand } from '../../lib/prompts';
import { LayerHeader } from '../LayerHeader';
import { SettingsToggleRow } from './primitives';
import type { NotifyFn } from './shared';

interface PromptEditorLayerProps {
  editingPrompt: PromptTemplate;
  allPrompts: PromptTemplate[];
  onChange: (next: PromptTemplate) => void;
  isSaved: boolean;
  isDefault: boolean;
  onSave: (saved: PromptTemplate, makeDefault: boolean) => void;
  onDelete: (id: string) => void;
  onCancel: () => void;
  onNotify: NotifyFn;
}

export function PromptEditorLayer({
  editingPrompt,
  allPrompts,
  isSaved,
  isDefault,
  onChange,
  onSave,
  onDelete,
  onCancel,
  onNotify,
}: PromptEditorLayerProps) {
  const { locale, isZh, t } = useI18n();
  const [makeDefault, setMakeDefault] = useState(isDefault);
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

    const saved: PromptTemplate = {
      ...editingPrompt,
      name,
      slashCommand,
      description: editingPrompt.description.trim(),
      content,
      overrideSystem: editingPrompt.overrideSystem?.trim() || undefined,
      isBuiltin: false,
    };
    onSave(saved, makeDefault);
  };

  const handleDelete = () => {
    if (
      window.confirm(
        t(`删除提示词「${editingPrompt.name}」吗？`, `Delete the prompt "${editingPrompt.name}"?`),
      )
    ) {
      onDelete(editingPrompt.id);
    }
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
      <LayerHeader
        title={isSaved ? t('编辑提示词', 'Edit prompt') : t('新建提示词', 'New prompt')}
        onBack={onCancel}
      >
        {isSaved && (
          <button
            type="button"
            onClick={handleDelete}
            title={t('删除', 'Delete')}
            aria-label={t('删除', 'Delete')}
            className="ui-ib ui-ib-danger fm-pressable"
          >
            <Trash2 strokeWidth={1.6} className="w-[18px] h-[18px]" />
          </button>
        )}
      </LayerHeader>

      <div className="flex-1 min-h-0 overflow-y-auto px-5 pt-4 pb-6 space-y-4">
        <label className="block">
          <span className="ui-label">{t('名称', 'Name')}</span>
          <input
            type="text"
            value={editingPrompt.name}
            onChange={(e) => onChange({ ...editingPrompt, name: e.target.value })}
            placeholder={t('例如：论文精读', 'e.g. Paper digest')}
            className="ui-input"
          />
        </label>

        <label className="block">
          <span className="ui-label">{t('说明', 'Description')}</span>
          <input
            type="text"
            value={editingPrompt.description}
            onChange={(e) => onChange({ ...editingPrompt, description: e.target.value })}
            placeholder={t('提炼研究问题、方法与结论', 'Question, method and findings')}
            className="ui-input"
          />
        </label>

        <label className="block">
          <span className="ui-label">
            {t('快捷指令', 'Command')}
            <span className="ui-sub">{t('可不填', 'Optional')}</span>
          </span>
          <span className="relative block">
            <span
              className="absolute left-3 top-1/2 -translate-y-1/2"
              style={{ color: 'var(--text-muted)' }}
            >
              /
            </span>
            <input
              type="text"
              value={editingPrompt.slashCommand || ''}
              onChange={(e) => onChange({ ...editingPrompt, slashCommand: e.target.value })}
              placeholder="paper"
              className="ui-input !pl-6"
            />
          </span>
        </label>

        <div>
          <label className="block">
            <span className="ui-label">{t('正文', 'Prompt')}</span>
            <textarea
              ref={promptTextareaRef}
              rows={8}
              value={editingPrompt.content}
              onChange={(e) => onChange({ ...editingPrompt, content: e.target.value })}
              placeholder={t(
                '用平常的话写就行。没有插入网页正文时，会自动附上。',
                'Write in plain language. The page text is attached automatically if you leave it out.',
              )}
              className="ui-input"
            />
          </label>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span className="text-[13px]" style={{ color: 'var(--text-muted)' }}>
              {t('插入', 'Insert')}
            </span>
            {PROMPT_VARIABLES.map((v) => (
              <button
                key={v.token}
                type="button"
                onClick={() => handleInsertVariable(v.token)}
                title={v.token}
                className="ui-btn ui-btn-sm fm-pressable !px-2.5"
              >
                {isZh ? v.label : v.labelEn}
              </button>
            ))}
          </div>
        </div>

        <label className="block">
          <span className="ui-label">
            System Prompt
            <span className="ui-sub">{t('不填就用全局的', 'Empty uses the global one')}</span>
          </span>
          <textarea
            rows={3}
            value={editingPrompt.overrideSystem || ''}
            onChange={(e) => onChange({ ...editingPrompt, overrideSystem: e.target.value })}
            className="ui-input"
          />
        </label>

        <div className="ui-group">
          <SettingsToggleRow
            title={t('设为默认总结', 'Use for summaries by default')}
            checked={makeDefault}
            onChange={setMakeDefault}
          />
          <SettingsToggleRow
            title={t('置顶', 'Pin')}
            description={t('排在指令列表最前面', 'Listed first in the command menu')}
            checked={editingPrompt.pinned}
            onChange={(pinned) => onChange({ ...editingPrompt, pinned })}
          />
        </div>
      </div>

      <div
        className="shrink-0 flex gap-2.5 px-5 py-3 border-t"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <button type="button" onClick={onCancel} className="ui-btn fm-pressable flex-1">
          {t('取消', 'Cancel')}
        </button>
        <button type="button" onClick={handleSave} className="ui-btn ui-btn-pri fm-pressable flex-1">
          {t('保存', 'Save')}
        </button>
      </div>
    </m.div>
  );
}
