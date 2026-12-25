import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, m } from 'motion/react';
import type { AppSettings, DisplayMode, PromptTemplate } from '../types';
import { useI18n } from '../lib/i18n';
import { BUILTIN_PROMPTS } from '../lib/defaults';
import { getAllPrompts } from '../lib/prompts';
import {
  BACKDROP_VARIANTS,
  DRAWER_VARIANTS,
  EASE_FUNCTIONAL,
  OVERLAY_VARIANTS,
} from '../lib/motion';
import { LayerHeader } from './LayerHeader';
import { ProvidersTab } from './settings/ProvidersTab';
import { PromptsTab } from './settings/PromptsTab';
import { FeaturesTab } from './settings/FeaturesTab';
import { GeneralTab } from './settings/GeneralTab';
import { PromptEditorLayer } from './settings/PromptEditorLayer';
import { confirmDiscardPromptDraft, type NotifyFn } from './settings/shared';

export type SettingsTab = 'providers' | 'prompts' | 'features' | 'general';

interface SettingsDrawerProps {
  open: boolean;
  settings: AppSettings;
  initialTab?: SettingsTab;
  onClose: () => void;
  onUpdateSettings: (next: AppSettings) => void;
  onChangeDisplayMode: (mode: DisplayMode) => void;
  onNotify: NotifyFn;
}

export function SettingsDrawer({
  open,
  settings,
  initialTab = 'providers',
  onClose,
  onUpdateSettings,
  onChangeDisplayMode,
  onNotify,
}: SettingsDrawerProps) {
  const { isZh, t } = useI18n();
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [editingPrompt, setEditingPrompt] = useState<PromptTemplate | null>(null);
  // The prompt as it was when its editor opened
  const originalPromptRef = useRef<PromptTemplate | null>(null);
  const openPromptEditor = useCallback((prompt: PromptTemplate) => {
    originalPromptRef.current = prompt;
    setEditingPrompt(prompt);
  }, []);
  // Set while a model profile is being edited: goes back to the model list
  const closeProfileEditorRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
    setEditingPrompt(null);
  }, [open, initialTab]);

  const handleRequestClose = useCallback(() => {
    if (editingPrompt) {
      const original = originalPromptRef.current;
      const isDirty =
        !original ||
        (['name', 'description', 'slashCommand', 'content', 'overrideSystem', 'pinned'] as const).some(
          (key) => (editingPrompt[key] || '') !== (original[key] || ''),
        );
      if (isDirty && !confirmDiscardPromptDraft(isZh)) return;
      setEditingPrompt(null);
    } else if (closeProfileEditorRef.current) {
      closeProfileEditorRef.current();
    } else {
      onClose();
    }
  }, [editingPrompt, isZh, onClose]);

  // Handle Escape key cleanly inside SettingsDrawer (nested editor first, then close drawer)
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.isComposing) return;
      e.preventDefault();
      e.stopPropagation();
      handleRequestClose();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, handleRequestClose]);

  const allPrompts = getAllPrompts(settings.customPrompts);
  const hasNestedLayer = Boolean(editingPrompt);

  const handleSavePrompt = (saved: PromptTemplate, makeDefault: boolean) => {
    const exists = settings.customPrompts.some((p) => p.id === saved.id);
    const customPrompts = exists
      ? settings.customPrompts.map((p) => (p.id === saved.id ? saved : p))
      : [...settings.customPrompts, saved];
    const wasDefault = settings.defaultSummaryPromptId === saved.id;
    onUpdateSettings({
      ...settings,
      customPrompts,
      defaultSummaryPromptId: makeDefault
        ? saved.id
        : wasDefault
          ? BUILTIN_PROMPTS[0].id
          : settings.defaultSummaryPromptId,
    });
    setEditingPrompt(null);
    onNotify('success', t('提示词已保存', 'Prompt saved'), saved.name);
  };

  const handleDeletePrompt = (id: string) => {
    onUpdateSettings({
      ...settings,
      customPrompts: settings.customPrompts
        .filter((p) => p.id !== id)
        .map((p, idx) => ({ ...p, order: idx })),
      defaultSummaryPromptId:
        settings.defaultSummaryPromptId === id
          ? BUILTIN_PROMPTS[0].id
          : settings.defaultSummaryPromptId,
    });
    setEditingPrompt(null);
    onNotify('info', t('提示词已删除', 'Prompt deleted'));
  };

  const tabs: ReadonlyArray<{ id: SettingsTab; label: string }> = [
    { id: 'providers', label: t('模型', 'Models') },
    { id: 'prompts', label: t('提示词', 'Prompts') },
    { id: 'features', label: t('功能', 'Features') },
    { id: 'general', label: t('通用', 'General') },
  ];

  return (
    <AnimatePresence>
      {open && (
        <m.div
          key="settings-overlay"
          variants={OVERLAY_VARIANTS}
          initial="initial"
          animate="animate"
          exit="exit"
          className="fixed inset-0 z-40 flex justify-end overflow-hidden"
        >
          <m.div
            variants={BACKDROP_VARIANTS}
            onClick={handleRequestClose}
            className="absolute inset-0"
            style={{
              backgroundColor: 'var(--backdrop-scrim)',
              willChange: 'opacity',
            }}
          />
          <m.div
            role="dialog"
            aria-modal="true"
            aria-label={t('设置', 'Settings')}
            variants={DRAWER_VARIANTS}
            className="relative w-full max-w-[460px] h-full flex flex-col overflow-hidden"
            style={{
              backgroundColor: 'var(--bg-canvas)',
              boxShadow: 'var(--shadow-drawer)',
              willChange: 'transform',
              contain: 'layout paint',
            }}
          >
            <m.div
              animate={{
                scale: hasNestedLayer ? 0.97 : 1,
                opacity: hasNestedLayer ? 0.55 : 1,
              }}
              transition={{ duration: 0.2, ease: EASE_FUNCTIONAL }}
              className="relative flex flex-col h-full min-h-0 origin-left"
            >
              <LayerHeader title={t('设置', 'Settings')} onBack={handleRequestClose} />

              <div
                role="tablist"
                className="ui-bar shrink-0 flex gap-6 px-5 border-b overflow-x-auto no-scrollbar"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                {tabs.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={tab === item.id}
                    onClick={() => setTab(item.id)}
                    className="ui-tab focus-visible:!outline-offset-[-2px]"
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              <div
                key={tab}
                role="tabpanel"
                className="flex-1 min-h-0 overflow-y-auto px-5 pt-4 pb-6 space-y-5"
              >
                {tab === 'providers' && (
                  <ProvidersTab
                    open={open}
                    settings={settings}
                    onUpdateSettings={onUpdateSettings}
                    onNotify={onNotify}
                    closeEditorRef={closeProfileEditorRef}
                  />
                )}
                {tab === 'prompts' && (
                  <PromptsTab
                    settings={settings}
                    onUpdateSettings={onUpdateSettings}
                    onEditPrompt={openPromptEditor}
                    onNotify={onNotify}
                  />
                )}
                {tab === 'features' && (
                  <FeaturesTab
                    settings={settings}
                    onUpdateSettings={onUpdateSettings}
                    onNotify={onNotify}
                  />
                )}
                {tab === 'general' && (
                  <GeneralTab
                    open={open}
                    settings={settings}
                    onUpdateSettings={onUpdateSettings}
                    onChangeDisplayMode={onChangeDisplayMode}
                    onNotify={onNotify}
                  />
                )}
              </div>
            </m.div>

            <AnimatePresence>
              {editingPrompt && (
                <PromptEditorLayer
                  key={editingPrompt.id}
                  editingPrompt={editingPrompt}
                  allPrompts={allPrompts}
                  isSaved={settings.customPrompts.some((p) => p.id === editingPrompt.id)}
                  isDefault={settings.defaultSummaryPromptId === editingPrompt.id}
                  onChange={setEditingPrompt}
                  onSave={handleSavePrompt}
                  onDelete={handleDeletePrompt}
                  onCancel={handleRequestClose}
                  onNotify={onNotify}
                />
              )}
            </AnimatePresence>
          </m.div>
        </m.div>
      )}
    </AnimatePresence>
  );
}
