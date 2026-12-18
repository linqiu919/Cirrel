import React, { useEffect, useState } from 'react';
import {
  AppWindow,
  ExternalLink,
  Globe,
  Keyboard,
  Languages,
  Monitor,
  Moon,
  Palette,
  PanelRight,
  Sun,
} from 'lucide-react';
import type { AppSettings, DisplayMode } from '../../types';
import {
  DISPLAY_MODE_OPTIONS,
  FONT_SIZE_OPTIONS,
  LANGUAGE_OPTIONS,
  THEME_MODE_OPTIONS,
  UI_LANGUAGE_OPTIONS,
} from '../../lib/defaults';
import { clearAllSessions } from '../../lib/storage';
import { getBrowserLanguageBadge, useI18n } from '../../lib/i18n';
import {
  detectPlatformOS,
  getDefaultShortcuts,
  loadResolvedShortcuts,
  type ResolvedShortcuts,
} from '../../lib/shortcuts';
import { Segmented, SettingsGroup } from './primitives';
import { type NotifyFn } from './shared';

interface GeneralTabProps {
  open: boolean;
  settings: AppSettings;
  onUpdateSettings: (next: AppSettings) => void;
  onChangeDisplayMode: (mode: DisplayMode) => void;
  onNotify: NotifyFn;
}

export function GeneralTab({
  open,
  settings,
  onUpdateSettings,
  onChangeDisplayMode,
  onNotify,
}: GeneralTabProps) {
  const { isZh, t } = useI18n();
  const [shortcuts, setShortcuts] = useState<ResolvedShortcuts>(() =>
    getDefaultShortcuts(detectPlatformOS()),
  );

  useEffect(() => {
    if (!open) return;
    let active = true;
    const syncShortcuts = () => {
      loadResolvedShortcuts().then((res) => {
        if (active) setShortcuts(res);
      });
    };
    syncShortcuts();
    window.addEventListener('focus', syncShortcuts);
    return () => {
      active = false;
      window.removeEventListener('focus', syncShortcuts);
    };
  }, [open]);

  const openChromeShortcuts = () => {
    chrome.tabs.create({ url: 'chrome://extensions/shortcuts' }).catch(() => {
      onNotify(
        'info',
        t(
          '请在地址栏访问 chrome://extensions/shortcuts 自定义快捷键',
          'Open chrome://extensions/shortcuts in your address bar to customize shortcuts',
        ),
      );
    });
  };

  return (
    <div className="space-y-4">
      {/* Group 1: Appearance & Window */}
      <SettingsGroup
        title={t('外观与窗口', 'Appearance & Window')}
        icon={<Palette strokeWidth={1.85} className="w-3.5 h-3.5" />}
      >
        {/* Display Mode */}
        <div className="px-3 py-2.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12.5px] font-medium" style={{ color: 'var(--text-primary)' }}>
              {t('显示方式', 'Display Mode')}
            </span>
            <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              {t('切换后立即生效', 'Switches immediately')}
            </span>
          </div>
          <Segmented
            className="grid grid-cols-2 gap-1.5"
            buttonClassName="fm-pressable inline-flex items-center justify-center gap-1.5 py-1.5 rounded-[7px] text-[12px] border cursor-pointer"
            value={settings.displayMode || 'sidepanel'}
            onChange={onChangeDisplayMode}
            options={DISPLAY_MODE_OPTIONS.map((opt) => ({
              value: opt.id,
              label: (
                <>
                  {opt.id === 'sidepanel' ? (
                    <PanelRight strokeWidth={1.85} className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <AppWindow strokeWidth={1.85} className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>{isZh ? opt.label : opt.labelEn}</span>
                </>
              ),
            }))}
          />
          <div className="text-[11px] leading-snug" style={{ color: 'var(--text-muted)' }}>
            {t(
              '「居中悬浮」在网页中央弹出浮层（Esc 或点空白处关闭，受限页面自动回退侧边栏）。',
              'Centered modal floats over pages (Esc or click backdrop to close; falls back on restricted pages).',
            )}
          </div>
        </div>

        {/* Theme Mode */}
        <div className="px-3 py-2.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12.5px] font-medium" style={{ color: 'var(--text-primary)' }}>
              {t('外观主题', 'Theme')}
            </span>
            <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              {t('默认跟随浏览器', 'Follows browser')}
            </span>
          </div>
          <Segmented
            className="grid grid-cols-3 gap-1.5"
            buttonClassName="fm-pressable inline-flex items-center justify-center gap-1.5 py-1.5 rounded-[7px] text-[12px] border cursor-pointer"
            value={settings.themeMode || 'system'}
            onChange={(themeMode) => onUpdateSettings({ ...settings, themeMode })}
            options={THEME_MODE_OPTIONS.map((opt) => ({
              value: opt.id,
              label: (
                <>
                  {opt.id === 'system' ? (
                    <Monitor strokeWidth={1.85} className="w-3.5 h-3.5" />
                  ) : opt.id === 'light' ? (
                    <Sun strokeWidth={1.85} className="w-3.5 h-3.5" />
                  ) : (
                    <Moon strokeWidth={1.85} className="w-3.5 h-3.5" />
                  )}
                  <span>{isZh ? opt.label : opt.labelEn}</span>
                </>
              ),
            }))}
          />
        </div>

        {/* Reading Font Size */}
        <div className="px-3 py-2.5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[12.5px] font-medium" style={{ color: 'var(--text-primary)' }}>
              {t('阅读字体大小', 'Reading Font Size')}
            </span>
            <span
              className="font-mono-tabular text-[11.5px]"
              style={{ color: 'var(--text-muted)' }}
            >
              {(
                FONT_SIZE_OPTIONS.find((o) => o.id === settings.fontSize) ||
                FONT_SIZE_OPTIONS[1]
              ).px}
              px
            </span>
          </div>
          <Segmented
            className="grid grid-cols-4 gap-1.5"
            buttonClassName="fm-pressable py-1.5 rounded-[7px] text-[12px] border cursor-pointer"
            value={settings.fontSize}
            onChange={(fontSize) => onUpdateSettings({ ...settings, fontSize })}
            options={FONT_SIZE_OPTIONS.map((opt) => ({
              value: opt.id,
              label: isZh ? opt.label : opt.labelEn,
            }))}
          />
          <div
            className="rounded-[7px] px-2.5 py-1.5 border leading-relaxed truncate"
            style={{
              fontSize: 'var(--zephyr-content-font-size, 13.5px)',
              backgroundColor: 'var(--bg-canvas)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-secondary)',
            }}
          >
            {t(
              '预览：这是一段网页总结正文效果，选择档位实时调整字号。',
              'Preview: Sample summary body text resized live.',
            )}
          </div>
        </div>
      </SettingsGroup>

      {/* Group 2: Languages */}
      <SettingsGroup
        title={t('语言', 'Languages')}
        icon={<Languages strokeWidth={1.85} className="w-3.5 h-3.5" />}
      >
        {/* Interface Language */}
        <div className="px-3 py-2.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12.5px] font-medium" style={{ color: 'var(--text-primary)' }}>
              {t('界面语言', 'Interface Language')}
            </span>
            <span className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
              {isZh
                ? `浏览器：${getBrowserLanguageBadge()}`
                : `Browser: ${getBrowserLanguageBadge()}`}
            </span>
          </div>
          <Segmented
            className="grid grid-cols-3 gap-1.5"
            buttonClassName="fm-pressable inline-flex items-center justify-center gap-1.5 py-1.5 rounded-[7px] text-[12px] border cursor-pointer"
            value={settings.uiLanguage || 'system'}
            onChange={(uiLanguage) => onUpdateSettings({ ...settings, uiLanguage })}
            options={UI_LANGUAGE_OPTIONS.map((opt) => ({
              value: opt.id,
              label: (
                <>
                  {opt.id === 'system' && (
                    <Globe strokeWidth={1.85} className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span className="truncate">{isZh ? opt.label : opt.labelEn}</span>
                </>
              ),
            }))}
          />
        </div>

        {/* Summary Output Language */}
        <div className="px-3 py-2.5 space-y-2">
          <div className="text-[12.5px] font-medium" style={{ color: 'var(--text-primary)' }}>
            {t('默认总结输出语言', 'Default Summary Language')}
          </div>
          <Segmented
            className="flex flex-wrap gap-1.5"
            buttonClassName="fm-pressable px-2.5 py-1 rounded-[7px] text-[12px] border cursor-pointer"
            inactiveWeight={400}
            value={settings.summaryLanguage}
            onChange={(summaryLanguage) =>
              onUpdateSettings({ ...settings, summaryLanguage })
            }
            options={LANGUAGE_OPTIONS.map((lang) => ({ value: lang, label: lang }))}
          />
        </div>
      </SettingsGroup>

      {/* Group 3: Shortcuts & Local Data */}
      <SettingsGroup
        title={t('快捷键与数据', 'Shortcuts & Data')}
        icon={<Keyboard strokeWidth={1.85} className="w-3.5 h-3.5" />}
      >
        {/* Keyboard Shortcuts */}
        <div className="px-3 py-2.5 space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <span className="text-[12.5px] font-medium" style={{ color: 'var(--text-primary)' }}>
                {t('快捷键唤起', 'Keyboard Shortcuts')}
              </span>
              <span
                className="text-[10.5px] font-mono-tabular px-1.5 py-[1px] rounded"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  color: 'var(--text-muted)',
                }}
              >
                {shortcuts.osLabel}
              </span>
            </div>
            <button
              type="button"
              onClick={openChromeShortcuts}
              className="fm-pressable inline-flex items-center gap-1 text-[11.5px] font-medium cursor-pointer hover:underline"
              style={{ color: 'var(--text-primary)' }}
            >
              {t('自定义', 'Customize')}
              <ExternalLink strokeWidth={1.85} className="w-3 h-3" />
            </button>
          </div>
          <div className="space-y-2 text-[12px]" style={{ color: 'var(--text-secondary)' }}>
            {(
              [
                {
                  label: t('打开 / 关闭面板', 'Toggle panel'),
                  keys: shortcuts.togglePanel,
                },
                {
                  label: t('唤起并立即总结当前页', 'Open & summarize page'),
                  keys: shortcuts.summarizePage,
                },
              ] as const
            ).map((row) => (
              <div key={row.label} className="flex items-center justify-between gap-2">
                <span>{row.label}</span>
                {row.keys && row.keys.length > 0 ? (
                  <span className="inline-flex items-center gap-1">
                    {row.keys.map((key, kIdx) => (
                      <React.Fragment key={`${key}-${kIdx}`}>
                        {shortcuts.os !== 'mac' && kIdx > 0 && (
                          <span className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                            +
                          </span>
                        )}
                        <kbd
                          className="font-mono-tabular text-[11.5px] min-w-[22px] text-center px-1.5 py-0.5 rounded-[6px] border"
                          style={{
                            backgroundColor: 'var(--bg-subtle)',
                            borderColor: 'var(--border-strong)',
                            color: 'var(--text-primary)',
                          }}
                        >
                          {key}
                        </kbd>
                      </React.Fragment>
                    ))}
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={openChromeShortcuts}
                    title={t(
                      '默认快捷键可能与其他扩展冲突，点击前往 Chrome 快捷方式设置',
                      'Default shortcut may conflict with another extension; click to assign in Chrome',
                    )}
                    className="fm-pressable inline-flex items-center gap-1 px-2 py-0.5 rounded-[6px] border text-[11px] hover:bg-[var(--bg-subtle)] cursor-pointer"
                    style={{
                      borderColor: 'var(--border-strong)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    <span>{t('未绑定 · 去设置', 'Unbound · Set')}</span>
                  </button>
                )}
              </div>
            ))}
            {(!shortcuts.togglePanel || !shortcuts.summarizePage) && (
              <div className="text-[11px] pt-0.5" style={{ color: 'var(--text-muted)' }}>
                {t(
                  '若默认快捷键被其他扩展占用，Chrome 会自动跳过绑定，点击右侧即可手动指定。',
                  'Chrome skips default shortcuts if already taken. Click Customize to assign manually.',
                )}
              </div>
            )}
          </div>
        </div>

        {/* Clear cached sessions & history */}
        <div className="px-3 py-2.5 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[12.5px] font-medium" style={{ color: 'var(--text-primary)' }}>
              {t('历史记录与对话缓存', 'History & Session Cache')}
            </div>
            <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
              {t(
                '清除全部历史总结与本地对话记录（保留模型配置与密钥）',
                'Clear all saved summaries and chat history (keeps profiles & keys)',
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={async () => {
              if (
                !window.confirm(
                  isZh
                    ? '确定清除全部历史总结与对话记录吗？此操作无法撤销。'
                    : 'Clear all saved summaries and chat history? This cannot be undone.',
                )
              ) {
                return;
              }
              await clearAllSessions();
              onNotify('success', t('已清除全部历史记录', 'All saved history cleared'));
            }}
            className="fm-pressable px-2.5 py-1.5 rounded-[8px] border text-[12px] font-medium shrink-0 hover:bg-[var(--danger-soft)] hover:text-[var(--danger)] cursor-pointer"
            style={{
              borderColor: 'var(--border-strong)',
              color: 'var(--text-secondary)',
            }}
          >
            {t('清除全部', 'Clear all')}
          </button>
        </div>
      </SettingsGroup>
    </div>
  );
}
