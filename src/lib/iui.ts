import type {
  IUIChartWidget,
  IUIChecklistWidget,
  IUIMetricsWidget,
  IUIProsConsWidget,
  IUITableWidget,
  IUITabsWidget,
  IUITimelineWidget,
  IUIWidget,
} from '../types';

/**
 * Concise, token-efficient component catalog specification injected into the system prompt
 * when Intelligent UI mode is enabled. Works uniformly across OpenAI, Anthropic & Gemini.
 */
export const INTELLIGENT_UI_SYSTEM_PROMPT = [
  '【Intelligent UI 智能视图规范】',
  '你可以在 Markdown 正文中按需穿插 ```zephyr-ui 代码块，将结构化信息升维为交互式卡片与图表（切忌生搬硬套：简单回答保持纯文字，只有当组件能显著提升可读性时才使用；文字与组件内容不要大段重复）。',
  '格式要求：在 ```zephyr-ui 块内使用 JSONL（每行一个合法且压缩为单行的 JSON 对象，不要包含注释或尾随逗号）。',
  '可用组件目录（仅限以下 7 种 type）：',
  '1. 核心指标卡 metrics：{"type":"metrics","title":"标题","items":[{"label":"指标名","value":"数值","delta":"+12%","trend":"up|down|neutral","note":"简注","cite":3}]}',
  '2. 分视角切换卡 tabs：{"type":"tabs","title":"标题","items":[{"label":"标签名","content":"该视角要点（简洁）","cite":1}]}（适合长文按结论/论据/局限/术语分 tab，减少纵向滚屏）',
  '3. 可筛选对比表 table：{"type":"table","title":"标题","columns":["列1","列2","列3"],"rows":[["a","b","c"]],"highlightCol":1}',
  '4. 时间线/流程步骤 timeline：{"type":"timeline","title":"标题","items":[{"step":"01","title":"阶段标题","detail":"简述","cite":2}]}',
  '5. 正反观点/利弊卡 proscons：{"type":"proscons","title":"标题","prosTitle":"优势","consTitle":"局限","pros":["要点1"],"cons":["要点1"]}',
  '6. 轻量数据图 chart：{"type":"chart","title":"标题","kind":"bar|line","unit":"%","items":[{"label":"项名","value":42,"note":"可选"}]}',
  '7. 交互行动清单 checklist：{"type":"checklist","title":"标题","items":[{"text":"步骤描述","detail":"补充","checked":false,"cite":4}]}',
  '注意：侧边栏宽度约 400px，字段文案保持简短精炼；cite 为可选的网页段落整数编号。',
].join('\n');

export type MessageSegment =
  | { kind: 'markdown'; content: string }
  | {
      kind: 'iui';
      raw: string;
      widgets: IUIWidget[];
      isClosed: boolean;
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
    const cleaned = v.replace(/[,%]/g, '').trim();
    const n = Number(cleaned);
    if (cleaned && Number.isFinite(n)) return n;
  }
  return null;
}

export function validateWidget(raw: unknown): IUIWidget | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const type = typeof obj.type === 'string' ? obj.type.trim().toLowerCase() : '';

  if (type === 'metrics' && Array.isArray(obj.items)) {
    const items = obj.items
      .map((item) => {
        if (!item || typeof item !== 'object') return null;
        const it = item as Record<string, unknown>;
        const label = asOptionalString(it.label);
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
          note: asOptionalString(it.note),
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

  if (type === 'tabs' && Array.isArray(obj.items)) {
    const items = obj.items
      .map((item) => {
        if (!item || typeof item !== 'object') return null;
        const it = item as Record<string, unknown>;
        const label = asOptionalString(it.label);
        const content = asOptionalString(it.content);
        if (!label || !content) return null;
        return {
          label,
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

  if (type === 'table' && Array.isArray(obj.columns) && Array.isArray(obj.rows)) {
    const columns = obj.columns
      .map((c) => (typeof c === 'string' || typeof c === 'number' ? String(c).trim() : ''))
      .filter(Boolean);
    const rows = obj.rows
      .filter((r): r is unknown[] => Array.isArray(r))
      .map((r) =>
        columns.map((_, idx) => {
          const cell = r[idx];
          return cell === undefined || cell === null ? '' : String(cell).trim();
        }),
      )
      .filter((r) => r.some(Boolean));

    if (columns.length === 0 || rows.length === 0) return null;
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

  if (type === 'timeline' && Array.isArray(obj.items)) {
    const items = obj.items
      .map((item) => {
        if (!item || typeof item !== 'object') return null;
        const it = item as Record<string, unknown>;
        const title = asOptionalString(it.title);
        if (!title) return null;
        return {
          step:
            typeof it.step === 'number'
              ? String(it.step)
              : asOptionalString(it.step),
          title,
          detail: asOptionalString(it.detail),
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

  if (type === 'proscons' && (Array.isArray(obj.pros) || Array.isArray(obj.cons))) {
    const pros = Array.isArray(obj.pros)
      ? obj.pros.map((s) => (typeof s === 'string' ? s.trim() : '')).filter(Boolean)
      : [];
    const cons = Array.isArray(obj.cons)
      ? obj.cons.map((s) => (typeof s === 'string' ? s.trim() : '')).filter(Boolean)
      : [];
    if (pros.length === 0 && cons.length === 0) return null;
    const widget: IUIProsConsWidget = {
      type: 'proscons',
      title: asOptionalString(obj.title),
      prosTitle: asOptionalString(obj.prosTitle),
      consTitle: asOptionalString(obj.consTitle),
      pros: pros.slice(0, 8),
      cons: cons.slice(0, 8),
    };
    return widget;
  }

  if (type === 'chart' && Array.isArray(obj.items)) {
    const items = obj.items
      .map((item) => {
        if (!item || typeof item !== 'object') return null;
        const it = item as Record<string, unknown>;
        const label = asOptionalString(it.label);
        const value = asNumber(it.value);
        if (!label || value === null) return null;
        return {
          label,
          value,
          note: asOptionalString(it.note),
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));

    if (items.length === 0) return null;
    const kind = obj.kind === 'line' ? 'line' : 'bar';
    const widget: IUIChartWidget = {
      type: 'chart',
      title: asOptionalString(obj.title),
      kind,
      unit: asOptionalString(obj.unit),
      items: items.slice(0, 12),
    };
    return widget;
  }

  if (type === 'checklist' && Array.isArray(obj.items)) {
    const items = obj.items
      .map((item) => {
        if (typeof item === 'string' && item.trim()) {
          return { text: item.trim(), checked: false };
        }
        if (!item || typeof item !== 'object') return null;
        const it = item as Record<string, unknown>;
        const text = asOptionalString(it.text) || asOptionalString(it.title);
        if (!text) return null;
        return {
          text,
          detail: asOptionalString(it.detail),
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
 * Parse a zephyr-ui block body into validated widgets.
 * Supports streaming JSONL (one JSON per line) as well as pretty-printed JSON objects/arrays.
 */
export function parseIUIWidgets(body: string, isClosed: boolean): IUIWidget[] {
  const widgets: IUIWidget[] = [];
  const trimmed = body.trim();
  if (!trimmed) return widgets;

  // 1) Try line-by-line JSONL first (fast & streaming-friendly)
  const lines = body.split('\n');
  const parseableLines = isClosed ? lines : lines.slice(0, -1);
  let parsedAnyLine = false;

  for (const line of parseableLines) {
    const s = line.trim();
    if (!s || !s.startsWith('{')) continue;
    try {
      const parsed = JSON.parse(s);
      const valid = validateWidget(parsed);
      if (valid) {
        widgets.push(valid);
        parsedAnyLine = true;
      }
    } catch {
      // ignore partial or multi-line JSON; handled below
    }
  }

  // Also check last line if it already looks complete while streaming
  if (!isClosed && lines.length > 0) {
    const last = lines[lines.length - 1].trim();
    if (last.startsWith('{') && last.endsWith('}')) {
      try {
        const parsed = JSON.parse(last);
        const valid = validateWidget(parsed);
        if (valid) {
          widgets.push(valid);
          parsedAnyLine = true;
        }
      } catch {
        // still streaming
      }
    }
  }

  if (parsedAnyLine) return widgets;

  // 2) Fallback: whole block as a single pretty-printed JSON object or array
  if (isClosed || (trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'))) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          const valid = validateWidget(item);
          if (valid) widgets.push(valid);
        }
      } else {
        const valid = validateWidget(parsed);
        if (valid) widgets.push(valid);
      }
    } catch {
      // Malformed JSON: degrade silently so UI never crashes
    }
  }

  return widgets;
}

/**
 * Split raw assistant markdown into interleaved markdown segments and zephyr-ui segments.
 */
export function parseMessageSegments(raw: string): MessageSegment[] {
  const segments: MessageSegment[] = [];
  const fenceStartRegex = /```zephyr-ui[ \t]*\n/g;
  let cursor = 0;

  while (cursor < raw.length) {
    fenceStartRegex.lastIndex = cursor;
    const match = fenceStartRegex.exec(raw);

    if (!match) {
      const remaining = raw.slice(cursor);
      // Hide trailing incomplete ```zephyr-ui opening fence while streaming
      const partialFence = remaining.match(/\n?```(?:z|ze|zep|zeph|zephy|zephyr|zephyr-|zephyr-u|zephyr-ui)[ \t]*$/);
      const cleanRemaining = partialFence
        ? remaining.slice(0, remaining.length - partialFence[0].length)
        : remaining;
      if (cleanRemaining.trim()) {
        segments.push({ kind: 'markdown', content: cleanRemaining });
      }
      break;
    }

    const before = raw.slice(cursor, match.index);
    if (before.trim()) {
      segments.push({ kind: 'markdown', content: before });
    }

    const bodyStart = match.index + match[0].length;
    const closingIdx = raw.indexOf('\n```', bodyStart);

    if (closingIdx === -1) {
      // Unclosed streaming zephyr-ui block
      const body = raw.slice(bodyStart);
      segments.push({
        kind: 'iui',
        raw: body,
        widgets: parseIUIWidgets(body, false),
        isClosed: false,
      });
      break;
    }

    const body = raw.slice(bodyStart, closingIdx);
    segments.push({
      kind: 'iui',
      raw: body,
      widgets: parseIUIWidgets(body, true),
      isClosed: true,
    });

    // Advance past \n``` and optional trailing spaces/newline
    cursor = closingIdx + 4;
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
        (it) => `- **${it.label}**：${it.content}${it.cite ? ` [${it.cite}]` : ''}`,
      );
      return `${header}${lines.join('\n')}`;
    }
    case 'table': {
      const header = widget.title ? `### ${widget.title}\n` : '';
      const cols = `| ${widget.columns.join(' | ')} |`;
      const sep = `| ${widget.columns.map(() => '---').join(' | ')} |`;
      const rows = widget.rows.map((r) => `| ${r.join(' | ')} |`).join('\n');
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
        ? `**${widget.prosTitle || '优势'}**\n${widget.pros.map((p) => `- ${p}`).join('\n')}`
        : '';
      const cons = widget.cons.length
        ? `**${widget.consTitle || '局限'}**\n${widget.cons.map((c) => `- ${c}`).join('\n')}`
        : '';
      return `${header}${[pros, cons].filter(Boolean).join('\n\n')}`;
    }
    case 'chart': {
      const header = widget.title ? `### ${widget.title}\n` : '';
      const u = widget.unit || '';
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

export function messageToCleanMarkdown(raw: string): string {
  const segments = parseMessageSegments(raw);
  return segments
    .map((seg) => {
      if (seg.kind === 'markdown') return seg.content.trim();
      return seg.widgets.map(widgetToMarkdown).join('\n\n');
    })
    .filter(Boolean)
    .join('\n\n');
}
