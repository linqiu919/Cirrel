import React, { useEffect, useRef, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import type { AppSettings, DisplayMode } from '../../types';
import {
  ACCENT_THEME_OPTIONS,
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
import { useI18n } from '../../lib/i18n';
import {
  CIRREL_WEBSITE_URL,
  getBrowserDisplayName,
  getShortcutsManageUrl,
} from '../../lib/browserEnv';
import {
  detectPlatformOS,
  getDefaultShortcuts,
  loadResolvedShortcuts,
  type ResolvedShortcuts,
} from '../../lib/shortcuts';
import {
  DisclosureRow,
  RowText,
  Segmented,
  SelectRow,
  SettingsGroup,
  SettingsToggleRow,
} from './primitives';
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
  const [expandMigration, setExpandMigration] = useState(false);
  const [includeSecrets, setIncludeSecrets] = useState(false);
  const [copiedConfig, setCopiedConfig] = useState(false);
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [pasteValue, setPasteValue] = useState('');
  const pasteAreaRef = useRef<HTMLTextAreaElement | null>(null);
  const importFileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) {
      setExpandMigration(false);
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

  const accentTheme =
    ACCENT_THEME_OPTIONS.find((o) => o.id === settings.accentTheme) || ACCENT_THEME_OPTIONS[0];

  const shortcutRows = [
    { label: t('打开或关闭面板', 'Open or close the panel'), keys: shortcuts.togglePanel },
    { label: t('总结当前页', 'Summarize this page'), keys: shortcuts.summarizePage },
  ];

  const handleClearHistory = async () => {
    if (
      !window.confirm(
        t(
          '清除全部历史总结和对话吗？清除后无法恢复。',
          'Delete all saved summaries and chats? This cannot be undone.',
        ),
      )
    ) {
      return;
    }
    await clearAllSessions();
    onNotify('success', t('历史已清除', 'History cleared'));
  };

  return (
    <>
      <SettingsGroup title={t('外观', 'Appearance')}>
        <div className="ui-row">
          <RowText title={t('明暗', 'Mode')} />
          <Segmented
            label={t('明暗', 'Mode')}
            value={settings.themeMode || 'system'}
            onChange={(themeMode) => onUpdateSettings({ ...settings, themeMode })}
            options={THEME_MODE_OPTIONS.map((opt) => ({
              value: opt.id,
              label: opt.id === 'system' ? t('跟随', 'Auto') : isZh ? opt.label : opt.labelEn,
            }))}
          />
        </div>
        <div className="ui-row">
          <RowText
            title={t('主题', 'Theme')}
            description={isZh ? accentTheme.label : accentTheme.labelEn}
          />
          <div role="group" aria-label={t('主题', 'Theme')} className="flex gap-3 pr-1">
            {ACCENT_THEME_OPTIONS.map((opt) => {
              const name = isZh ? opt.label : opt.labelEn;
              const selected = accentTheme.id === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-accent={opt.id}
                  aria-pressed={selected}
                  aria-label={name}
                  title={name}
                  onClick={() => onUpdateSettings({ ...settings, accentTheme: opt.id })}
                  className="fm-pressable w-6 h-6 rounded-full cursor-pointer"
                  style={{
                    backgroundColor: 'var(--fill)',
                    boxShadow: selected
                      ? '0 0 0 2px var(--bg-subtle), 0 0 0 4px var(--fill)'
                      : undefined,
                  }}
                />
              );
            })}
          </div>
        </div>
        <div className="ui-row">
          <RowText title={t('显示方式', 'Open as')} />
          <Segmented
            label={t('显示方式', 'Open as')}
            value={settings.displayMode || 'sidepanel'}
            onChange={onChangeDisplayMode}
            options={DISPLAY_MODE_OPTIONS.map((opt) => ({
              value: opt.id,
              label:
                opt.id === 'floating' ? t('悬浮窗', 'Window') : isZh ? opt.label : opt.labelEn,
            }))}
          />
        </div>
        <div className="ui-row">
          <RowText title={t('阅读字号', 'Text size')} />
          <Segmented
            label={t('阅读字号', 'Text size')}
            value={settings.fontSize}
            onChange={(fontSize) => onUpdateSettings({ ...settings, fontSize })}
            options={FONT_SIZE_OPTIONS.map((opt) => ({
              value: opt.id,
              label: opt.id === 'md' ? t('中', 'M') : isZh ? opt.label : opt.labelEn,
            }))}
          />
        </div>
      </SettingsGroup>

      <SettingsGroup title={t('语言', 'Language')}>
        <SelectRow
          title={t('界面', 'Interface')}
          value={settings.uiLanguage || 'system'}
          onChange={(uiLanguage) => onUpdateSettings({ ...settings, uiLanguage })}
          options={UI_LANGUAGE_OPTIONS.map((opt) => ({
            value: opt.id,
            label: isZh ? opt.label : opt.labelEn,
          }))}
        />
        <SelectRow<string>
          title={t('总结输出', 'Summaries')}
          value={settings.summaryLanguage}
          onChange={(summaryLanguage) => onUpdateSettings({ ...settings, summaryLanguage })}
          options={LANGUAGE_OPTIONS.map((lang) => ({ value: lang, label: lang }))}
        />
      </SettingsGroup>

      <section>
        <div className="ui-cap">
          <span>{t('快捷键', 'Shortcuts')}</span>
          <button type="button" onClick={openBrowserShortcuts} className="ui-link">
            {t('修改', 'Change')}
          </button>
        </div>
        <div className="ui-group">
          {shortcutRows.map((row) => (
            <div key={row.label} className="ui-row">
              <RowText title={row.label} />
              <kbd className="font-[inherit] shrink-0" style={{ color: 'var(--text-muted)' }}>
                {row.keys && row.keys.length > 0
                  ? row.keys.join(shortcuts.os === 'mac' ? ' ' : ' + ')
                  : t('未设置', 'Not set')}
              </kbd>
            </div>
          ))}
        </div>
        {(!shortcuts.togglePanel || !shortcuts.summarizePage) && (
          <p className="ui-sub mt-2">
            {t(
              `默认按键可能被其他扩展占用，可以在 ${browserName} 里重新指定。`,
              `Another extension may be using the default keys. Set them again in ${browserName}.`,
            )}
          </p>
        )}
      </section>

      <SettingsGroup title={t('数据', 'Data')}>
        <div>
          <DisclosureRow
            title={t('迁移到其他浏览器', 'Move to another browser')}
            description={t('复制或导入全部配置', 'Copy or import all settings')}
            open={expandMigration}
            onToggle={() => setExpandMigration((v) => !v)}
          />
          {expandMigration && (
            <div className="pb-3.5 space-y-3">
              <SettingsToggleRow
                title={t('包含 API Key', 'Include API keys')}
                checked={includeSecrets}
                onChange={setIncludeSecrets}
              />
              {includeSecrets && (
                <div className="ui-note ui-note-warn">
                  {t(
                    '导出内容里的 Key 是明文，不要发给别人。用完清空剪贴板、删掉文件。',
                    'Keys are exported as plain text. Do not share them; clear the clipboard and delete the file afterwards.',
                  )}
                </div>
              )}

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={handleCopyConfig}
                  className="ui-btn ui-btn-pri fm-pressable flex-1 !px-3"
                >
                  {copiedConfig ? t('已复制', 'Copied') : t('复制配置', 'Copy settings')}
                </button>
                <button
                  type="button"
                  onClick={handlePasteImportClick}
                  className="ui-btn fm-pressable flex-1 !px-3"
                >
                  {t('粘贴导入', 'Paste to import')}
                </button>
              </div>

              {/* Opens on its own when the clipboard cannot be read, e.g. in Firefox */}
              {showPasteBox && (
                <div>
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
                      '把另一个浏览器复制的配置粘贴到这里',
                      'Paste the settings copied from the other browser',
                    )}
                    className="ui-input !text-[13px]"
                  />
                  <div className="mt-2 flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setShowPasteBox(false);
                        setPasteValue('');
                      }}
                      className="ui-btn ui-btn-sm fm-pressable"
                    >
                      {t('取消', 'Cancel')}
                    </button>
                    <button
                      type="button"
                      disabled={!pasteValue.trim()}
                      onClick={() => applyImportedConfig(pasteValue)}
                      className="ui-btn ui-btn-sm ui-btn-pri fm-pressable"
                    >
                      {t('导入', 'Import')}
                    </button>
                  </div>
                </div>
              )}

              <div className="flex items-center gap-4">
                <span className="ui-sub flex-1">{t('也可以用文件', 'Or use a file')}</span>
                <button type="button" onClick={handleExportConfigFile} className="ui-link">
                  {t('导出文件', 'Export')}
                </button>
                <button
                  type="button"
                  onClick={() => importFileRef.current?.click()}
                  className="ui-link"
                >
                  {t('导入文件', 'Import')}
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
          )}
        </div>
        <button
          type="button"
          onClick={handleClearHistory}
          className="ui-row w-full text-left font-medium cursor-pointer"
          style={{ color: 'var(--danger)' }}
        >
          {t('清除全部历史', 'Delete all history')}
        </button>
      </SettingsGroup>

      <SettingsGroup title={t('关于', 'About')}>
        <a href={CIRREL_WEBSITE_URL} target="_blank" rel="noreferrer" className="ui-row">
          <RowText title={t('官网', 'Website')} />
          <span className="shrink-0" style={{ color: 'var(--text-muted)' }}>
            cirrel.app
          </span>
          <ExternalLink
            strokeWidth={1.6}
            className="w-4 h-4 shrink-0"
            style={{ color: 'var(--text-muted)' }}
          />
        </a>
      </SettingsGroup>
    </>
  );
}
