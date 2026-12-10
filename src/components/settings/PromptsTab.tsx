import React, { useRef, useState } from 'react';
import { AnimatePresence, m } from 'motion/react';
import {
  ArrowDown,
  ArrowUp,
  Copy,
  Download,
  Pin,
  Plus,
  RotateCcw,
  Star,
  Trash2,
  Upload,
} from 'lucide-react';
import type { AppSettings, PromptTemplate } from '../../types';
import { BUILTIN_PROMPTS, DEFAULT_GLOBAL_SYSTEM_PROMPT } from '../../lib/defaults';
import { localizePromptDisplay, useI18n } from '../../lib/i18n';
import { EASE_FUNCTIONAL, LIST_ITEM_VARIANTS } from '../../lib/motion';
import { exportCustomPromptsJson, parseImportedPromptsJson } from '../../lib/prompts';
import { PromptIcon } from '../PromptIcon';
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

  const handleDeletePrompt = (id: string) => {
    const customPrompts = settings.customPrompts
      .filter((p) => p.id !== id)
      .map((p, idx) => ({ ...p, order: idx }));
    const defaultSummaryPromptId =
      settings.defaultSummaryPromptId === id
        ? BUILTIN_PROMPTS[0].id
        : settings.defaultSummaryPromptId;
    onUpdateSettings({ ...settings, customPrompts, defaultSummaryPromptId });
    onNotify('info', t('已删除自定义提示词', 'Custom prompt deleted'));
  };

  const handleTogglePin = (id: string) => {
    const customPrompts = settings.customPrompts.map((p) =>
      p.id === id ? { ...p, pinned: !p.pinned } : p,
    );
    onUpdateSettings({ ...settings, customPrompts });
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
    onNotify('success', t('已导出自定义提示词 JSON', 'Exported custom prompts JSON'));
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
          isZh
            ? `已导入 ${imported.length} 条自定义提示词`
            : `Imported ${imported.length} custom prompts`,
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

  return (
    <>
      {/* Global System Prompt */}
      <div
        className="rounded-[10px] border overflow-hidden"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <button
          type="button"
          onClick={() => setShowSystemEditor((v) => !v)}
          className="w-full flex items-center justify-between px-3 py-2 text-left cursor-pointer"
        >
          <div>
            <div className="text-[12.5px] font-semibold">
              {t('全局 System Prompt', 'Global System Prompt')}
            </div>
            <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              {t(
                '定义角色约束与引用角标规范，对所有总结与追问生效',
                'Defines persona and citation rules for all summaries and chats',
              )}
            </div>
          </div>
          <span
            className="text-[11.5px] font-medium"
            style={{ color: 'var(--text-primary)' }}
          >
            {showSystemEditor ? t('收起', 'Hide') : t('编辑', 'Edit')}
          </span>
        </button>

        <AnimatePresence initial={false}>
          {showSystemEditor && (
            <m.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.2, ease: EASE_FUNCTIONAL }}
              className="overflow-hidden border-t"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <div className="p-2.5 space-y-2">
                <textarea
                  rows={5}
                  value={settings.globalSystemPrompt}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      globalSystemPrompt: e.target.value,
                    })
                  }
                  className="w-full rounded-[8px] border p-2 text-[12px] leading-relaxed outline-none focus:border-[var(--accent)]"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                />
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      onUpdateSettings({
                        ...settings,
                        globalSystemPrompt: DEFAULT_GLOBAL_SYSTEM_PROMPT,
                      });
                      onNotify(
                        'info',
                        t(
                          '已恢复默认全局 System Prompt',
                          'Restored default global System Prompt',
                        ),
                      );
                    }}
                    className="fm-pressable inline-flex items-center gap-1 px-2 py-1 rounded-[6px] text-[11.5px] hover:bg-[var(--bg-subtle)] cursor-pointer"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    <RotateCcw strokeWidth={1.85} className="w-3.5 h-3.5" />
                    {t('恢复默认', 'Reset default')}
                  </button>
                </div>
              </div>
            </m.div>
          )}
        </AnimatePresence>
      </div>

      {/* Custom Prompts Section */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span
            className="text-[12px] font-medium"
            style={{ color: 'var(--text-secondary)' }}
          >
            {isZh
              ? `自定义提示词 (${settings.customPrompts.length})`
              : `Custom Prompts (${settings.customPrompts.length})`}
          </span>
          <div className="flex items-center gap-1">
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
              title={t('导入 JSON', 'Import JSON')}
              aria-label={t('导入 JSON', 'Import JSON')}
              className="fm-pressable inline-flex items-center justify-center w-8 h-8 rounded-[8px] border hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
              style={{
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)',
              }}
            >
              <Upload strokeWidth={1.85} className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleExportPrompts}
              disabled={settings.customPrompts.length === 0}
              title={t('导出 JSON', 'Export JSON')}
              aria-label={t('导出 JSON', 'Export JSON')}
              className="fm-pressable inline-flex items-center justify-center w-8 h-8 rounded-[8px] border hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer disabled:opacity-40"
              style={{
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)',
              }}
            >
              <Download strokeWidth={1.85} className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={openNewPrompt}
              className="fm-pressable inline-flex items-center gap-1.5 px-2.5 h-8 rounded-[8px] text-[12px] font-medium cursor-pointer hover:opacity-90"
              style={{
                backgroundColor: 'var(--btn-primary-bg)',
                color: 'var(--btn-primary-fg)',
              }}
            >
              <Plus strokeWidth={2} className="w-4 h-4" />
              {t('新建', 'New')}
            </button>
          </div>
        </div>

        {settings.customPrompts.length === 0 ? (
          <div
            className="rounded-[10px] border border-dashed p-4 text-center text-[12px]"
            style={{
              borderColor: 'var(--border-strong)',
              color: 'var(--text-muted)',
            }}
          >
            {isZh ? (
              <>
                暂无自定义提示词。点击右上角「新建」或克隆下方内置模板即可创建，支持通过{' '}
                <code className="font-mono-tabular">/指令</code> 随时触发或设为默认总结。
              </>
            ) : (
              <>
                No custom prompts yet. Click New or clone a built-in template below, then trigger anytime via{' '}
                <code className="font-mono-tabular">/command</code>.
              </>
            )}
          </div>
        ) : (
          <div className="space-y-2.5">
            <AnimatePresence initial={false}>
              {[...settings.customPrompts]
                .sort((a, b) => a.order - b.order)
                .map((tpl, idx, arr) => {
                  const isDefault = settings.defaultSummaryPromptId === tpl.id;
                  return (
                    <m.div
                      key={tpl.id}
                      variants={LIST_ITEM_VARIANTS}
                      initial="initial"
                      animate="animate"
                      exit="exit"
                      className="rounded-[10px] border p-2.5 transition-[border-color,box-shadow] duration-200"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: isDefault
                          ? 'var(--card-active-border)'
                          : 'var(--border-subtle)',
                        boxShadow: isDefault ? 'var(--card-active-shadow)' : 'none',
                      }}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <PromptIcon template={tpl} className="w-[17px] h-[17px] shrink-0" />
                            <span className="text-[12.5px] font-semibold truncate">
                              {tpl.name}
                            </span>
                            {tpl.slashCommand && (
                              <span
                                className="font-mono-tabular text-[10.5px] px-1.5 py-[1px] rounded"
                                style={{
                                  backgroundColor: 'var(--bg-subtle)',
                                  color: 'var(--text-secondary)',
                                }}
                              >
                                /{tpl.slashCommand}
                              </span>
                            )}
                            {isDefault && (
                              <span
                                className="text-[10px] px-1.5 py-[1.5px] rounded-full font-medium"
                                style={{
                                  backgroundColor: 'var(--btn-primary-bg)',
                                  color: 'var(--btn-primary-fg)',
                                }}
                              >
                                {t('默认总结', 'Default')}
                              </span>
                            )}
                          </div>
                          {tpl.description && (
                            <div
                              className="mt-0.5 text-[11.5px] truncate"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              {tpl.description}
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleMoveCustomPrompt(tpl.id, -1)}
                            disabled={idx === 0}
                            title={t('上移', 'Move up')}
                            aria-label={t('上移', 'Move up')}
                            className="p-1.5 rounded-[6px] hover:bg-[var(--bg-subtle)] disabled:opacity-30 cursor-pointer"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            <ArrowUp strokeWidth={1.85} className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleMoveCustomPrompt(tpl.id, 1)}
                            disabled={idx === arr.length - 1}
                            title={t('下移', 'Move down')}
                            aria-label={t('下移', 'Move down')}
                            className="p-1.5 rounded-[6px] hover:bg-[var(--bg-subtle)] disabled:opacity-30 cursor-pointer"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            <ArrowDown strokeWidth={1.85} className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleTogglePin(tpl.id)}
                            title={
                              tpl.pinned
                                ? t('取消快捷置顶', 'Unpin')
                                : t('置顶到快捷区', 'Pin to top')
                            }
                            aria-label={
                              tpl.pinned
                                ? t('取消快捷置顶', 'Unpin')
                                : t('置顶到快捷区', 'Pin to top')
                            }
                            className="p-1.5 rounded-[6px] hover:bg-[var(--bg-subtle)] cursor-pointer"
                            style={{
                              color: tpl.pinned
                                ? 'var(--text-primary)'
                                : 'var(--text-muted)',
                            }}
                          >
                            <Pin strokeWidth={1.85} className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateSettings({
                                ...settings,
                                defaultSummaryPromptId: tpl.id,
                              })
                            }
                            title={t('设为默认总结提示词', 'Set as default summary prompt')}
                            aria-label={t('设为默认总结提示词', 'Set as default summary prompt')}
                            className="p-1.5 rounded-[6px] hover:bg-[var(--bg-subtle)] cursor-pointer"
                            style={{
                              color: isDefault
                                ? 'var(--text-primary)'
                                : 'var(--text-muted)',
                            }}
                          >
                            <Star
                              strokeWidth={1.85}
                              className={`w-4 h-4 ${isDefault ? 'fill-current' : ''}`}
                            />
                          </button>
                          <button
                            type="button"
                            onClick={() => onEditPrompt({ ...tpl })}
                            className="fm-pressable px-2 py-1 ml-0.5 rounded-[6px] text-[11.5px] border hover:bg-[var(--bg-subtle)] cursor-pointer"
                            style={{
                              borderColor: 'var(--border-subtle)',
                              color: 'var(--text-primary)',
                            }}
                          >
                            {t('编辑', 'Edit')}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeletePrompt(tpl.id)}
                            title={t('删除', 'Delete')}
                            aria-label={t('删除', 'Delete')}
                            className="p-1.5 rounded-[6px] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)] cursor-pointer"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            <Trash2 strokeWidth={1.85} className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    </m.div>
                  );
                })}
            </AnimatePresence>
          </div>
        )}
      </div>

      {/* Built-in Prompts Section */}
      <div className="space-y-2 pt-1">
        <span
          className="text-[12px] font-medium block"
          style={{ color: 'var(--text-secondary)' }}
        >
          {t('内置提示词（只读，可克隆微调）', 'Built-in Prompts (read-only, clone to edit)')}
        </span>
        <div className="space-y-2.5">
          {BUILTIN_PROMPTS.map((tpl) => {
            const isDefault = settings.defaultSummaryPromptId === tpl.id;
            const display = localizePromptDisplay(tpl, locale);
            return (
              <div
                key={tpl.id}
                className="rounded-[10px] border p-2.5 flex items-start justify-between gap-2 transition-[border-color,box-shadow] duration-200"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: isDefault
                    ? 'var(--card-active-border)'
                    : 'var(--border-subtle)',
                  boxShadow: isDefault ? 'var(--card-active-shadow)' : 'none',
                }}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <PromptIcon template={tpl} className="w-[17px] h-[17px] shrink-0" />
                    <span className="text-[12.5px] font-semibold">{display.name}</span>
                    {tpl.slashCommand && (
                      <span
                        className="font-mono-tabular text-[10.5px] px-1.5 py-[1px] rounded"
                        style={{
                          backgroundColor: 'var(--bg-subtle)',
                          color: 'var(--text-muted)',
                        }}
                      >
                        /{tpl.slashCommand}
                      </span>
                    )}
                    {isDefault && (
                      <span
                        className="text-[10px] px-1.5 py-[1.5px] rounded-full font-medium"
                        style={{
                          backgroundColor: 'var(--btn-primary-bg)',
                          color: 'var(--btn-primary-fg)',
                        }}
                      >
                        {t('默认总结', 'Default')}
                      </span>
                    )}
                  </div>
                  <div
                    className="mt-0.5 text-[11.5px]"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {display.description}
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {!isDefault && (
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateSettings({
                          ...settings,
                          defaultSummaryPromptId: tpl.id,
                        })
                      }
                      title={t('设为默认总结', 'Set as default')}
                      aria-label={t('设为默认总结', 'Set as default')}
                      className="fm-pressable p-1.5 rounded-[7px] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <Star strokeWidth={1.85} className="w-4 h-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => cloneBuiltinPrompt(tpl)}
                    title={t('克隆为自定义提示词', 'Clone to custom prompt')}
                    className="fm-pressable inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[7px] text-[11.5px] border hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
                    style={{
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    <Copy strokeWidth={1.85} className="w-3.5 h-3.5" />
                    {t('克隆', 'Clone')}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
}
