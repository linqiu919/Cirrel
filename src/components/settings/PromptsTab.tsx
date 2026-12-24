import React, { useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronRight, Pin } from 'lucide-react';
import type { AppSettings, PromptTemplate } from '../../types';
import { BUILTIN_PROMPTS, DEFAULT_GLOBAL_SYSTEM_PROMPT } from '../../lib/defaults';
import { localizePromptDisplay, useI18n } from '../../lib/i18n';
import { exportCustomPromptsJson, parseImportedPromptsJson } from '../../lib/prompts';
import { DisclosureRow, RowText } from './primitives';
import type { NotifyFn } from './shared';

interface PromptsTabProps {
  settings: AppSettings;
  onUpdateSettings: (next: AppSettings) => void;
  onEditPrompt: (tpl: PromptTemplate) => void;
  onNotify: NotifyFn;
}

export function PromptsTab({
  settings,
  onUpdateSettings,
  onEditPrompt,
  onNotify,
}: PromptsTabProps) {
  const { locale, isZh, t } = useI18n();
  const [showSystemEditor, setShowSystemEditor] = useState(false);
  const [openBuiltinId, setOpenBuiltinId] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const openNewPrompt = () => {
    onEditPrompt({
      id: `custom-${Date.now()}`,
      name: '',
      slashCommand: '',
      description: '',
      content: '',
      overrideSystem: '',
      isBuiltin: false,
      pinned: true,
      order: settings.customPrompts.length,
    });
  };

  const cloneBuiltinPrompt = (builtin: PromptTemplate) => {
    const display = localizePromptDisplay(builtin, locale);
    onEditPrompt({
      ...builtin,
      id: `custom-${Date.now()}`,
      name: isZh ? `${display.name}（自定义）` : `${display.name} (Custom)`,
      description: display.description,
      slashCommand: builtin.slashCommand ? `${builtin.slashCommand}-custom` : '',
      isBuiltin: false,
      pinned: true,
      order: settings.customPrompts.length,
    });
  };

  const handleMoveCustomPrompt = (id: string, delta: -1 | 1) => {
    const sorted = [...settings.customPrompts].sort((a, b) => a.order - b.order);
    const idx = sorted.findIndex((p) => p.id === id);
    const targetIdx = idx + delta;
    if (idx === -1 || targetIdx < 0 || targetIdx >= sorted.length) return;
    [sorted[idx], sorted[targetIdx]] = [sorted[targetIdx], sorted[idx]];
    const reordered = sorted.map((p, i) => ({ ...p, order: i }));
    onUpdateSettings({ ...settings, customPrompts: reordered });
  };

  const handleExportPrompts = () => {
    const json = exportCustomPromptsJson(settings.customPrompts);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cirrel-prompts-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify('success', t('提示词已导出', 'Prompts exported'));
  };

  const handleImportPrompts = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const imported = parseImportedPromptsJson(String(reader.result || ''));
        if (imported.length === 0) {
          onNotify('error', t('未在文件中发现有效提示词', 'No valid prompts found in file'));
          return;
        }
        const existingMap = new Map(settings.customPrompts.map((p) => [p.id, p]));
        for (const item of imported) {
          existingMap.set(item.id, item);
        }
        const merged = Array.from(existingMap.values()).map((p, i) => ({ ...p, order: i }));
        onUpdateSettings({ ...settings, customPrompts: merged });
        onNotify(
          'success',
          t(`已导入 ${imported.length} 条提示词`, `Imported ${imported.length} prompts`),
        );
      } catch (err) {
        onNotify(
          'error',
          t('导入失败', 'Import failed'),
          err instanceof Error ? err.message : t('JSON 解析错误', 'Invalid JSON format'),
        );
      } finally {
        e.target.value = '';
      }
    };
    reader.readAsText(file);
  };

  const sortedCustom = [...settings.customPrompts].sort((a, b) => a.order - b.order);
  const defaultMark = (
    <span className="shrink-0 text-[13px] font-medium" style={{ color: 'var(--ac)' }}>
      {t('默认', 'Default')}
    </span>
  );

  return (
    <>
      <section>
        <div className="ui-cap">
          <span>{t('我的提示词', 'My prompts')}</span>
          <button type="button" onClick={openNewPrompt} className="ui-link">
            {t('新建', 'New')}
          </button>
        </div>
        {sortedCustom.length === 0 ? (
          <div className="ui-note">
            {t(
              '还没有。新建一个，或复制下面的内置提示词来改。',
              'None yet. Create one, or copy a built-in prompt below.',
            )}
          </div>
        ) : (
          <div className="ui-group">
            {sortedCustom.map((tpl, idx) => (
              <div key={tpl.id} className="group ui-row !gap-1 !py-0">
                <button
                  type="button"
                  onClick={() => onEditPrompt({ ...tpl })}
                  className="flex-1 min-w-0 flex items-center gap-2.5 py-[9px] text-left cursor-pointer rounded-[8px]"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium leading-[1.45]">{tpl.name}</span>
                    {(tpl.description || tpl.slashCommand) && (
                      <span className="ui-sub block truncate">
                        {[tpl.slashCommand && `/${tpl.slashCommand}`, tpl.description]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    )}
                  </span>
                </button>
                {sortedCustom.length > 1 && (
                  <span className="hidden group-hover:flex group-focus-within:flex shrink-0">
                    <button
                      type="button"
                      onClick={() => handleMoveCustomPrompt(tpl.id, -1)}
                      disabled={idx === 0}
                      title={t('上移', 'Move up')}
                      aria-label={t('上移', 'Move up')}
                      className="ui-ib ui-ib-sm"
                    >
                      <ArrowUp strokeWidth={1.6} className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleMoveCustomPrompt(tpl.id, 1)}
                      disabled={idx === sortedCustom.length - 1}
                      title={t('下移', 'Move down')}
                      aria-label={t('下移', 'Move down')}
                      className="ui-ib ui-ib-sm"
                    >
                      <ArrowDown strokeWidth={1.6} className="w-4 h-4" />
                    </button>
                  </span>
                )}
                {settings.defaultSummaryPromptId === tpl.id && defaultMark}
                {tpl.pinned && (
                  <Pin
                    strokeWidth={1.6}
                    className="w-4 h-4 shrink-0 ml-1"
                    style={{ color: 'var(--text-muted)' }}
                    aria-label={t('已置顶', 'Pinned')}
                  />
                )}
                <ChevronRight
                  strokeWidth={1.6}
                  className="w-4 h-4 shrink-0 ml-1.5"
                  style={{ color: 'var(--text-muted)' }}
                />
              </div>
            ))}
          </div>
        )}
      </section>

      <section>
        <div className="ui-cap">{t('内置', 'Built-in')}</div>
        <div className="ui-group">
          {BUILTIN_PROMPTS.map((tpl) => {
            const isDefault = settings.defaultSummaryPromptId === tpl.id;
            const display = localizePromptDisplay(tpl, locale);
            const expanded = openBuiltinId === tpl.id;
            return (
              <div key={tpl.id}>
                <button
                  type="button"
                  aria-expanded={expanded}
                  onClick={() => setOpenBuiltinId(expanded ? null : tpl.id)}
                  className="ui-row w-full text-left cursor-pointer"
                >
                  <RowText title={display.name} />
                  {isDefault && defaultMark}
                  <ChevronRight
                    strokeWidth={1.6}
                    className={`w-4 h-4 shrink-0 transition-transform duration-150 ${
                      expanded ? 'rotate-90' : ''
                    }`}
                    style={{ color: 'var(--text-muted)' }}
                  />
                </button>
                {expanded && (
                  <div className="pb-3.5">
                    <p className="ui-sub">
                      {tpl.slashCommand && `/${tpl.slashCommand} · `}
                      {display.description}
                    </p>
                    <div className="mt-2.5 flex flex-wrap gap-2">
                      {!isDefault && (
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateSettings({ ...settings, defaultSummaryPromptId: tpl.id })
                          }
                          className="ui-btn ui-btn-sm fm-pressable"
                        >
                          {t('设为默认', 'Make default')}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => cloneBuiltinPrompt(tpl)}
                        className="ui-btn ui-btn-sm fm-pressable"
                      >
                        {t('复制一份来改', 'Copy and edit')}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      <section>
        <div className="ui-cap">{t('全局', 'Global')}</div>
        <div className="ui-group">
          <div>
            <DisclosureRow
              title="System Prompt"
              description={t('对所有总结与追问生效', 'Applies to every summary and question')}
              open={showSystemEditor}
              onToggle={() => setShowSystemEditor((v) => !v)}
            />
            {showSystemEditor && (
              <div className="pb-3.5">
                <textarea
                  rows={8}
                  aria-label="System Prompt"
                  value={settings.globalSystemPrompt}
                  onChange={(e) =>
                    onUpdateSettings({ ...settings, globalSystemPrompt: e.target.value })
                  }
                  className="ui-input !text-[13px]"
                />
                <button
                  type="button"
                  disabled={settings.globalSystemPrompt === DEFAULT_GLOBAL_SYSTEM_PROMPT}
                  onClick={() => {
                    onUpdateSettings({
                      ...settings,
                      globalSystemPrompt: DEFAULT_GLOBAL_SYSTEM_PROMPT,
                    });
                    onNotify('info', t('已恢复默认 System Prompt', 'System Prompt reset'));
                  }}
                  className="ui-btn ui-btn-sm fm-pressable mt-2.5"
                >
                  {t('恢复默认', 'Reset')}
                </button>
              </div>
            )}
          </div>
        </div>
      </section>

      <div className="flex gap-2.5">
        <input
          ref={importInputRef}
          type="file"
          accept="application/json"
          className="hidden"
          onChange={handleImportPrompts}
        />
        <button
          type="button"
          onClick={() => importInputRef.current?.click()}
          className="ui-btn fm-pressable flex-1"
        >
          {t('导入', 'Import')}
        </button>
        <button
          type="button"
          onClick={handleExportPrompts}
          disabled={settings.customPrompts.length === 0}
          className="ui-btn fm-pressable flex-1"
        >
          {t('导出', 'Export')}
        </button>
      </div>
    </>
  );
}
