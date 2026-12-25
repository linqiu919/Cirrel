import { useState } from 'react';
import type { AppSettings, WebSearchProvider } from '../../types';
import { CONTEXT_CHAR_PRESETS } from '../../lib/defaults';
import { useI18n } from '../../lib/i18n';
import {
  DisclosureRow,
  SecretInput,
  SelectRow,
  SettingsGroup,
  SettingsToggleRow,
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
  const { t } = useI18n();
  const [showExaKey, setShowExaKey] = useState(false);
  const [showTavilyKey, setShowTavilyKey] = useState(false);
  const [openKey, setOpenKey] = useState<'exa' | 'tavily' | null>(null);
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

  const updateTelegraph = (patch: Partial<AppSettings['telegraph']>) =>
    onUpdateSettings({ ...settings, telegraph: { ...settings.telegraph, ...patch } });

  const engineOptions: ReadonlyArray<{ value: WebSearchProvider; label: string; hint: string }> = [
    {
      value: 'auto',
      label: t('自动', 'Auto'),
      hint: t('优先用已填的 Key，其次免 Key', 'Your keys first, then keyless search'),
    },
    {
      value: 'exa',
      label: 'Exa',
      hint: settings.webSearch.exaApiKey.trim()
        ? t('使用你的 Exa Key', 'Uses your Exa key')
        : t('免 Key 使用', 'Works without a key'),
    },
    {
      value: 'tavily',
      label: 'Tavily',
      hint: t('需要填写 Tavily Key', 'Needs a Tavily key'),
    },
    {
      value: 'native',
      label: t('模型自带', 'Model built-in'),
      hint: t('由模型厂商联网', 'Search runs at the model provider'),
    },
  ];

  const searchKeys = [
    {
      engine: 'exa' as const,
      title: 'Exa Key',
      value: settings.webSearch.exaApiKey,
      emptyStatus: t('免 Key 可用', 'Optional'),
      placeholder: 'exa-',
      href: 'https://dashboard.exa.ai/api-keys',
      hint: t('不填也能搜索', 'Search works without it'),
      revealed: showExaKey,
      toggleReveal: () => setShowExaKey((v) => !v),
      onChange: (exaApiKey: string) =>
        onUpdateSettings({ ...settings, webSearch: { ...settings.webSearch, exaApiKey } }),
      testable: true,
    },
    {
      engine: 'tavily' as const,
      title: 'Tavily Key',
      value: settings.webSearch.tavilyApiKey,
      emptyStatus: t('未填', 'Not set'),
      placeholder: 'tvly-',
      href: 'https://app.tavily.com/home',
      hint: t('每月 1,000 次免费', '1,000 free searches a month'),
      revealed: showTavilyKey,
      toggleReveal: () => setShowTavilyKey((v) => !v),
      onChange: (tavilyApiKey: string) =>
        onUpdateSettings({ ...settings, webSearch: { ...settings.webSearch, tavilyApiKey } }),
      testable: Boolean(settings.webSearch.tavilyApiKey.trim()),
    },
  ];

  return (
    <>
      <SettingsGroup title={t('总结与阅读', 'Summaries and reading')}>
        <SettingsToggleRow
          title={t('打开面板自动总结', 'Summarize when the panel opens')}
          checked={settings.autoSummarizeOnOpen}
          onChange={(autoSummarizeOnOpen) =>
            onUpdateSettings({ ...settings, autoSummarizeOnOpen })
          }
        />
        <SettingsToggleRow
          title={t('选中即问', 'Ask about selected text')}
          description={t(
            '在网页上选中文字，可以解释、翻译或追问',
            'Select text on a page to explain it, translate it or ask more',
          )}
          checked={settings.selectionAskEnabled}
          onChange={(selectionAskEnabled) =>
            onUpdateSettings({ ...settings, selectionAskEnabled })
          }
        />
        <SettingsToggleRow
          title={t('智能视图', 'Smart views')}
          description={t('按内容生成图表、对比和清单', 'Charts, comparisons and checklists')}
          checked={settings.intelligentUIEnabled}
          onChange={(intelligentUIEnabled) =>
            onUpdateSettings({ ...settings, intelligentUIEnabled })
          }
        />
        <SettingsToggleRow
          title={t('视频关键帧', 'Video frames')}
          description={t(
            '在要点下方插入画面，点击跳播',
            'Shows the frame under each point; click to play from there',
          )}
          checked={settings.videoKeyframesEnabled}
          onChange={(videoKeyframesEnabled) =>
            onUpdateSettings({ ...settings, videoKeyframesEnabled })
          }
        />
        <SettingsToggleRow
          title={t('显示思考过程', 'Show thinking steps')}
          checked={settings.showThinkingTrace}
          onChange={(showThinkingTrace) => onUpdateSettings({ ...settings, showThinkingTrace })}
        />
        <SelectRow
          title={t('正文上限', 'Page text limit')}
          description={t('超出时保留开头和结尾', 'Longer pages keep the start and the end')}
          value={settings.contextMaxChars}
          onChange={(contextMaxChars) => onUpdateSettings({ ...settings, contextMaxChars })}
          options={CONTEXT_CHAR_PRESETS.map((val) => ({
            value: val as number,
            label: t(`${val / 10000} 万字`, `${val / 1000}k characters`),
          }))}
        />
      </SettingsGroup>

      <SettingsGroup title={t('联网搜索', 'Web search')}>
        <SelectRow<WebSearchProvider>
          title={t('搜索引擎', 'Search engine')}
          description={engineOptions.find((o) => o.value === settings.webSearch.provider)?.hint}
          value={settings.webSearch.provider}
          onChange={(provider) => {
            onUpdateSettings({
              ...settings,
              webSearch: { ...settings.webSearch, provider },
            });
            if (provider === 'tavily' && !settings.webSearch.tavilyApiKey.trim()) {
              setOpenKey('tavily');
            }
          }}
          options={engineOptions}
        />
        {searchKeys.map((item) => {
          const result = searchTestResult[item.engine];
          const isOpen = openKey === item.engine;
          return (
            <div key={item.engine}>
              <DisclosureRow
                title={item.title}
                status={item.value.trim() ? t('已填', 'Set') : item.emptyStatus}
                open={isOpen}
                onToggle={() => setOpenKey(isOpen ? null : item.engine)}
              />
              {isOpen && (
                <div className="pb-3.5">
                  <div className="flex items-center gap-2">
                    <SecretInput
                      value={item.value}
                      onChange={item.onChange}
                      placeholder={item.placeholder}
                      revealed={item.revealed}
                      onToggleReveal={item.toggleReveal}
                    />
                    <button
                      type="button"
                      disabled={testingSearchEngine !== null || !item.testable}
                      onClick={() => handleTestWebSearch(item.engine)}
                      className="ui-btn fm-pressable !h-10 !px-3.5"
                    >
                      {testingSearchEngine === item.engine
                        ? t('测试中', 'Testing')
                        : t('测试', 'Test')}
                    </button>
                  </div>
                  <div className="mt-2 flex items-center justify-between gap-3">
                    <span
                      className="ui-sub min-w-0 break-words"
                      style={
                        result
                          ? { color: result.ok ? 'var(--success)' : 'var(--danger)' }
                          : undefined
                      }
                    >
                      {result
                        ? result.message
                        : t(`${item.hint}，只存在本机`, `${item.hint}. Stored on this device`)}
                    </span>
                    <a href={item.href} target="_blank" rel="noreferrer" className="ui-link shrink-0">
                      {t('获取 Key', 'Get a key')}
                    </a>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </SettingsGroup>

      <SettingsGroup title={t('分享', 'Sharing')}>
        <div>
          <DisclosureRow
            title="Telegra.ph"
            description={t('署名与访问令牌', 'Author and access token')}
            status={
              hasCustomTelegraphToken
                ? t('自己的令牌', 'Your token')
                : hasAutoTelegraphToken
                  ? t('已自动创建', 'Created for you')
                  : t('自动创建', 'Automatic')
            }
            open={expandTelegraph}
            onToggle={() => setExpandTelegraph((v) => !v)}
          />
          {expandTelegraph && (
            <div className="pb-3.5 space-y-3">
              <label className="block">
                <span className="ui-label">{t('署名', 'Author')}</span>
                <input
                  type="text"
                  maxLength={128}
                  value={settings.telegraph.authorName}
                  onChange={(e) => updateTelegraph({ authorName: e.target.value })}
                  placeholder="Cirrel"
                  className="ui-input"
                />
              </label>
              <label className="block">
                <span className="ui-label">{t('署名链接', 'Author link')}</span>
                <input
                  type="url"
                  maxLength={512}
                  value={settings.telegraph.authorUrl}
                  onChange={(e) => updateTelegraph({ authorUrl: e.target.value })}
                  placeholder="https://t.me/username"
                  className="ui-input"
                />
              </label>
              <div>
                <div className="ui-label">
                  <span>{t('访问令牌', 'Access token')}</span>
                  {settings.telegraph.accessToken.trim() && (
                    <button
                      type="button"
                      onClick={() => updateTelegraph({ accessToken: '', autoCreatedToken: false })}
                      className="ui-link"
                    >
                      {t('清空', 'Clear')}
                    </button>
                  )}
                </div>
                <SecretInput
                  value={settings.telegraph.accessToken}
                  revealed={showTelegraphToken}
                  onToggleReveal={() => setShowTelegraphToken((v) => !v)}
                  onChange={(accessToken) => updateTelegraph({ accessToken, autoCreatedToken: false })}
                  placeholder={t('不填会在首次发布时创建', 'Created on first publish if empty')}
                />
                <p className="ui-sub mt-2">
                  {t(
                    '想在 Telegram 里管理文章和看阅读量，填 @Telegraph 机器人给的令牌。',
                    'To manage pages and views in Telegram, paste the token from the @Telegraph bot.',
                  )}
                </p>
              </div>
            </div>
          )}
        </div>
      </SettingsGroup>
    </>
  );
}
