import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, m } from 'motion/react';
import { ChevronsRight, Settings2 } from 'lucide-react';
import type { AppSettings, DisplayMode, PromptTemplate } from '../types';
import { useI18n } from '../lib/i18n';
import { getAllPrompts } from '../lib/prompts';
import {
  BACKDROP_VARIANTS,
  DRAWER_VARIANTS,
  EASE_FUNCTIONAL,
  OVERLAY_VARIANTS,
} from '../lib/motion';
import { ProvidersTab } from './settings/ProvidersTab';
import { PromptsTab } from './settings/PromptsTab';
import { FeaturesTab } from './settings/FeaturesTab';
import { GeneralTab } from './settings/GeneralTab';
import { PromptEditorLayer } from './settings/PromptEditorLayer';
import { confirmDiscardProfileDraft, type NotifyFn } from './settings/shared';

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
  const providerDirtyRef = useRef(false);

  const handleProviderDirtyChange = useCallback((dirty: boolean) => {
    providerDirtyRef.current = dirty;
  }, []);

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
    setEditingPrompt(null);
    providerDirtyRef.current = false;
  }, [open, initialTab]);

  const confirmDiscardProviderDraft = useCallback(() => {
    if (!providerDirtyRef.current) return true;
    return confirmDiscardProfileDraft(isZh);
  }, [isZh]);

  const handleSwitchTab = (nextTab: SettingsTab) => {
    if (nextTab === tab) return;
    if (tab === 'providers' && !confirmDiscardProviderDraft()) return;
    setTab(nextTab);
  };

  const handleRequestClose = useCallback(() => {
    if (editingPrompt) {
      setEditingPrompt(null);
      return;
    }
    if (!confirmDiscardProviderDraft()) return;
    onClose();
  }, [confirmDiscardProviderDraft, editingPrompt, onClose]);

  // Handle Escape key cleanly inside SettingsDrawer (nested editor first, then close drawer)
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      handleRequestClose();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, handleRequestClose]);

  const allPrompts = getAllPrompts(settings.customPrompts);
  const hasNestedLayer = Boolean(editingPrompt);

  const handleSavePrompt = (saved: PromptTemplate) => {
    const exists = settings.customPrompts.some((p) => p.id === saved.id);
    const customPrompts = exists
      ? settings.customPrompts.map((p) => (p.id === saved.id ? saved : p))
      : [...settings.customPrompts, saved];
    onUpdateSettings({ ...settings, customPrompts });
    setEditingPrompt(null);
    onNotify('success', t('自定义提示词已保存', 'Custom prompt saved'), saved.name);
  };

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
            {/* Base Layer */}
            <m.div
              animate={{
                scale: hasNestedLayer ? 0.97 : 1,
                opacity: hasNestedLayer ? 0.55 : 1,
              }}
              transition={{ duration: 0.2, ease: EASE_FUNCTIONAL }}
              className="flex flex-col h-full min-h-0 origin-left"
            >
              {/* Header */}
              <div
                className="shrink-0 flex items-center justify-between px-3.5 py-2.5 border-b"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <div className="flex items-center gap-2">
                  <Settings2
                    strokeWidth={1.85}
                    className="w-[18px] h-[18px]"
                    style={{ color: 'var(--text-primary)' }}
                  />
                  <span className="text-[13.5px] font-semibold">{t('设置', 'Settings')}</span>
                </div>
                <button
                  type="button"
                  onClick={handleRequestClose}
                  className="fm-pressable inline-flex items-center gap-1 px-2 h-7 rounded-[7px] text-[12px] font-medium hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
                  style={{ color: 'var(--text-secondary)' }}
                  title={t('收起设置并返回对话', 'Collapse settings & return to chat')}
                  aria-label={t('收起设置', 'Collapse settings')}
                >
                  <span>{t('收起', 'Collapse')}</span>
                  <ChevronsRight strokeWidth={1.85} className="w-4 h-4" />
                </button>
              </div>

              {/* Segmented Tabs */}
              <div
                className="shrink-0 px-3 pt-2.5 pb-2 border-b"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <div
                  className="grid grid-cols-4 p-0.5 rounded-[9px]"
                  style={{ backgroundColor: 'var(--bg-subtle)' }}
                >
                  {(
                    [
                      { id: 'providers', label: t('模型', 'Models') },
                      { id: 'prompts', label: t('提示词', 'Prompts') },
                      { id: 'general', label: t('通用', 'General') },
                      { id: 'features', label: t('功能', 'Features') },
                    ] as const
                  ).map((item) => {
                    const active = tab === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleSwitchTab(item.id)}
                        className="relative py-1 rounded-[7px] text-[12px] font-medium cursor-pointer transition-colors"
                        style={{
                          color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                        }}
                      >
                        {active && (
                          <span
                            className="absolute inset-0 rounded-[7px] shadow-xs border transition-opacity"
                            style={{
                              backgroundColor: 'var(--bg-surface)',
                              borderColor: 'var(--border-subtle)',
                            }}
                          />
                        )}
                        <span className="relative z-10">{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Tab Content */}
              {tab === 'providers' ? (
                <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                  <ProvidersTab
                    open={open}
                    settings={settings}
                    onUpdateSettings={onUpdateSettings}
                    onNotify={onNotify}
                    onDirtyChange={handleProviderDirtyChange}
                  />
                </div>
              ) : (
                <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3">
                  {tab === 'prompts' && (
                    <PromptsTab
                      settings={settings}
                      onUpdateSettings={onUpdateSettings}
                      onEditPrompt={setEditingPrompt}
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
              )}
            </m.div>

            {/* Nested Layer: Custom Prompt Editor */}
            <AnimatePresence>
              {editingPrompt && (
                <PromptEditorLayer
                  editingPrompt={editingPrompt}
                  allPrompts={allPrompts}
                  onChange={setEditingPrompt}
                  onSave={handleSavePrompt}
                  onCancel={() => setEditingPrompt(null)}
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
