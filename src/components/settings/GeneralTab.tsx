import React, { useEffect, useState } from 'react';
import {
  AppWindow,
  ExternalLink,
  Globe,
  Monitor,
  Moon,
  PanelRight,
  Sun,
  Wifi,
} from 'lucide-react';
import type { AppSettings, DisplayMode, WebSearchProvider } from '../../types';
import {
  CONTEXT_CHAR_MAX,
  CONTEXT_CHAR_MIN,
  CONTEXT_CHAR_PRESETS,
  DISPLAY_MODE_OPTIONS,
  FONT_SIZE_OPTIONS,
  LANGUAGE_OPTIONS,
  THEME_MODE_OPTIONS,
  UI_LANGUAGE_OPTIONS,
  formatCharPreset,
} from '../../lib/defaults';
import { clearAllSessions } from '../../lib/storage';
import { getBrowserLanguageBadge, useI18n } from '../../lib/i18n';
import {
  detectPlatformOS,
  getDefaultShortcuts,
  loadResolvedShortcuts,
  type ResolvedShortcuts,
} from '../../lib/shortcuts';
import { Segmented, SecretInput, Switch } from './primitives';
import { callBackgroundOrLocal, type NotifyFn } from './shared';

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
  const [showExaKey, setShowExaKey] = useState(false);
  const [showTavilyKey, setShowTavilyKey] = useState(false);
  const [testingSearchEngine, setTestingSearchEngine] = useState<'exa' | 'tavily' | null>(null);
  const [searchTestResult, setSearchTestResult] = useState<
    Partial<Record<'exa' | 'tavily', { ok: boolean; message: string }>>
  >({});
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

  const handleTestWebSearch = async (engine: 'exa' | 'tavily') => {
    const apiKey =
      engine === 'exa' ? settings.webSearch.exaApiKey : settings.webSearch.tavilyApiKey;
    if (engine === 'tavily' && !apiKey.trim()) {
      onNotify('info', t('请先填写 API Key', 'Enter an API Key first'));
      return;
    }
    setTestingSearchEngine(engine);
    setSearchTestResult((prev) => ({ ...prev, [engine]: undefined }));
    try {
      const res = await callBackgroundOrLocal<{ ok: boolean; latencyMs: number; message: string }>(
        { type: 'ZEPHYR_TEST_WEB_SEARCH', engine, apiKey },
        async () => {
          const { testWebSearchConnection } = await import('../../lib/webSearch');
          return testWebSearchConnection(engine, apiKey);
        },
      );
      setSearchTestResult((prev) => ({
        ...prev,
        [engine]: { ok: res.ok, message: res.message },
      }));
      onNotify(
        res.ok ? 'success' : 'error',
        res.ok
          ? `${engine === 'exa' ? 'Exa' : 'Tavily'} ${t('连接成功', 'connected')}`
          : `${engine === 'exa' ? 'Exa' : 'Tavily'} ${t('测试失败', 'test failed')}`,
        res.message,
      );
    } finally {
      setTestingSearchEngine(null);
    }
  };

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
                  <div className="space-y-3">
                    {/* Interface Language (Follow Browser by default) */}
                    <div
                      className="rounded-[10px] border p-3 space-y-2"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[12.5px] font-semibold">
                          {t('界面语言', 'Interface Language')}
                        </span>
                        <span
                          className="text-[11px] truncate"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          {isZh
                            ? `浏览器默认：${getBrowserLanguageBadge()}`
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

                    {/* Display Mode (Side Panel default vs Centered Floating Modal) */}
                    <div
                      className="rounded-[10px] border p-3 space-y-2"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[12.5px] font-semibold">
                          {t('显示方式', 'Display Mode')}
                        </span>
                        <span
                          className="text-[11px]"
                          style={{ color: 'var(--text-muted)' }}
                        >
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
                      <div className="text-[11px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                        {t(
                          '默认使用浏览器侧边栏；切换为「居中悬浮」后将在网页中央弹出浮层（按 Esc 或点空白处关闭，受限页面自动回退侧边栏）。',
                          'Side panel by default. Centered modal floats over the page (Esc or click backdrop to close; falls back to side panel on restricted pages).',
                        )}
                      </div>
                    </div>

                    {/* Appearance / Theme Mode */}
                    <div
                      className="rounded-[10px] border p-3 space-y-2"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[12.5px] font-semibold">
                          {t('外观主题', 'Appearance')}
                        </span>
                        <span
                          className="text-[11px]"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          {t('默认跟随浏览器明暗模式', 'Follows browser theme by default')}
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

                    {/* Output Language */}
                    <div
                      className="rounded-[10px] border p-3 space-y-2"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <div className="text-[12.5px] font-semibold">
                        {t('默认输出语言', 'Default Summary Language')}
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

                    {/* Reading Font Size */}
                    <div
                      className="rounded-[10px] border p-3 space-y-2"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[12.5px] font-semibold">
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
                        className="rounded-[7px] px-2.5 py-1.5 border leading-relaxed"
                        style={{
                          fontSize: 'var(--zephyr-content-font-size, 13.5px)',
                          backgroundColor: 'var(--bg-canvas)',
                          borderColor: 'var(--border-subtle)',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        {t(
                          '预览：这是一段网页总结正文效果，点击上方档位即可实时调整字号。',
                          'Preview: Sample summary body text. Pick a preset above to resize.',
                        )}
                      </div>
                    </div>

                    {/* Web Search Settings (Default ON, BYOK Exa/Tavily + Native Fallback) */}
                    <div
                      className="rounded-[10px] border p-3 space-y-2.5"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 text-[12.5px] font-semibold">
                            <Globe strokeWidth={1.85} className="w-3.5 h-3.5 shrink-0" />
                            <span>{t('联网搜索（事实核查与追问）', 'Web Search (Fact-Checking)')}</span>
                          </div>
                          <div className="text-[11.5px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                            {t(
                              '默认开启，可随时在输入栏 🌐 按钮开关；支持 Exa 免 Key 免费检索、Tavily 及模型原生联网',
                              'Enabled by default (toggle via 🌐 in composer). Supports keyless Exa, Tavily & native search.',
                            )}
                          </div>
                        </div>
                        <Switch
                          checked={settings.webSearch.enabled}
                          onChange={(enabled) =>
                            onUpdateSettings({
                              ...settings,
                              webSearch: { ...settings.webSearch, enabled },
                            })
                          }
                        />
                      </div>

                      {/* Search Engine Route Selector */}
                      <div className="space-y-1">
                        <div
                          className="text-[11.5px] font-medium"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          {t('搜索引擎策略', 'Search Engine')}
                        </div>
                        <Segmented
                          className="grid grid-cols-4 gap-1.5"
                          buttonClassName="fm-pressable py-1.5 rounded-[7px] text-[12px] border cursor-pointer"
                          value={settings.webSearch.provider}
                          onChange={(provider) =>
                            onUpdateSettings({
                              ...settings,
                              webSearch: { ...settings.webSearch, provider },
                            })
                          }
                          options={(
                            [
                              { id: 'auto', zh: '自动', en: 'Auto' },
                              { id: 'exa', zh: 'Exa', en: 'Exa' },
                              { id: 'tavily', zh: 'Tavily', en: 'Tavily' },
                              { id: 'native', zh: '原生', en: 'Native' },
                            ] as ReadonlyArray<{ id: WebSearchProvider; zh: string; en: string }>
                          ).map((opt) => ({ value: opt.id, label: isZh ? opt.zh : opt.en }))}
                        />
                      </div>

                      {/* Exa API Key */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2 text-[11.5px]">
                          <span style={{ color: 'var(--text-secondary)' }} className="font-medium">
                            Exa API Key{' '}
                            <span className="font-normal" style={{ color: 'var(--text-muted)' }}>
                              ({t('可选 · 留空默认免 Key 免费', 'Optional · Keyless free by default')})
                            </span>
                          </span>
                          <a
                            href="https://dashboard.exa.ai/api-keys"
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-0.5 text-[11px] hover:underline shrink-0"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            <span>{t('获取高额度 Key', 'Get key')}</span>
                            <ExternalLink strokeWidth={1.85} className="w-3 h-3" />
                          </a>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <SecretInput
                            variant="compact"
                            value={settings.webSearch.exaApiKey}
                            onChange={(exaApiKey) =>
                              onUpdateSettings({
                                ...settings,
                                webSearch: { ...settings.webSearch, exaApiKey },
                              })
                            }
                            placeholder={t(
                              'exa-...（留空自动使用 Exa 免 Key 检索）',
                              'exa-... (empty = keyless free Exa MCP)',
                            )}
                            revealed={showExaKey}
                            onToggleReveal={() => setShowExaKey((v) => !v)}
                          />
                          <button
                            type="button"
                            disabled={testingSearchEngine !== null}
                            onClick={() => handleTestWebSearch('exa')}
                            className="fm-pressable inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[8px] border text-[11.5px] font-medium hover:bg-[var(--bg-subtle)] shrink-0 cursor-pointer disabled:opacity-45"
                            style={{
                              borderColor: 'var(--border-strong)',
                              color: 'var(--text-primary)',
                            }}
                          >
                            <Wifi strokeWidth={1.85} className="w-3.5 h-3.5" />
                            <span>
                              {testingSearchEngine === 'exa'
                                ? t('测试中', 'Testing')
                                : t('测试', 'Test')}
                            </span>
                          </button>
                        </div>
                        {searchTestResult.exa && (
                          <div
                            className="text-[11px]"
                            style={{
                              color: searchTestResult.exa.ok ? 'var(--success)' : 'var(--danger)',
                            }}
                          >
                            {searchTestResult.exa.message}
                          </div>
                        )}
                      </div>

                      {/* Tavily API Key */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2 text-[11.5px]">
                          <span style={{ color: 'var(--text-secondary)' }} className="font-medium">
                            Tavily API Key{' '}
                            <span className="font-normal" style={{ color: 'var(--text-muted)' }}>
                              ({t('每月 1,000 次免费 · 免卡', '1,000/mo free · no card')})
                            </span>
                          </span>
                          <a
                            href="https://app.tavily.com/home"
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-0.5 text-[11px] hover:underline shrink-0"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            <span>{t('免费获取', 'Get key')}</span>
                            <ExternalLink strokeWidth={1.85} className="w-3 h-3" />
                          </a>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <SecretInput
                            variant="compact"
                            value={settings.webSearch.tavilyApiKey}
                            onChange={(tavilyApiKey) =>
                              onUpdateSettings({
                                ...settings,
                                webSearch: { ...settings.webSearch, tavilyApiKey },
                              })
                            }
                            placeholder="tvly-..."
                            revealed={showTavilyKey}
                            onToggleReveal={() => setShowTavilyKey((v) => !v)}
                          />
                          <button
                            type="button"
                            disabled={
                              testingSearchEngine !== null ||
                              !settings.webSearch.tavilyApiKey.trim()
                            }
                            onClick={() => handleTestWebSearch('tavily')}
                            className="fm-pressable inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[8px] border text-[11.5px] font-medium hover:bg-[var(--bg-subtle)] shrink-0 cursor-pointer disabled:opacity-45"
                            style={{
                              borderColor: 'var(--border-strong)',
                              color: 'var(--text-primary)',
                            }}
                          >
                            <Wifi strokeWidth={1.85} className="w-3.5 h-3.5" />
                            <span>
                              {testingSearchEngine === 'tavily'
                                ? t('测试中', 'Testing')
                                : t('测试', 'Test')}
                            </span>
                          </button>
                        </div>
                        {searchTestResult.tavily && (
                          <div
                            className="text-[11px]"
                            style={{
                              color: searchTestResult.tavily.ok
                                ? 'var(--success)'
                                : 'var(--danger)',
                            }}
                          >
                            {searchTestResult.tavily.message}
                          </div>
                        )}
                      </div>

                      <div className="text-[11px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                        {t(
                          '外部搜索（Exa / Tavily）仅在手动追问时触发以节省额度；自动策略下未填 Key 时，支持原生联网的模型优先走原生，其余模型自动走 Exa 免 Key 官方托管检索。所有密钥仅存于本机浏览器。',
                          'External search runs on follow-up questions to conserve quota. In Auto mode without keys, native-search models use native search while other models automatically use keyless Exa MCP. Keys stay strictly local.',
                        )}
                      </div>
                    </div>

                    {/* Intelligent UI Toggle */}
                    <div
                      className="rounded-[10px] border p-3 flex items-center justify-between gap-3"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <div>
                        <div className="text-[12.5px] font-semibold">
                          {t('智能视图（Intelligent UI）', 'Intelligent UI')}
                        </div>
                        <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                          {t(
                            '总结时按内容自动穿插指标卡、对比表、时间线、图表与清单',
                            'Mixes metric cards, tables, timelines, charts & checklists into summaries',
                          )}
                        </div>
                      </div>
                      <Switch
                        checked={settings.intelligentUIEnabled}
                        onChange={(intelligentUIEnabled) => onUpdateSettings({ ...settings, intelligentUIEnabled })}
                      />
                    </div>

                    {/* Show Thinking Trace Toggle */}
                    <div
                      className="rounded-[10px] border p-3 flex items-center justify-between gap-3"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <div>
                        <div className="text-[12.5px] font-semibold">
                          {t('展示思考轨迹', 'Show Thought Process')}
                        </div>
                        <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                          {t(
                            '默认隐藏，开启后在回复上方显示可折叠的推理过程',
                            'Hidden by default; shows collapsible reasoning trace above replies',
                          )}
                        </div>
                      </div>
                      <Switch
                        checked={settings.showThinkingTrace}
                        onChange={(showThinkingTrace) => onUpdateSettings({ ...settings, showThinkingTrace })}
                      />
                    </div>

                    {/* Auto Summarize on Open */}
                    <div
                      className="rounded-[10px] border p-3 flex items-center justify-between gap-3"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <div>
                        <div className="text-[12.5px] font-semibold">
                          {t('打开面板自动总结', 'Auto-Summarize on Open')}
                        </div>
                        <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                          {t(
                            '唤起空白会话时自动调用默认总结提示词',
                            'Automatically runs the default summary prompt on fresh pages',
                          )}
                        </div>
                      </div>
                      <Switch
                        checked={settings.autoSummarizeOnOpen}
                        onChange={(autoSummarizeOnOpen) => onUpdateSettings({ ...settings, autoSummarizeOnOpen })}
                      />
                    </div>

                    {/* Context Max Chars */}
                    <div
                      className="rounded-[10px] border p-3 space-y-2"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[12.5px] font-semibold">
                          {t('网页正文提取上限', 'Page Extraction Limit')}
                        </span>
                        <span
                          className="font-mono-tabular text-[12px] font-semibold"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          {formatCharPreset(settings.contextMaxChars)} {t('字', 'chars')}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={CONTEXT_CHAR_MIN}
                        max={CONTEXT_CHAR_MAX}
                        step={10000}
                        value={Math.min(CONTEXT_CHAR_MAX, Math.max(CONTEXT_CHAR_MIN, settings.contextMaxChars))}
                        onChange={(e) =>
                          onUpdateSettings({
                            ...settings,
                            contextMaxChars: Number(e.target.value),
                          })
                        }
                        className="zephyr-slider"
                      />
                      <Segmented
                        className="grid grid-cols-4 gap-1.5"
                        buttonClassName="fm-pressable py-1 rounded-[7px] font-mono-tabular text-[11.5px] border cursor-pointer"
                        inactiveWeight={400}
                        value={settings.contextMaxChars}
                        onChange={(contextMaxChars) =>
                          onUpdateSettings({ ...settings, contextMaxChars })
                        }
                        options={CONTEXT_CHAR_PRESETS.map((val) => ({
                          value: val,
                          label: formatCharPreset(val),
                        }))}
                      />
                      <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        {t(
                          '支持最高 500k 字符提取，超出上限将在段落边界平滑截断。',
                          'Supports up to 500k chars; trims cleanly at paragraph boundaries.',
                        )}
                      </div>
                    </div>

                    {/* Keyboard Shortcuts */}
                    <div
                      className="rounded-[10px] border p-3 space-y-2"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[12.5px] font-semibold">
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
                          className="fm-pressable inline-flex items-center gap-1 text-[12px] font-medium cursor-pointer hover:underline"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          {t('自定义快捷键', 'Customize')}
                          <ExternalLink strokeWidth={1.85} className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div
                        className="space-y-2 text-[12px]"
                        style={{ color: 'var(--text-secondary)' }}
                      >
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
                                      <span
                                        className="text-[10.5px]"
                                        style={{ color: 'var(--text-muted)' }}
                                      >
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
                              '若默认快捷键已被其他扩展占用，Chrome 会自动跳过绑定，点击右侧即可手动指定。',
                              'Chrome skips default shortcuts if another extension already uses them. Click to assign manually.',
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Clear cached sessions */}
                    <div
                      className="rounded-[10px] border p-3 flex items-center justify-between gap-3"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <div className="min-w-0">
                        <div className="text-[12.5px] font-semibold">
                          {t('本地对话缓存', 'Local Session Cache')}
                        </div>
                        <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                          {t(
                            '清除所有标签页的本地对话缓存（不影响模型配置与 API Key）',
                            'Clear cached conversations across tabs (keeps profiles & API keys)',
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          if (
                            !window.confirm(
                              isZh
                                ? '确定清除全部本地缓存对话吗？'
                                : 'Clear all locally cached conversations?',
                            )
                          ) {
                            return;
                          }
                          try {
                            await clearAllSessions();
                            onNotify(
                              'success',
                              t('已清除全部本地对话缓存', 'Cleared all cached conversations'),
                            );
                          } catch (err) {
                            onNotify(
                              'error',
                              t('清除缓存失败', 'Failed to clear cache'),
                              err instanceof Error ? err.message : String(err),
                            );
                          }
                        }}
                        className="fm-pressable shrink-0 px-2.5 py-1.5 rounded-[8px] border text-[11.5px] font-medium hover:bg-[var(--danger-soft)] hover:text-[var(--danger)] cursor-pointer"
                        style={{
                          borderColor: 'var(--border-strong)',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        {t('清除缓存', 'Clear Cache')}
                      </button>
                    </div>
                  </div>
  );
}
