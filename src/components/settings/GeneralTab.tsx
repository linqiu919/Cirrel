import React, { useEffect, useRef, useState } from 'react';
import {
  AppWindow,
  Check,
  ClipboardPaste,
  Copy,
  Download,
  ExternalLink,
  Globe,
  Keyboard,
  Languages,
  Monitor,
  Moon,
  Palette,
  PanelRight,
  ShieldAlert,
  Sun,
  Upload,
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
import {
  countSecretsInSettings,
  parseSettingsBackupJson,
  serializeSettingsBackup,
} from '../../lib/settingsTransfer';
import { getBrowserLanguageBadge, useI18n } from '../../lib/i18n';
import {
  getBrowserDisplayName,
  getShortcutsManageUrl,
} from '../../lib/browserEnv';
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
  const [includeSecrets, setIncludeSecrets] = useState(false);
  const [copiedConfig, setCopiedConfig] = useState(false);
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [pasteValue, setPasteValue] = useState('');
  const pasteAreaRef = useRef<HTMLTextAreaElement | null>(null);
  const importFileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) {
      setIncludeSecrets(false);
      setShowPasteBox(false);
      setPasteValue('');
      setCopiedConfig(false);
      return;
    }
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

  const copyTextWithFallback = async (text: string): Promise<boolean> => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // fall back to execCommand below
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', 'true');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  };

  const applyImportedConfig = (rawText: string): boolean => {
    const parsed = parseSettingsBackupJson(rawText, settings);
    if (!parsed.ok) {
      onNotify('error', t('导入配置失败', 'Import failed'), parsed.error);
      return false;
    }
    const { summary } = parsed;
    const confirmMsg = isZh
      ? `确认导入配置并覆盖当前设置？\n· 模型渠道：${summary.profileCount} 个${
          summary.includesSecrets
            ? `（含 ${summary.secretCount} 项 API 密钥/Token）`
            : '（不含密钥，保留本机已有密钥）'
        }\n· 自定义提示词：${summary.customPromptCount} 条\n· 通用偏好与功能开关将一并同步`
      : `Import this config and overwrite current settings?\n• Profiles: ${summary.profileCount}${
          summary.includesSecrets
            ? ` (includes ${summary.secretCount} API keys/tokens)`
            : ' (no keys; keeps local keys)'
        }\n• Custom prompts: ${summary.customPromptCount}\n• Preferences & feature settings will be synced`;
    if (!window.confirm(confirmMsg)) {
      return false;
    }
    onUpdateSettings(parsed.settings);
    if (parsed.settings.displayMode !== settings.displayMode) {
      chrome.runtime
        .sendMessage({ type: 'ZEPHYR_SET_DISPLAY_MODE', mode: parsed.settings.displayMode })
        .catch(() => {});
    }
    setShowPasteBox(false);
    setPasteValue('');
    onNotify(
      'success',
      t('已导入完整配置', 'Configuration imported'),
      isZh
        ? `${summary.profileCount} 个渠道 · ${summary.customPromptCount} 条自定义提示词`
        : `${summary.profileCount} profiles · ${summary.customPromptCount} custom prompts`,
    );
    return true;
  };

  const handleCopyConfig = async () => {
    const json = serializeSettingsBackup(settings, includeSecrets);
    const ok = await copyTextWithFallback(json);
    if (!ok) {
      onNotify('error', t('复制失败，请改用导出 JSON 文件', 'Copy failed; try exporting as a JSON file'));
      return;
    }
    setCopiedConfig(true);
    window.setTimeout(() => setCopiedConfig(false), 2000);
    const secretTotal = includeSecrets ? countSecretsInSettings(settings) : 0;
    onNotify(
      'success',
      includeSecrets
        ? t('已复制完整配置（含 API 密钥）', 'Copied full config (with API keys)')
        : t('已复制配置（不含 API 密钥）', 'Copied config (without API keys)'),
      includeSecrets
        ? isZh
          ? `含 ${secretTotal} 项密钥，切到另一浏览器点「粘贴导入」即可（用完建议清空剪贴板）`
          : `Includes ${secretTotal} secrets — paste in another browser (clear clipboard afterwards)`
        : t(
            '切到另一浏览器点「粘贴导入」即可同步渠道结构、提示词与偏好',
            'Click "Paste Import" in another browser to sync profiles, prompts & preferences',
          ),
    );
  };

  const handlePasteImportClick = async () => {
    // Try direct clipboard read first (works smoothly in Chrome / Edge);
    // fall back to inline paste box when blocked (e.g. Firefox sidebar/iframe without clipboardRead).
    try {
      if (navigator.clipboard?.readText) {
        const clip = (await navigator.clipboard.readText()).trim();
        if (clip) {
          const probe = parseSettingsBackupJson(clip, settings);
          if (probe.ok) {
            applyImportedConfig(clip);
            return;
          }
        }
      }
    } catch {
      // Clipboard read denied or unavailable — reveal inline paste box below
    }
    setShowPasteBox(true);
    window.setTimeout(() => pasteAreaRef.current?.focus(), 40);
  };

  const handleExportConfigFile = () => {
    const json = serializeSettingsBackup(settings, includeSecrets);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const dateTag = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = includeSecrets
      ? `cirrel-config-with-keys-${dateTag}.json`
      : `cirrel-config-${dateTag}.json`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    onNotify(
      'success',
      includeSecrets
        ? t('已导出完整配置文件（含密钥）', 'Exported config file (with keys)')
        : t('已导出配置文件（不含密钥）', 'Exported config file (without keys)'),
    );
  };

  const handleImportConfigFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      applyImportedConfig(text);
    } catch {
      onNotify('error', t('读取配置文件失败', 'Failed to read config file'));
    }
  };

  const browserName = getBrowserDisplayName();

  const openBrowserShortcuts = () => {
    const shortcutsUrl = getShortcutsManageUrl();
    if (!shortcutsUrl) {
      onNotify(
        'info',
        t(
          '请在地址栏打开 about:addons，点击右上角齿轮 →「管理扩展快捷键」自定义',
          'Open about:addons, click the gear icon → "Manage Extension Shortcuts" to customize',
        ),
      );
      return;
    }
    chrome.tabs.create({ url: shortcutsUrl }).catch(() => {
      onNotify(
        'info',
        t(
          `请在地址栏访问 ${shortcutsUrl} 自定义快捷键`,
          `Open ${shortcutsUrl} in your address bar to customize shortcuts`,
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
              onClick={openBrowserShortcuts}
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
                    onClick={openBrowserShortcuts}
                    title={t(
                      `默认快捷键可能与其他扩展冲突，点击前往 ${browserName} 快捷方式设置`,
                      `Default shortcut may conflict with another extension; click to assign in ${browserName}`,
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
                  `若默认快捷键被其他扩展占用，${browserName} 会自动跳过绑定，点击右侧即可手动指定。`,
                  `${browserName} skips default shortcuts if already taken. Click Customize to assign manually.`,
                )}
              </div>
            )}
          </div>
        </div>

        {/* Cross-browser full configuration migration */}
        <div className="px-3 py-2.5 space-y-2.5">
          <div className="min-w-0">
            <div className="text-[12.5px] font-medium" style={{ color: 'var(--text-primary)' }}>
              {t('跨浏览器配置迁移', 'Cross-Browser Config Migration')}
            </div>
            <div className="text-[11px] mt-0.5 leading-snug" style={{ color: 'var(--text-muted)' }}>
              {t(
                '一键同步全部模型渠道、自定义提示词与偏好设置，在一端复制，切到另一浏览器粘贴导入即可。',
                'Copy all model profiles, custom prompts & preferences in one browser and paste to import in another.',
              )}
            </div>
          </div>

          {/* Explicit opt-in for API keys */}
          <label className="flex items-start gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={includeSecrets}
              onChange={(e) => setIncludeSecrets(e.target.checked)}
              className="mt-0.5 rounded cursor-pointer accent-[var(--btn-primary-bg)]"
            />
            <span className="text-[11.5px] leading-snug" style={{ color: 'var(--text-secondary)' }}>
              {t(
                '包含 API 密钥与 Token（仅用于本机跨浏览器迁移）',
                'Include API keys & tokens (for local cross-browser migration only)',
              )}
            </span>
          </label>

          {includeSecrets && (
            <div
              className="flex items-start gap-1.5 rounded-[7px] px-2.5 py-1.5 text-[11px] leading-snug"
              style={{
                backgroundColor: 'var(--warning-soft)',
                color: 'var(--warning)',
              }}
            >
              <ShieldAlert strokeWidth={1.85} className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>
                {t(
                  '导出内容含明文 API 密钥，切勿发给他人或上传公开仓库，迁移后建议清空剪贴板并删除临时文件。',
                  'Exported data contains plaintext API keys. Do not share publicly; clear clipboard or delete file after migrating.',
                )}
              </span>
            </div>
          )}

          {/* Primary 1-click clipboard migration buttons */}
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={handleCopyConfig}
              className="fm-pressable inline-flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-[8px] text-[12px] font-medium cursor-pointer"
              style={{
                backgroundColor: 'var(--btn-primary-bg)',
                color: 'var(--btn-primary-fg)',
              }}
            >
              {copiedConfig ? (
                <Check strokeWidth={2} className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <Copy strokeWidth={1.85} className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>{copiedConfig ? t('已复制', 'Copied') : t('复制配置', 'Copy Config')}</span>
            </button>

            <button
              type="button"
              onClick={handlePasteImportClick}
              className="fm-pressable inline-flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-[8px] border text-[12px] font-medium hover:bg-[var(--bg-subtle)] cursor-pointer"
              style={{
                borderColor: 'var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            >
              <ClipboardPaste strokeWidth={1.85} className="w-3.5 h-3.5 shrink-0" />
              <span>{t('粘贴导入', 'Paste Import')}</span>
            </button>
          </div>

          {/* Inline paste box (auto-opens on Firefox or when clipboard read is blocked) */}
          {showPasteBox && (
            <div className="space-y-1.5 pt-0.5">
              <textarea
                ref={pasteAreaRef}
                value={pasteValue}
                onChange={(e) => setPasteValue(e.target.value)}
                onPaste={(e) => {
                  const pasted = e.clipboardData?.getData('text');
                  if (pasted && parseSettingsBackupJson(pasted, settings).ok) {
                    e.preventDefault();
                    setPasteValue(pasted);
                    window.setTimeout(() => applyImportedConfig(pasted), 0);
                  }
                }}
                rows={3}
                placeholder={t(
                  '在此按 ⌘V / Ctrl+V 粘贴从另一浏览器复制的配置 JSON，粘贴后将自动识别导入...',
                  'Press ⌘V / Ctrl+V here to paste the copied config JSON...',
                )}
                className="w-full rounded-[8px] border px-2.5 py-1.5 text-[11.5px] font-mono leading-relaxed resize-none focus:outline-none"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-primary)',
                }}
              />
              <div className="flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setShowPasteBox(false);
                    setPasteValue('');
                  }}
                  className="fm-pressable px-2.5 py-1 rounded-[7px] text-[11.5px] hover:bg-[var(--bg-subtle)] cursor-pointer"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  {t('取消', 'Cancel')}
                </button>
                <button
                  type="button"
                  disabled={!pasteValue.trim()}
                  onClick={() => applyImportedConfig(pasteValue)}
                  className="fm-pressable px-2.5 py-1 rounded-[7px] text-[11.5px] font-medium cursor-pointer disabled:opacity-45"
                  style={{
                    backgroundColor: 'var(--btn-primary-bg)',
                    color: 'var(--btn-primary-fg)',
                  }}
                >
                  {t('确认导入', 'Import')}
                </button>
              </div>
            </div>
          )}

          {/* Secondary JSON file export / import */}
          <div className="flex items-center justify-between gap-2 pt-0.5 text-[11.5px]">
            <span style={{ color: 'var(--text-muted)' }}>
              {t('或使用文件备份：', 'Or use a file:')}
            </span>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={handleExportConfigFile}
                className="fm-pressable inline-flex items-center gap-1 font-medium hover:underline cursor-pointer"
                style={{ color: 'var(--text-secondary)' }}
              >
                <Download strokeWidth={1.85} className="w-3 h-3" />
                <span>{t('导出 JSON', 'Export JSON')}</span>
              </button>
              <button
                type="button"
                onClick={() => importFileRef.current?.click()}
                className="fm-pressable inline-flex items-center gap-1 font-medium hover:underline cursor-pointer"
                style={{ color: 'var(--text-secondary)' }}
              >
                <Upload strokeWidth={1.85} className="w-3 h-3" />
                <span>{t('导入文件', 'Import File')}</span>
              </button>
              <input
                ref={importFileRef}
                type="file"
                accept="application/json,.json"
                className="hidden"
                onChange={handleImportConfigFile}
              />
            </div>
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
