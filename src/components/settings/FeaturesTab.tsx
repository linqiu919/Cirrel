import { useState } from 'react';
import {
  ChevronDown,
  ExternalLink,
  FileText,
  Globe,
  KeyRound,
  Send,
  Sparkles,
  Wifi,
} from 'lucide-react';
import type { AppSettings, WebSearchProvider } from '../../types';
import {
  CONTEXT_CHAR_MAX,
  CONTEXT_CHAR_MIN,
  CONTEXT_CHAR_PRESETS,
  formatCharPreset,
} from '../../lib/defaults';
import { useI18n } from '../../lib/i18n';
import {
  SecretInput,
  Segmented,
  SettingsGroup,
  SettingsToggleRow,
  Switch,
} from './primitives';
import { callBackgroundOrLocal, type NotifyFn } from './shared';

interface FeaturesTabProps {
  settings: AppSettings;
  onUpdateSettings: (next: AppSettings) => void;
  onNotify: NotifyFn;
}

export function FeaturesTab({
  settings,
  onUpdateSettings,
  onNotify,
}: FeaturesTabProps) {
  const { isZh, t } = useI18n();
  const [showExaKey, setShowExaKey] = useState(false);
  const [showTavilyKey, setShowTavilyKey] = useState(false);
  const [expandSearchKeys, setExpandSearchKeys] = useState<boolean>(
    () =>
      Boolean(settings.webSearch.exaApiKey.trim()) ||
      Boolean(settings.webSearch.tavilyApiKey.trim()) ||
      settings.webSearch.provider === 'tavily',
  );
  const [testingSearchEngine, setTestingSearchEngine] = useState<'exa' | 'tavily' | null>(null);
  const [searchTestResult, setSearchTestResult] = useState<
    Partial<Record<'exa' | 'tavily', { ok: boolean; message: string }>>
  >({});
  const [expandTelegraph, setExpandTelegraph] = useState<boolean>(false);
  const [showTelegraphToken, setShowTelegraphToken] = useState(false);

  const hasCustomTelegraphToken = Boolean(
    settings.telegraph.accessToken.trim() && !settings.telegraph.autoCreatedToken,
  );
  const hasAutoTelegraphToken = Boolean(
    settings.telegraph.accessToken.trim() && settings.telegraph.autoCreatedToken,
  );

  const hasAnySearchKey =
    Boolean(settings.webSearch.exaApiKey.trim()) ||
    Boolean(settings.webSearch.tavilyApiKey.trim());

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

  return (
    <div className="space-y-4">
      {/* Group 1: Reading & Summarization */}
      <SettingsGroup
        title={t('总结与阅读增强', 'Reading & Summarization')}
        icon={<Sparkles strokeWidth={1.85} className="w-3.5 h-3.5" />}
      >
        <SettingsToggleRow
          title={t('智能视图（Intelligent UI）', 'Intelligent UI')}
          description={t(
            '按内容自动穿插指标卡、对比表、时间线、图表与行动清单',
            'Mixes metric cards, tables, timelines, charts & checklists into summaries',
          )}
          checked={settings.intelligentUIEnabled}
          onChange={(intelligentUIEnabled) =>
            onUpdateSettings({ ...settings, intelligentUIEnabled })
          }
        />
        <SettingsToggleRow
          title={t('视频总结关键帧', 'Video Summary Keyframes')}
          description={t(
            '在对应要点下方穿插视频画面，默认静默加载高清帧并支持点击跳播',
            'Interleaves HD video frames under matching points; click to seek',
          )}
          checked={settings.videoKeyframesEnabled}
          onChange={(videoKeyframesEnabled) =>
            onUpdateSettings({ ...settings, videoKeyframesEnabled })
          }
        />
        <SettingsToggleRow
          title={t('展示思考轨迹', 'Show Thought Process')}
          description={t(
            '默认隐藏，开启后在回复上方显示可折叠的推理步骤',
            'Hidden by default; shows collapsible reasoning steps above replies',
          )}
          checked={settings.showThinkingTrace}
          onChange={(showThinkingTrace) =>
            onUpdateSettings({ ...settings, showThinkingTrace })
          }
        />
        <SettingsToggleRow
          title={t('打开面板自动总结', 'Auto-Summarize on Open')}
          description={t(
            '唤起空白会话时自动调用默认总结提示词',
            'Automatically runs the default summary prompt on fresh pages',
          )}
          checked={settings.autoSummarizeOnOpen}
          onChange={(autoSummarizeOnOpen) =>
            onUpdateSettings({ ...settings, autoSummarizeOnOpen })
          }
        />
      </SettingsGroup>

      {/* Group 2: Web Search */}
      <SettingsGroup
        title={t('联网搜索', 'Web Search')}
        icon={<Globe strokeWidth={1.85} className="w-3.5 h-3.5" />}
      >
        <div className="px-3 py-2.5 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[12.5px] font-medium" style={{ color: 'var(--text-primary)' }}>
              {t('开启事实核查与联网追问', 'Enable Fact-Checking Search')}
            </div>
            <div className="text-[11px] leading-snug mt-0.5" style={{ color: 'var(--text-muted)' }}>
              {t(
                '模型按需自主触发，可随时在底部输入栏 🌐 按钮开关',
                'Invoked on demand by the model; toggle anytime via 🌐 in composer',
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

        {settings.webSearch.enabled && (
          <>
            <div className="px-3 py-2.5 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-medium" style={{ color: 'var(--text-primary)' }}>
                  {t('搜索引擎策略', 'Search Engine')}
                </span>
                <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {settings.webSearch.provider === 'auto'
                    ? t('密钥优先 · 兜底免 Key Exa', 'Keys first · keyless Exa fallback')
                    : settings.webSearch.provider === 'exa'
                      ? settings.webSearch.exaApiKey.trim()
                        ? t('使用 Exa Key', 'Using Exa key')
                        : t('免 Key 托管模式', 'Keyless hosted mode')
                      : settings.webSearch.provider === 'tavily'
                        ? t('需填写 Tavily Key', 'Requires Tavily key')
                        : t('优先厂商原生联网', 'Native model search')}
                </span>
              </div>
              <Segmented
                className="grid grid-cols-4 gap-1.5"
                buttonClassName="fm-pressable py-1.5 rounded-[7px] text-[12px] border cursor-pointer"
                value={settings.webSearch.provider}
                onChange={(provider) => {
                  onUpdateSettings({
                    ...settings,
                    webSearch: { ...settings.webSearch, provider },
                  });
                  if (provider === 'tavily') setExpandSearchKeys(true);
                }}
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

            <div className="px-3 py-2.5 space-y-2.5">
              <button
                type="button"
                onClick={() => setExpandSearchKeys((v) => !v)}
                className="w-full flex items-center justify-between gap-2 text-left cursor-pointer"
              >
                <div className="inline-flex items-center gap-1.5 text-[12px] font-medium" style={{ color: 'var(--text-primary)' }}>
                  <KeyRound strokeWidth={1.85} className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
                  <span>{t('自定义搜索 API Key（可选）', 'Custom Search API Keys (Optional)')}</span>
                </div>
                <div className="inline-flex items-center gap-1.5 shrink-0">
                  <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    {hasAnySearchKey
                      ? t('已配置', 'Configured')
                      : t('免 Key 运行中', 'Keyless active')}
                  </span>
                  <ChevronDown
                    strokeWidth={1.85}
                    className={`w-3.5 h-3.5 transition-transform duration-150 ${
                      expandSearchKeys ? 'rotate-180' : ''
                    }`}
                    style={{ color: 'var(--text-muted)' }}
                  />
                </div>
              </button>

              {expandSearchKeys && (
                <div className="space-y-3 pt-1">
                  {/* Exa API Key */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-[11.5px]">
                      <span style={{ color: 'var(--text-secondary)' }} className="font-medium">
                        Exa API Key{' '}
                        <span className="font-normal" style={{ color: 'var(--text-muted)' }}>
                          ({t('留空走免 Key', 'empty = keyless')})
                        </span>
                      </span>
                      <a
                        href="https://dashboard.exa.ai/api-keys"
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-0.5 text-[11px] hover:underline shrink-0"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        <span>{t('获取 Key', 'Get key')}</span>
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
                        placeholder={t('exa-...（留空免 Key）', 'exa-... (empty = keyless)')}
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
                          ({t('每月 1,000 次免费', '1,000/mo free')})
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
                      '所有搜索密钥仅存于本机浏览器；未填 Key 时自动回退原生联网或 Exa 免 Key 托管检索。',
                      'Keys stay strictly in your browser; falls back to native search or keyless Exa when blank.',
                    )}
                  </div>
                </div>
              )}
            </div>
          </>
        )}
      </SettingsGroup>

      {/* Group 3: Telegra.ph Sharing (optional collapsible advanced config) */}
      <SettingsGroup
        title={t('Telegra.ph 发布分享', 'Telegra.ph Publishing')}
        icon={<Send strokeWidth={1.85} className="w-3.5 h-3.5" />}
      >
        <div className="px-3 py-2.5 space-y-2.5">
          <button
            type="button"
            onClick={() => setExpandTelegraph((v) => !v)}
            className="w-full flex items-center justify-between gap-2 text-left cursor-pointer"
          >
            <div className="min-w-0">
              <div
                className="text-[12.5px] font-medium"
                style={{ color: 'var(--text-primary)' }}
              >
                {t('署名与 Access Token（可选）', 'Author & Access Token (Optional)')}
              </div>
              <div
                className="text-[11px] leading-snug mt-0.5"
                style={{ color: 'var(--text-muted)' }}
              >
                {t(
                  '留空即免配置一键发布；也可自定义署名或绑定 @Telegraph 账号',
                  'Works zero-config out of the box, or customize author & @Telegraph token',
                )}
              </div>
            </div>
            <div className="inline-flex items-center gap-1.5 shrink-0">
              <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {hasCustomTelegraphToken
                  ? t('自定义 Token', 'Custom token')
                  : hasAutoTelegraphToken
                    ? t('已自动生成', 'Auto token')
                    : t('免配置就绪', 'Zero-config')}
              </span>
              <ChevronDown
                strokeWidth={1.85}
                className={`w-3.5 h-3.5 transition-transform duration-150 ${
                  expandTelegraph ? 'rotate-180' : ''
                }`}
                style={{ color: 'var(--text-muted)' }}
              />
            </div>
          </button>

          {expandTelegraph && (
            <div className="space-y-3 pt-1">
              <div className="space-y-1">
                <label
                  className="text-[11.5px] font-medium"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  {t('默认署名', 'Default Author Name')}
                </label>
                <input
                  type="text"
                  maxLength={128}
                  value={settings.telegraph.authorName}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      telegraph: { ...settings.telegraph, authorName: e.target.value },
                    })
                  }
                  placeholder="Cirrel"
                  className="w-full rounded-[8px] border px-2.5 py-1.5 text-[12px] outline-none focus:border-[var(--accent-border)]"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>

              <div className="space-y-1">
                <label
                  className="text-[11.5px] font-medium"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  {t('作者主页链接（可选）', 'Author Profile URL (Optional)')}
                </label>
                <input
                  type="url"
                  maxLength={512}
                  value={settings.telegraph.authorUrl}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      telegraph: { ...settings.telegraph, authorUrl: e.target.value },
                    })
                  }
                  placeholder="https://t.me/username"
                  className="w-full rounded-[8px] border px-2.5 py-1.5 text-[12px] font-mono-tabular outline-none focus:border-[var(--accent-border)]"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2 text-[11.5px]">
                  <span style={{ color: 'var(--text-secondary)' }} className="font-medium">
                    Access Token{' '}
                    <span className="font-normal" style={{ color: 'var(--text-muted)' }}>
                      ({t('留空自动生成', 'empty = auto')})
                    </span>
                  </span>
                  {settings.telegraph.accessToken.trim() && (
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateSettings({
                          ...settings,
                          telegraph: {
                            ...settings.telegraph,
                            accessToken: '',
                            autoCreatedToken: false,
                          },
                        })
                      }
                      className="text-[11px] hover:underline cursor-pointer"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {t('清空重置', 'Reset')}
                    </button>
                  )}
                </div>
                <SecretInput
                  value={settings.telegraph.accessToken}
                  revealed={showTelegraphToken}
                  onToggleReveal={() => setShowTelegraphToken((v) => !v)}
                  variant="compact"
                  onChange={(accessToken) =>
                    onUpdateSettings({
                      ...settings,
                      telegraph: {
                        ...settings.telegraph,
                        accessToken,
                        autoCreatedToken: false,
                      },
                    })
                  }
                  placeholder={t(
                    '留空则首次发布时自动创建匿名 Token',
                    'Leave empty to auto-create on first publish',
                  )}
                />
                <div className="text-[11px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                  {t(
                    '如需在 Telegram 中统一管理文章与查看阅读量，可填入 @Telegraph 机器人提供的 Token。',
                    'Paste your @Telegraph bot token if you want published pages linked to your Telegram account.',
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </SettingsGroup>

      {/* Group 4: Context Extraction */}
      <SettingsGroup
        title={t('上下文提取', 'Context Extraction')}
        icon={<FileText strokeWidth={1.85} className="w-3.5 h-3.5" />}
      >
        <div className="px-3 py-2.5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[12.5px] font-medium" style={{ color: 'var(--text-primary)' }}>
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
              '最高支持 500k 字符，超长页面按首 70% / 尾 30% 平滑截取并标注省略位置。',
              'Up to 500k chars; long pages keep the first 70% and last 30% with omission markers.',
            )}
          </div>
        </div>
      </SettingsGroup>
    </div>
  );
}
