import type {
  IUIBreakdownSegment,
  IUIBreakdownWidget,
  IUIChartItem,
  IUIChartSeries,
  IUIChartWidget,
  IUIChecklistWidget,
  IUICompareOption,
  IUICompareWidget,
  IUIMetricsWidget,
  IUIProsConsWidget,
  IUISemanticTone,
  IUITableWidget,
  IUITabsWidget,
  IUITimelineWidget,
  IUIWidget,
} from '../types';
import { rt } from './locale';

/**
 * High-signal declarative component catalog specification injected at the end of the system prompt
 * when Intelligent UI mode is enabled. Works uniformly across OpenAI, Anthropic & Gemini.
 */
export const INTELLIGENT_UI_SYSTEM_PROMPT = [
  '【Intelligent UI 智能视图模式：已开启】',
  '你可以将精炼的 Markdown 正文与 ```zephyr-ui 交互组件块自然混排，让读者在 400px 窄屏侧边栏中一眼抓重点并可直接筛选/切换探索。',
  '核心原则：',
  '1. 分工明确、绝不重复：正文负责核心结论与洞察串联，结构化信息（对比、占比、数据、流程、清单、多视角观点）直接放进组件，不要在正文和组件里把相同信息写两遍。',
  '2. 少而精：每次回答按信息结构自然选用 1~2 个最匹配的组件；纯叙事短文或简单追问直接输出干净 Markdown。',
  '3. 交互状态闭环：用户在组件中切换的方案、视角或勾选进度可能会在下一轮追问时随上下文附带给你，请自然承接其当前选择。',
  '4. 格式规范：在 ```zephyr-ui 块内使用单行 JSONL（每行一个完整 JSON 对象，禁止注释和尾随逗号）；文本字段支持 **加粗**、`行内代码` 与 [n] 原文角标，cite 为可选整数段落号。',
  '',
  '场景选型指南（仅限以下 9 种 type）：',
  '- 多方案/产品/套餐/技术选型对比 → compare（窄屏最佳！顶部一键切换方案，支持规格卡+亮点+注意点+全览对比）',
  '- 论坛评论风向/立场占比/资源构成 → breakdown（堆叠占比条，点击色段聚焦对应立场详情）',
  '- 核心数据/参数/结论快览 → metrics（指标卡网格，支持涨跌 delta 与趋势 trend）',
  '- 数值跑分/趋势/占比分布 → chart（支持 bar 柱状 / line 折线 / donut 环形图，及多序列 series 对比）',
  '- 多维度并列拆解/多视角解读 → tabs（分段切换卡，支持内部列表与富文本）',
  '- 步骤教程/发展历程/视频章节 → timeline（纵向时间轴，视频场景 step 填 "mm:ss"）',
  '- 多行结构化明细表 → table（支持搜索筛选与点击列头排序，适合 3~4 列以内的紧凑数据）',
  '- 评测权衡/正反观点 → proscons（双栏利弊对比）',
  '- 操作步骤/待办核对 → checklist（可勾选并自动计算完成进度）',
  '',
  '组件 Schema 速查：',
  '1. compare：{"type":"compare","title":"标题","subtitle":"简述","options":[{"name":"方案名","badge":"推荐","badgeTone":"success","summary":"一句话定位","specs":[{"label":"定价","value":"$20/月"}],"highlights":["核心优势"],"caveat":"注意点","cite":2}]}',
  '2. breakdown：{"type":"breakdown","title":"评论区风向分布","unit":"%","segments":[{"label":"支持","value":62,"tone":"success","detail":"主流观点摘要","cite":12}]}',
  '3. metrics：{"type":"metrics","title":"标题","items":[{"label":"指标名","value":"数值","delta":"+12%","trend":"up|down|neutral","note":"简注","cite":3}]}',
  '4. chart：{"type":"chart","title":"标题","kind":"bar|line|donut","unit":"%","items":[{"label":"项名","value":42,"tone":"accent","note":"简注"}],"series":[{"name":"序列A","values":[42,58],"tone":"accent"}]}',
  '5. tabs：{"type":"tabs","title":"标题","items":[{"label":"视角名","badge":"可选标签","content":"要点内容（支持 **加粗** 与 \\n 换行）","cite":1}]}',
  '6. timeline：{"type":"timeline","title":"标题","items":[{"step":"01","title":"阶段标题","detail":"简述","cite":2}]}',
  '7. table：{"type":"table","title":"标题","columns":["列1","列2","列3"],"rows":[["a","b","c"]],"highlightCol":1}',
  '8. proscons：{"type":"proscons","title":"标题","prosTitle":"优势","consTitle":"局限","pros":["要点1"],"cons":["要点1"]}',
  '9. checklist：{"type":"checklist","title":"标题","items":[{"text":"步骤描述","detail":"补充","checked":false,"cite":4}]}',
  '（语义色 tone 可选：accent | success | warning | danger | neutral）',
  '',
  '高质量输出范例：',
  '```zephyr-ui',
  '{"type":"compare","title":"三种接入方案对比","options":[{"name":"本地 Magpie","badge":"零配置","badgeTone":"success","summary":"自动发现本机网关，适合多模型统一管理","specs":[{"label":"密钥配置","value":"免填"},{"label":"延迟","value":"极低"}],"highlights":["自动同步新启用模型","支持多协议切换"],"caveat":"需先在本机运行 Magpie","cite":2},{"name":"直连官方 API","badge":"最稳定","badgeTone":"accent","summary":"浏览器直接请求模型厂商，无中间层","specs":[{"label":"密钥配置","value":"BYOK"},{"label":"隐私","value":"纯本地"}],"highlights":["支持原生联网搜索","支持 Prompt Caching"],"caveat":"需自行准备对应厂商 Key","cite":5}]}',
  '```',
  '```zephyr-ui',
  '{"type":"breakdown","title":"评论区态度分布","unit":"%","segments":[{"label":"支持收紧","value":60,"tone":"success","detail":"多数人认为反诈与账号安全优先，平台难以区分善意自动化与黑产 [16]","cite":16},{"label":"质疑双标","value":28,"tone":"warning","detail":"部分用户认为大厂一边限制第三方工具、一边推自家 AI 入口 [31]","cite":31},{"label":"实测观望","value":12,"tone":"neutral","detail":"有开发者实测不同平台检测力度存在差异，建议继续观察 [38]","cite":38}]}',
  '```',
].join('\n');

export type MessageSegment =
  | { kind: 'markdown'; content: string }
  | {
      kind: 'iui';
      raw: string;
      widgets: IUIWidget[];
      isClosed: boolean;
      /** True when the last widget in `widgets` was recovered from an incomplete streaming JSON fragment */
      hasPartialTail?: boolean;
    };

function asOptionalString(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim() ? v.trim() : undefined;
}

function asOptionalCite(v: unknown): number | undefined {
  if (typeof v === 'number' && Number.isInteger(v) && v > 0) return v;
  if (typeof v === 'string' && /^\d+$/.test(v.trim())) {
    const n = Number(v.trim());
    return n > 0 ? n : undefined;
  }
  return undefined;
}

function asNumber(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string') {
    const cleaned = v.replace(/[,%$¥€£]/g, '').trim();
    const n = Number(cleaned);
    if (cleaned && Number.isFinite(n)) return n;
  }
  return null;
}

function asTone(v: unknown): IUISemanticTone | undefined {
  if (typeof v !== 'string') return undefined;
  const s = v.trim().toLowerCase();
  if (s === 'accent' || s === 'primary' || s === 'info' || s === 'blue' || s === 'indigo') return 'accent';
  if (s === 'success' || s === 'green' || s === 'positive' || s === 'pro' || s === 'good') return 'success';
  if (s === 'warning' || s === 'amber' || s === 'yellow' || s === 'orange' || s === 'caution') return 'warning';
  if (s === 'danger' || s === 'error' || s === 'red' || s === 'negative' || s === 'con' || s === 'risk') {
    return 'danger';
  }
  if (s === 'neutral' || s === 'secondary' || s === 'muted' || s === 'gray' || s === 'grey') return 'neutral';
  return undefined;
}

function asTextContent(v: unknown): string | undefined {
  if (typeof v === 'string' && v.trim()) return v.trim();
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  if (Array.isArray(v)) {
    const lines = v
      .map((item) => {
        if (typeof item === 'string') return item.trim();
        if (item && typeof item === 'object') {
          const o = item as Record<string, unknown>;
          return asOptionalString(o.text) || asOptionalString(o.content) || asOptionalString(o.title) || '';
        }
        return '';
      })
      .filter(Boolean);
    if (lines.length > 0) return lines.join('\n- ');
  }
  return undefined;
}

function asStringList(v: unknown, max: number): string[] {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  for (const entry of v) {
    if (out.length >= max) break;
    if (typeof entry === 'string' && entry.trim()) {
      out.push(entry.trim());
    } else if (entry && typeof entry === 'object') {
      const rec = entry as Record<string, unknown>;
      const txt =
        asOptionalString(rec.text) ||
        asOptionalString(rec.title) ||
        asOptionalString(rec.content) ||
        asOptionalString(rec.label);
      if (txt) out.push(txt);
    }
  }
  return out;
}

function normalizeWidgetType(rawType: unknown): { type: string; chartKind?: 'bar' | 'line' | 'donut' } {
  const t = typeof rawType === 'string' ? rawType.trim().toLowerCase().replace(/[\s_-]+/g, '') : '';
  if (t === 'metric' || t === 'metrics' || t === 'kpi' || t === 'stats') return { type: 'metrics' };
  if (t === 'tab' || t === 'tabs') return { type: 'tabs' };
  if (t === 'compare' || t === 'comparison' || t === 'options' || t === 'plans') return { type: 'compare' };
  if (t === 'breakdown' || t === 'distribution' || t === 'sentiment' || t === 'ratio' || t === 'share') {
    return { type: 'breakdown' };
  }
  if (t === 'table' || t === 'matrix') return { type: 'table' };
  if (t === 'timeline' || t === 'steps' || t === 'flow' || t === 'process') return { type: 'timeline' };
  if (t === 'proscons' || t === 'procons' || t === 'procon' || t === 'tradeoffs') return { type: 'proscons' };
  if (t === 'chart') return { type: 'chart' };
  if (t === 'bar' || t === 'barchart') return { type: 'chart', chartKind: 'bar' };
  if (t === 'line' || t === 'linechart') return { type: 'chart', chartKind: 'line' };
  if (t === 'pie' || t === 'piechart' || t === 'donut' || t === 'donutchart') {
    return { type: 'chart', chartKind: 'donut' };
  }
  if (t === 'checklist' || t === 'todo' || t === 'tasks' || t === 'actions') return { type: 'checklist' };
  return { type: t };
}

export function validateWidget(raw: unknown): IUIWidget | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const { type, chartKind } = normalizeWidgetType(obj.type);

  // If a "compare" object actually has columns + rows, treat it as a table for backwards compatibility
  if (type === 'compare' && (Array.isArray(obj.columns) || Array.isArray(obj.headers)) && Array.isArray(obj.rows)) {
    return validateWidget({ ...obj, type: 'table' });
  }

  // 1. Compare (interactive multi-option selector + overview matrix)
  const compareOptionsRaw = Array.isArray(obj.options)
    ? obj.options
    : Array.isArray(obj.plans)
      ? obj.plans
      : Array.isArray(obj.items)
        ? obj.items
        : null;

  if (type === 'compare' && compareOptionsRaw) {
    const options: IUICompareOption[] = [];
    for (const entry of compareOptionsRaw) {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
      const it = entry as Record<string, unknown>;
      const name =
        asOptionalString(it.name) ||
        asOptionalString(it.label) ||
        asOptionalString(it.title);
      if (!name) continue;

      const specs: Array<{ label: string; value: string }> = [];
      const rawSpecs = it.specs ?? it.attributes ?? it.metrics ?? it.fields;
      if (Array.isArray(rawSpecs)) {
        for (const s of rawSpecs) {
          if (!s || typeof s !== 'object') continue;
          const sr = s as Record<string, unknown>;
          const label = asOptionalString(sr.label) || asOptionalString(sr.name) || asOptionalString(sr.key);
          const value =
            typeof sr.value === 'number'
              ? String(sr.value)
              : asOptionalString(sr.value) || asOptionalString(sr.text);
          if (label && value) specs.push({ label, value });
        }
      } else if (rawSpecs && typeof rawSpecs === 'object' && !Array.isArray(rawSpecs)) {
        for (const [k, v] of Object.entries(rawSpecs as Record<string, unknown>)) {
          const val = typeof v === 'number' ? String(v) : asOptionalString(v);
          if (k.trim() && val) specs.push({ label: k.trim(), value: val });
        }
      }

      const highlights = asStringList(it.highlights ?? it.pros ?? it.points ?? it.features, 6);
      const summary = asOptionalString(it.summary) || asOptionalString(it.description) || asOptionalString(it.subtitle);
      const caveat = asOptionalString(it.caveat) || asOptionalString(it.cons) || asOptionalString(it.note) || asOptionalString(it.warning);

      // Guard against empty half-streamed option with only a name and no content yet
      if (!summary && specs.length === 0 && highlights.length === 0 && !caveat) continue;

      options.push({
        name,
        badge: asOptionalString(it.badge) || asOptionalString(it.tag),
        badgeTone: asTone(it.badgeTone ?? it.tone ?? it.color),
        summary,
        specs: specs.slice(0, 8),
        highlights: highlights.length > 0 ? highlights : undefined,
        caveat,
        cite: asOptionalCite(it.cite),
      });
    }

    if (options.length === 0) return null;
    const widget: IUICompareWidget = {
      type: 'compare',
      title: asOptionalString(obj.title),
      subtitle: asOptionalString(obj.subtitle),
      options: options.slice(0, 6),
    };
    return widget;
  }

  // 2. Breakdown (proportional stacked bar + clickable stance/category focus)
  const breakdownRaw = Array.isArray(obj.segments)
    ? obj.segments
    : Array.isArray(obj.items)
      ? obj.items
      : Array.isArray(obj.stances)
        ? obj.stances
        : null;

  if (type === 'breakdown' && breakdownRaw) {
    const segments: IUIBreakdownSegment[] = [];
    for (const entry of breakdownRaw) {
      if (!entry || typeof entry !== 'object') continue;
      const it = entry as Record<string, unknown>;
      const label =
        asOptionalString(it.label) ||
        asOptionalString(it.name) ||
        asOptionalString(it.title);
      const value = asNumber(it.value ?? it.percent ?? it.share ?? it.count);
      if (!label || value === null || value < 0) continue;
      segments.push({
        label,
        value,
        tone: asTone(it.tone ?? it.color),
        detail: asOptionalString(it.detail) || asOptionalString(it.note) || asOptionalString(it.description) || asOptionalString(it.summary),
        cite: asOptionalCite(it.cite),
      });
    }

    if (segments.length === 0) return null;
    const widget: IUIBreakdownWidget = {
      type: 'breakdown',
      title: asOptionalString(obj.title),
      subtitle: asOptionalString(obj.subtitle),
      unit: asOptionalString(obj.unit),
      segments: segments.slice(0, 8),
    };
    return widget;
  }

  // 3. Metrics
  const metricsItems = Array.isArray(obj.items)
    ? obj.items
    : Array.isArray(obj.data)
      ? obj.data
      : Array.isArray(obj.metrics)
        ? obj.metrics
        : null;

  if (type === 'metrics' && metricsItems) {
    const items = metricsItems
      .map((item) => {
        if (!item || typeof item !== 'object') return null;
        const it = item as Record<string, unknown>;
        const label =
          asOptionalString(it.label) ||
          asOptionalString(it.name) ||
          asOptionalString(it.title);
        const value =
          typeof it.value === 'number'
            ? String(it.value)
            : asOptionalString(it.value);
        if (!label || !value) return null;
        const trend: 'up' | 'down' | 'neutral' | undefined =
          it.trend === 'up' || it.trend === 'down' || it.trend === 'neutral'
            ? it.trend
            : undefined;
        return {
          label,
          value,
          delta: asOptionalString(it.delta),
          trend,
          note: asOptionalString(it.note) || asOptionalString(it.detail) || asOptionalString(it.description),
          cite: asOptionalCite(it.cite),
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));

    if (items.length === 0) return null;
    const widget: IUIMetricsWidget = {
      type: 'metrics',
      title: asOptionalString(obj.title),
      items: items.slice(0, 8),
    };
    return widget;
  }

  // 4. Tabs
  const tabsItems = Array.isArray(obj.items)
    ? obj.items
    : Array.isArray(obj.tabs)
      ? obj.tabs
      : null;

  if (type === 'tabs' && tabsItems) {
    const items = tabsItems
      .map((item) => {
        if (!item || typeof item !== 'object') return null;
        const it = item as Record<string, unknown>;
        const label =
          asOptionalString(it.label) ||
          asOptionalString(it.title) ||
          asOptionalString(it.name);
        const content =
          asTextContent(it.content) ||
          asTextContent(it.body) ||
          asTextContent(it.text) ||
          asTextContent(it.detail) ||
          asTextContent(it.points);
        if (!label || !content) return null;
        return {
          label,
          badge: asOptionalString(it.badge) || asOptionalString(it.tag),
          content,
          cite: asOptionalCite(it.cite),
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));

    if (items.length === 0) return null;
    const widget: IUITabsWidget = {
      type: 'tabs',
      title: asOptionalString(obj.title),
      items: items.slice(0, 6),
    };
    return widget;
  }

  // 5. Table
  const rawColumns = Array.isArray(obj.columns)
    ? obj.columns
    : Array.isArray(obj.headers)
      ? obj.headers
      : null;

  if (type === 'table' && rawColumns && Array.isArray(obj.rows)) {
    // The header above the row names is often blank; dropping it would shift every column
    const columns = rawColumns.map((c) =>
      typeof c === 'string' || typeof c === 'number' ? String(c).trim() : '',
    );
    const rows = obj.rows
      .map((r) => {
        if (Array.isArray(r)) {
          return columns.map((_, idx) => {
            const cell = r[idx];
            return cell === undefined || cell === null ? '' : String(cell).trim();
          });
        }
        if (r && typeof r === 'object') {
          const rec = r as Record<string, unknown>;
          return columns.map((col) => {
            const cell = rec[col];
            return cell === undefined || cell === null ? '' : String(cell).trim();
          });
        }
        return null;
      })
      .filter((r): r is string[] => Array.isArray(r) && r.some(Boolean));

    if (!columns.some(Boolean) || rows.length === 0) return null;
    const highlightCol =
      typeof obj.highlightCol === 'number' &&
      obj.highlightCol >= 0 &&
      obj.highlightCol < columns.length
        ? obj.highlightCol
        : undefined;
    const widget: IUITableWidget = {
      type: 'table',
      title: asOptionalString(obj.title),
      columns,
      rows: rows.slice(0, 24),
      highlightCol,
    };
    return widget;
  }

  // 6. Timeline
  const timelineItems = Array.isArray(obj.items)
    ? obj.items
    : Array.isArray(obj.steps)
      ? obj.steps
      : Array.isArray(obj.events)
        ? obj.events
        : null;

  if (type === 'timeline' && timelineItems) {
    const items = timelineItems
      .map((item) => {
        if (typeof item === 'string' && item.trim()) {
          return { title: item.trim() };
        }
        if (!item || typeof item !== 'object') return null;
        const it = item as Record<string, unknown>;
        const title =
          asOptionalString(it.title) ||
          asOptionalString(it.label) ||
          asOptionalString(it.name) ||
          asOptionalString(it.text);
        if (!title) return null;
        return {
          step:
            typeof it.step === 'number'
              ? String(it.step)
              : asOptionalString(it.step) || asOptionalString(it.time) || asOptionalString(it.date),
          title,
          detail:
            asOptionalString(it.detail) ||
            asOptionalString(it.description) ||
            asOptionalString(it.content),
          cite: asOptionalCite(it.cite),
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));

    if (items.length === 0) return null;
    const widget: IUITimelineWidget = {
      type: 'timeline',
      title: asOptionalString(obj.title),
      items: items.slice(0, 12),
    };
    return widget;
  }

  // 7. Pros & Cons
  if (type === 'proscons' && (Array.isArray(obj.pros) || Array.isArray(obj.cons))) {
    const pros = asStringList(obj.pros, 8);
    const cons = asStringList(obj.cons, 8);
    if (pros.length === 0 && cons.length === 0) return null;
    const widget: IUIProsConsWidget = {
      type: 'proscons',
      title: asOptionalString(obj.title),
      prosTitle: asOptionalString(obj.prosTitle),
      consTitle: asOptionalString(obj.consTitle),
      pros,
      cons,
    };
    return widget;
  }

  // 8. Chart (bar / line / donut + optional multi-series)
  const chartItemsRaw = Array.isArray(obj.items)
    ? obj.items
    : Array.isArray(obj.data)
      ? obj.data
      : Array.isArray(obj.labels)
        ? obj.labels
        : null;

  if (type === 'chart' && chartItemsRaw) {
    // Pre-parse optional multi-series first so items with label-only entries remain valid
    let series: IUIChartSeries[] | undefined;
    if (Array.isArray(obj.series) && obj.series.length > 0) {
      const parsedSeries: IUIChartSeries[] = [];
      for (const s of obj.series) {
        if (!s || typeof s !== 'object') continue;
        const sr = s as Record<string, unknown>;
        const name = asOptionalString(sr.name) || asOptionalString(sr.label);
        if (!name || !Array.isArray(sr.values)) continue;
        const values = sr.values.slice(0, 12).map(asNumber);
        if (values.some((v) => v !== null)) {
          parsedSeries.push({
            name,
            values,
            tone: asTone(sr.tone ?? sr.color),
          });
        }
      }
      if (parsedSeries.length > 0) {
        series = parsedSeries.slice(0, 4);
      }
    }

    const items: IUIChartItem[] = [];
    for (let idx = 0; idx < chartItemsRaw.length; idx++) {
      const item = chartItemsRaw[idx];
      if (typeof item === 'string' && item.trim() && series) {
        items.push({
          label: item.trim(),
          value: series[0].values[idx] ?? 0,
        });
        continue;
      }
      if (!item || typeof item !== 'object') continue;
      const it = item as Record<string, unknown>;
      const label =
        asOptionalString(it.label) ||
        asOptionalString(it.name) ||
        asOptionalString(it.title) ||
        // Series values go by position, so the entry has to stay
        (series ? String(idx + 1) : undefined);
      const rawValue = asNumber(it.value);
      const value = rawValue !== null ? rawValue : series ? (series[0].values[idx] ?? 0) : null;
      if (!label || value === null) continue;
      items.push({
        label,
        value,
        note: asOptionalString(it.note) || asOptionalString(it.detail),
        tone: asTone(it.tone ?? it.color),
      });
    }

    if (items.length === 0) return null;

    const rawKind = typeof obj.kind === 'string' ? obj.kind.trim().toLowerCase() : '';
    const kind: 'bar' | 'line' | 'donut' =
      rawKind === 'line' || chartKind === 'line'
        ? 'line'
        : rawKind === 'donut' || rawKind === 'pie' || chartKind === 'donut'
          ? 'donut'
          : 'bar';

    const clampedItems = items.slice(0, 12);
    const widget: IUIChartWidget = {
      type: 'chart',
      title: asOptionalString(obj.title),
      kind,
      unit: asOptionalString(obj.unit),
      items: clampedItems,
      ...(series
        ? {
            series: series.map((s) => ({
              ...s,
              values: s.values.slice(0, clampedItems.length),
            })),
          }
        : {}),
    };
    return widget;
  }

  // 9. Checklist
  const checklistItems = Array.isArray(obj.items)
    ? obj.items
    : Array.isArray(obj.tasks)
      ? obj.tasks
      : Array.isArray(obj.steps)
        ? obj.steps
        : null;

  if (type === 'checklist' && checklistItems) {
    const items = checklistItems
      .map((item) => {
        if (typeof item === 'string' && item.trim()) {
          return { text: item.trim(), checked: false };
        }
        if (!item || typeof item !== 'object') return null;
        const it = item as Record<string, unknown>;
        const text =
          asOptionalString(it.text) ||
          asOptionalString(it.title) ||
          asOptionalString(it.label) ||
          asOptionalString(it.name);
        if (!text) return null;
        return {
          text,
          detail: asOptionalString(it.detail) || asOptionalString(it.description),
          checked: Boolean(it.checked),
          cite: asOptionalCite(it.cite),
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));

    if (items.length === 0) return null;
    const widget: IUIChecklistWidget = {
      type: 'checklist',
      title: asOptionalString(obj.title),
      items: items.slice(0, 12),
    };
    return widget;
  }

  return null;
}

/**
 * Strip JS-style line comments outside string literals and trailing commas before } or ].
 */
function sanitizeJsonFragment(input: string): string {
  let out = '';
  let inString = false;
  let escaped = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (inString) {
      out += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }

    if (ch === '/' && input[i + 1] === '/') {
      while (i < input.length && input[i] !== '\n') i++;
      if (i < input.length) out += '\n';
      continue;
    }

    out += ch;
  }

  return out.replace(/,\s*([}\]])/g, '$1');
}

function tryParseJson(raw: string): unknown | undefined {
  try {
    return JSON.parse(raw);
  } catch {
    try {
      return JSON.parse(sanitizeJsonFragment(raw));
    } catch {
      return undefined;
    }
  }
}

/**
 * Attempt to auto-close a truncated/in-flight JSON object while streaming
 * so widgets progressively render completed items instead of waiting for the entire block to close.
 */
function tryParsePartialJsonObject(fragment: string): unknown | undefined {
  const startIdx = fragment.indexOf('{');
  if (startIdx === -1) return undefined;
  const raw = fragment.slice(startIdx).trimEnd();
  if (raw.length < 18) return undefined;

  const stack: Array<'{' | '['> = [];
  let inString = false;
  let escaped = false;
  let lastSafeCutoff = -1;

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
        lastSafeCutoff = i + 1;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === '{' || ch === '[') {
      stack.push(ch);
    } else if (ch === '}' || ch === ']') {
      if (stack.length > 0) {
        stack.pop();
        lastSafeCutoff = i + 1;
      }
    } else if (ch === ',') {
      lastSafeCutoff = i;
    }
  }

  if (stack.length === 0) {
    return tryParseJson(raw);
  }

  // Build candidate repaired strings from most complete to conservatively truncated
  const candidates: string[] = [];

  const closeStack = (prefix: string): string => {
    const sStack: Array<'{' | '['> = [];
    let sInStr = false;
    let sEsc = false;
    for (let i = 0; i < prefix.length; i++) {
      const c = prefix[i];
      if (sInStr) {
        if (sEsc) sEsc = false;
        else if (c === '\\') sEsc = true;
        else if (c === '"') sInStr = false;
        continue;
      }
      if (c === '"') sInStr = true;
      else if (c === '{' || c === '[') sStack.push(c);
      else if (c === '}' || c === ']') {
        if (sStack.length > 0) sStack.pop();
      }
    }
    let body = prefix;
    if (sInStr) {
      if (sEsc) body = body.slice(0, -1);
      body += '"';
    }
    // A number or literal can arrive in pieces: `4.`, `1e`, `-`, `tru`
    if (!sInStr) {
      body = body
        .replace(/(\d)(?:\.|\.?\d*[eE][+-]?)$/, '$1')
        .replace(/([:,[]\s*)(?:-|t|tr|tru|f|fa|fal|fals|n|nu|nul)$/, '$1');
    }
    // Strip trailing dangling colon / incomplete key-value separator / trailing comma
    body = body.replace(/,\s*"[^"]*"\s*:\s*$/, '');
    body = body.replace(/\{\s*"[^"]*"\s*:\s*$/, '{');
    body = body.replace(/,\s*"[^"]*"\s*$/, '');
    body = body.replace(/[:,]\s*$/, '');
    // Re-evaluate closing brackets after cleanup
    const finalStack: Array<'{' | '['> = [];
    let fInStr = false;
    let fEsc = false;
    for (let i = 0; i < body.length; i++) {
      const c = body[i];
      if (fInStr) {
        if (fEsc) fEsc = false;
        else if (c === '\\') fEsc = true;
        else if (c === '"') fInStr = false;
        continue;
      }
      if (c === '"') fInStr = true;
      else if (c === '{' || c === '[') finalStack.push(c);
      else if (c === '}' || c === ']') {
        if (finalStack.length > 0) finalStack.pop();
      }
    }
    let closing = '';
    for (let i = finalStack.length - 1; i >= 0; i--) {
      closing += finalStack[i] === '{' ? '}' : ']';
    }
    return body + closing;
  };

  candidates.push(closeStack(raw));
  if (lastSafeCutoff > 12 && lastSafeCutoff < raw.length) {
    candidates.push(closeStack(raw.slice(0, lastSafeCutoff)));
  }
  // Also try rolling back to the last completed `}` or `]` inside arrays/objects
  const lastCompletedObj = Math.max(raw.lastIndexOf('}'), raw.lastIndexOf(']'));
  if (lastCompletedObj > 12 && lastCompletedObj + 1 < raw.length) {
    candidates.push(closeStack(raw.slice(0, lastCompletedObj + 1)));
  }

  for (const cand of candidates) {
    const parsed = tryParseJson(cand);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed;
    }
  }
  return undefined;
}

/**
 * Extract top-level balanced JSON object substrings `{ ... }` plus any trailing unclosed `{ ...` tail.
 */
function extractBalancedObjectsWithTail(input: string): { complete: string[]; tail: string } {
  const complete: string[] = [];
  let inString = false;
  let escaped = false;
  let depth = 0;
  let start = -1;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      continue;
    }

    if (ch === '{') {
      if (depth === 0) start = i;
      depth++;
    } else if (ch === '}') {
      if (depth > 0) {
        depth--;
        if (depth === 0 && start !== -1) {
          complete.push(input.slice(start, i + 1));
          start = -1;
        }
      }
    }
  }

  const tail = depth > 0 && start !== -1 ? input.slice(start) : '';
  return { complete, tail };
}

/**
 * Parse a zephyr-ui block body into validated widgets.
 * Supports streaming JSONL, multi-line pretty-printed objects, JSON arrays,
 * AND progressive partial-JSON recovery while streaming.
 */
export function parseIUIWidgets(
  body: string,
  isClosed: boolean,
): { widgets: IUIWidget[]; hasPartialTail: boolean } {
  const widgets: IUIWidget[] = [];
  const trimmed = body.trim();
  if (!trimmed) return { widgets, hasPartialTail: false };

  // 1) Try line-by-line JSONL first (fast & streaming-friendly)
  const lines = body.split(/\r?\n/);
  const parseableLines = isClosed ? lines : lines.slice(0, -1);
  let parsedAnyLine = false;

  for (const line of parseableLines) {
    const s = line.trim();
    if (!s || !s.startsWith('{')) continue;
    const parsed = tryParseJson(s);
    const valid = validateWidget(parsed);
    if (valid) {
      widgets.push(valid);
      parsedAnyLine = true;
    }
  }

  // Handle last line while streaming: complete OR partial-JSON progressive recovery
  if (!isClosed && lines.length > 0) {
    const last = lines[lines.length - 1].trim();
    if (last.startsWith('{')) {
      if (last.endsWith('}')) {
        const parsed = tryParseJson(last);
        const valid = validateWidget(parsed);
        if (valid) {
          widgets.push(valid);
          return { widgets, hasPartialTail: false };
        }
      }
      const partialParsed = tryParsePartialJsonObject(last);
      const partialValid = validateWidget(partialParsed);
      if (partialValid) {
        widgets.push(partialValid);
        return { widgets, hasPartialTail: true };
      }
    }
  }

  if (parsedAnyLine) return { widgets, hasPartialTail: false };

  // 2) Fallback: whole block as a single pretty-printed JSON object or array
  if (
    isClosed ||
    (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
    (trimmed.startsWith('[') && trimmed.endsWith(']'))
  ) {
    const parsed = tryParseJson(trimmed);
    if (Array.isArray(parsed)) {
      for (const item of parsed) {
        const valid = validateWidget(item);
        if (valid) widgets.push(valid);
      }
      if (widgets.length > 0) return { widgets, hasPartialTail: false };
    } else if (parsed !== undefined) {
      const valid = validateWidget(parsed);
      if (valid) {
        widgets.push(valid);
        return { widgets, hasPartialTail: false };
      }
    }
  }

  // 3) Fallback: multiple pretty-printed top-level JSON objects + trailing incomplete object
  const { complete, tail } = extractBalancedObjectsWithTail(trimmed);
  for (const frag of complete) {
    const parsed = tryParseJson(frag);
    const valid = validateWidget(parsed);
    if (valid) widgets.push(valid);
  }

  if (!isClosed && tail) {
    const partialParsed = tryParsePartialJsonObject(tail);
    const partialValid = validateWidget(partialParsed);
    if (partialValid) {
      widgets.push(partialValid);
      return { widgets, hasPartialTail: true };
    }
  }

  return { widgets, hasPartialTail: false };
}

/**
 * Check if a generic ```json / ```jsonl block consists strictly of Zephyr UI widget payloads.
 * Regular API/code JSON examples return [] so they stay as syntax-highlighted code blocks.
 */
function tryPromoteJsonFenceToWidgets(body: string): IUIWidget[] {
  const trimmed = body.trim();
  if (!trimmed) return [];

  const parsedWhole = tryParseJson(trimmed);
  if (parsedWhole !== undefined) {
    if (Array.isArray(parsedWhole)) {
      if (parsedWhole.length === 0) return [];
      const converted = parsedWhole.map(validateWidget);
      return converted.every((w): w is IUIWidget => Boolean(w)) ? converted : [];
    }
    const single = validateWidget(parsedWhole);
    return single ? [single] : [];
  }

  const { complete } = extractBalancedObjectsWithTail(trimmed);
  if (complete.length === 0) return [];
  const converted = complete.map((frag) => validateWidget(tryParseJson(frag)));
  return converted.every((w): w is IUIWidget => Boolean(w)) ? converted : [];
}

/**
 * Split raw assistant markdown into interleaved markdown segments and zephyr-ui segments.
 */
export function parseMessageSegments(raw: string): MessageSegment[] {
  const segments: MessageSegment[] = [];
  // Match ```zephyr-ui (or zephyr_ui / zephyrui / optional json suffix / ~~~ fence) and ```json(l)
  const fenceStartRegex = /^[ \t]*(`{3,}|~{3,})[ \t]*(zephyr[-_]?ui(?:[ \t]+json[l]?)?|json[l]?)[ \t]*\r?\n/gim;
  let cursor = 0;

  while (cursor < raw.length) {
    fenceStartRegex.lastIndex = cursor;
    const match = fenceStartRegex.exec(raw);

    if (!match) {
      const remaining = raw.slice(cursor);
      // Hide trailing incomplete ```zephyr-ui opening fence while streaming
      const partialFence = remaining.match(
        /(?:\r?\n)?[ \t]*(?:`{3,}|~{3,})[ \t]*(?:z|ze|zep|zeph|zephy|zephyr|zephyr[-_]|zephyr[-_]u|zephyr[-_]ui)[ \t]*$/i,
      );
      const cleanRemaining = partialFence
        ? remaining.slice(0, remaining.length - partialFence[0].length)
        : remaining;
      if (cleanRemaining.trim()) {
        const prev = segments[segments.length - 1];
        if (prev && prev.kind === 'markdown') {
          prev.content += `\n${cleanRemaining}`;
        } else {
          segments.push({ kind: 'markdown', content: cleanRemaining });
        }
      }
      break;
    }

    const fenceChars = match[1];
    const fenceChar = fenceChars[0];
    const langTag = match[2].toLowerCase();
    const isExplicitZephyr = langTag.startsWith('zephyr');
    const fenceLineStart = match.index;
    const bodyStart = match.index + match[0].length;

    // Locate matching closing fence (on its own line, or inline at end of line for explicit zephyr-ui)
    const closeLineRegex = new RegExp(`\\r?\\n[ \\t]*${fenceChar}{${fenceChars.length},}[ \\t]*(?=\\r?\\n|$)`);
    const rest = raw.slice(bodyStart);
    const closeMatch = closeLineRegex.exec(rest);

    let closingStart = closeMatch ? bodyStart + closeMatch.index : -1;
    let afterClosing = closeMatch ? bodyStart + closeMatch.index + closeMatch[0].length : -1;

    if (closingStart === -1 && isExplicitZephyr) {
      // Tolerate missing newline before closing ``` (e.g. {"type":"tabs",...}```)
      const inlineClose = rest.match(new RegExp(`${fenceChar}{${fenceChars.length},}[ \\t]*(?=\\r?\\n|$)`));
      if (inlineClose && inlineClose.index !== undefined) {
        closingStart = bodyStart + inlineClose.index;
        afterClosing = closingStart + inlineClose[0].length;
      }
    }

    // For generic ```json / ```jsonl blocks, only promote once closed AND strictly valid widgets
    if (!isExplicitZephyr) {
      if (closingStart === -1) {
        // Still streaming a regular json fence: keep as markdown so code blocks never flicker
        const remaining = raw.slice(cursor);
        if (remaining.trim()) {
          segments.push({ kind: 'markdown', content: remaining });
        }
        break;
      }

      const body = raw.slice(bodyStart, closingStart);
      const promoted = tryPromoteJsonFenceToWidgets(body);
      if (promoted.length === 0) {
        // Regular JSON code snippet — keep intact in markdown
        let nextCursor = afterClosing;
        if (raw[nextCursor] === '\r') nextCursor += 1;
        if (raw[nextCursor] === '\n') nextCursor += 1;
        const mdSlice = raw.slice(cursor, nextCursor);
        if (mdSlice.trim()) {
          const prev = segments[segments.length - 1];
          if (prev && prev.kind === 'markdown') {
            prev.content += mdSlice;
          } else {
            segments.push({ kind: 'markdown', content: mdSlice });
          }
        }
        cursor = nextCursor;
        continue;
      }

      const before = raw.slice(cursor, fenceLineStart);
      if (before.trim()) {
        const prev = segments[segments.length - 1];
        if (prev && prev.kind === 'markdown') {
          prev.content += `\n${before}`;
        } else {
          segments.push({ kind: 'markdown', content: before });
        }
      }

      segments.push({
        kind: 'iui',
        raw: body,
        widgets: promoted,
        isClosed: true,
        hasPartialTail: false,
      });

      cursor = afterClosing;
      if (raw[cursor] === '\r') cursor += 1;
      if (raw[cursor] === '\n') cursor += 1;
      continue;
    }

    const before = raw.slice(cursor, fenceLineStart);
    if (before.trim()) {
      const prev = segments[segments.length - 1];
      if (prev && prev.kind === 'markdown') {
        prev.content += `\n${before}`;
      } else {
        segments.push({ kind: 'markdown', content: before });
      }
    }

    if (closingStart === -1) {
      // Unclosed streaming zephyr-ui block with progressive partial recovery
      const body = raw.slice(bodyStart);
      const { widgets, hasPartialTail } = parseIUIWidgets(body, false);
      segments.push({
        kind: 'iui',
        raw: body,
        widgets,
        isClosed: false,
        hasPartialTail,
      });
      break;
    }

    const body = raw.slice(bodyStart, closingStart);
    const { widgets } = parseIUIWidgets(body, true);
    segments.push({
      kind: 'iui',
      raw: body,
      widgets,
      isClosed: true,
      hasPartialTail: false,
    });

    cursor = afterClosing;
    if (raw[cursor] === '\r') cursor += 1;
    if (raw[cursor] === '\n') cursor += 1;
  }

  return segments;
}

export function hasIntelligentUIBlocks(segments: MessageSegment[]): boolean {
  return segments.some((s) => s.kind === 'iui' && s.widgets.length > 0);
}

function widgetToMarkdown(widget: IUIWidget): string {
  switch (widget.type) {
    case 'compare': {
      const header = widget.title ? `### ${widget.title}\n` : '';
      const sub = widget.subtitle ? `${widget.subtitle}\n\n` : '';
      const blocks = widget.options.map((opt) => {
        const badge = opt.badge ? ` (${opt.badge})` : '';
        const cite = opt.cite ? ` [${opt.cite}]` : '';
        const lines: string[] = [`#### ${opt.name}${badge}${cite}`];
        if (opt.summary) lines.push(opt.summary);
        if (opt.specs.length > 0) {
          lines.push(opt.specs.map((s) => `- **${s.label}**：${s.value}`).join('\n'));
        }
        if (opt.highlights && opt.highlights.length > 0) {
          lines.push(opt.highlights.map((h) => `- ${h}`).join('\n'));
        }
        if (opt.caveat) {
          lines.push(`- **${rt('注意', 'Note')}**：${opt.caveat}`);
        }
        return lines.join('\n');
      });
      return `${header}${sub}${blocks.join('\n\n')}`;
    }
    case 'breakdown': {
      const header = widget.title ? `### ${widget.title}\n` : '';
      const sub = widget.subtitle ? `${widget.subtitle}\n\n` : '';
      const u = widget.unit || '';
      const lines = widget.segments.map(
        (seg) =>
          `- **${seg.label} (${seg.value}${u})**${seg.detail ? `：${seg.detail}` : ''}${seg.cite ? ` [${seg.cite}]` : ''}`,
      );
      return `${header}${sub}${lines.join('\n')}`;
    }
    case 'metrics': {
      const header = widget.title ? `### ${widget.title}\n` : '';
      const lines = widget.items.map(
        (it) =>
          `- **${it.label}**：${it.value}${it.delta ? ` (${it.delta})` : ''}${it.note ? ` — ${it.note}` : ''}${it.cite ? ` [${it.cite}]` : ''}`,
      );
      return `${header}${lines.join('\n')}`;
    }
    case 'tabs': {
      const header = widget.title ? `### ${widget.title}\n` : '';
      const lines = widget.items.map(
        (it) =>
          `- **${it.label}${it.badge ? ` · ${it.badge}` : ''}**：${it.content}${it.cite ? ` [${it.cite}]` : ''}`,
      );
      return `${header}${lines.join('\n')}`;
    }
    case 'table': {
      const header = widget.title ? `### ${widget.title}\n` : '';
      const cell = (v: string) => String(v).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
      const cols = `| ${widget.columns.map(cell).join(' | ')} |`;
      const sep = `| ${widget.columns.map(() => '---').join(' | ')} |`;
      const rows = widget.rows.map((r) => `| ${r.map(cell).join(' | ')} |`).join('\n');
      return `${header}${cols}\n${sep}\n${rows}`;
    }
    case 'timeline': {
      const header = widget.title ? `### ${widget.title}\n` : '';
      const lines = widget.items.map(
        (it, i) =>
          `${i + 1}. **${it.title}**${it.detail ? `：${it.detail}` : ''}${it.cite ? ` [${it.cite}]` : ''}`,
      );
      return `${header}${lines.join('\n')}`;
    }
    case 'proscons': {
      const header = widget.title ? `### ${widget.title}\n` : '';
      const pros = widget.pros.length
        ? `**${widget.prosTitle || rt('优势', 'Pros')}**\n${widget.pros.map((p) => `- ${p}`).join('\n')}`
        : '';
      const cons = widget.cons.length
        ? `**${widget.consTitle || rt('局限', 'Cons')}**\n${widget.cons.map((c) => `- ${c}`).join('\n')}`
        : '';
      return `${header}${[pros, cons].filter(Boolean).join('\n\n')}`;
    }
    case 'chart': {
      const header = widget.title ? `### ${widget.title}\n` : '';
      const u = widget.unit || '';
      if (widget.series && widget.series.length > 0) {
        const cols = `| ${rt('项目', 'Item')} | ${widget.series.map((s) => s.name).join(' | ')} |`;
        const sep = `| --- | ${widget.series.map(() => '---').join(' | ')} |`;
        const rows = widget.items
          .map(
            (it, idx) =>
              `| ${it.label} | ${widget.series!.map((s) => `${s.values[idx] ?? ''}${u}`).join(' | ')} |`,
          )
          .join('\n');
        return `${header}${cols}\n${sep}\n${rows}`;
      }
      const lines = widget.items.map(
        (it) => `- ${it.label}：${it.value}${u}${it.note ? ` (${it.note})` : ''}`,
      );
      return `${header}${lines.join('\n')}`;
    }
    case 'checklist': {
      const header = widget.title ? `### ${widget.title}\n` : '';
      const lines = widget.items.map(
        (it) =>
          `- [${it.checked ? 'x' : ' '}] ${it.text}${it.detail ? ` — ${it.detail}` : ''}${it.cite ? ` [${it.cite}]` : ''}`,
      );
      return `${header}${lines.join('\n')}`;
    }
  }
}

export function segmentsToCleanMarkdown(segments: MessageSegment[]): string {
  return segments
    .map((seg) => {
      if (seg.kind === 'markdown') return seg.content.trim();
      // Unparseable block: keep the raw payload instead of silently dropping model output
      if (seg.widgets.length === 0) return seg.raw.trim() ? `\`\`\`json\n${seg.raw.trim()}\n\`\`\`` : '';
      return seg.widgets.map(widgetToMarkdown).join('\n\n');
    })
    .filter(Boolean)
    .join('\n\n');
}
