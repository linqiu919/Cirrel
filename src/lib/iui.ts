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
import { rt } from './locale';

/**
 * Concise, token-efficient component catalog specification injected at the end of the system prompt
 * when Intelligent UI mode is enabled. Works uniformly across OpenAI, Anthropic & Gemini.
 */
export const INTELLIGENT_UI_SYSTEM_PROMPT = [
  '【Intelligent UI 智能视图模式：已开启】',
  '可将 Markdown 与 ```zephyr-ui 交互组件块混排输出。组件只用于本身就有结构的信息：多方案/参数对比、步骤流程、数值数据、正反观点、多维度并列要点。普通文章总结、叙述性内容与简单问答请直接写连贯的 Markdown，不要为了使用组件而拆散内容；一次回答最多 1~2 个组件，且组件与 Markdown 正文不要重复同样的内容。',
  '场景选型建议：',
  '- 任意长文/要点拆解 → tabs（按维度分标签）或 metrics（核心结论/参数卡）',
  '- 教程/API 调用/流程 → timeline 或 checklist',
  '- 多方案/参数对比 → table；评测/权衡 → proscons；数值分布/趋势 → chart',
  '格式要求：在 ```zephyr-ui 块内使用 JSONL（每行一个单行合法 JSON 对象，禁止注释和尾随逗号；字段保持精炼适配 400px 侧边栏；cite 为可选网页段落整数编号）。',
  '可用组件目录（仅限以下 7 种 type）：',
  '1. 核心指标/参数卡 metrics：{"type":"metrics","title":"标题","items":[{"label":"指标名","value":"数值","delta":"+12%","trend":"up|down|neutral","note":"简注","cite":3}]}',
  '2. 分视角切换卡 tabs：{"type":"tabs","title":"标题","items":[{"label":"标签名","content":"该视角要点（简洁）","cite":1}]}',
  '3. 可筛选对比表 table：{"type":"table","title":"标题","columns":["列1","列2","列3"],"rows":[["a","b","c"]],"highlightCol":1}',
  '4. 时间线/流程步骤 timeline：{"type":"timeline","title":"标题","items":[{"step":"01","title":"阶段标题","detail":"简述","cite":2}]}',
  '5. 正反观点/利弊卡 proscons：{"type":"proscons","title":"标题","prosTitle":"优势","consTitle":"局限","pros":["要点1"],"cons":["要点1"]}',
  '6. 轻量数据图 chart：{"type":"chart","title":"标题","kind":"bar|line","unit":"%","items":[{"label":"项名","value":42,"note":"可选"}]}',
  '7. 交互行动清单 checklist：{"type":"checklist","title":"标题","items":[{"text":"步骤描述","detail":"补充","checked":false,"cite":4}]}',
  '输出示例（仅在适合时）：',
  '```zephyr-ui',
  '{"type":"tabs","title":"核心要点","items":[{"label":"核心机制","content":"简要说明关键机制","cite":2},{"label":"落地建议","content":"简要说明实践要点","cite":5}]}',
  '```',
  '再次强调：组件是可选的增强，只有信息天然适合表格/流程/数据/对比呈现时才使用；拿不准时用纯 Markdown。',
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
    if (lines.length > 0) return lines.join('；');
  }
  return undefined;
}

function normalizeWidgetType(rawType: unknown): { type: string; chartKind?: 'bar' | 'line' } {
  const t = typeof rawType === 'string' ? rawType.trim().toLowerCase().replace(/[\s_-]+/g, '') : '';
  if (t === 'metric' || t === 'metrics' || t === 'kpi' || t === 'stats') return { type: 'metrics' };
  if (t === 'tab' || t === 'tabs') return { type: 'tabs' };
  if (t === 'table' || t === 'comparison' || t === 'compare') return { type: 'table' };
  if (t === 'timeline' || t === 'steps' || t === 'flow' || t === 'process') return { type: 'timeline' };
  if (t === 'proscons' || t === 'procons' || t === 'procon' || t === 'tradeoffs') return { type: 'proscons' };
  if (t === 'chart') return { type: 'chart' };
  if (t === 'bar' || t === 'barchart') return { type: 'chart', chartKind: 'bar' };
  if (t === 'line' || t === 'linechart') return { type: 'chart', chartKind: 'line' };
  if (t === 'checklist' || t === 'todo' || t === 'tasks' || t === 'actions') return { type: 'checklist' };
  return { type: t };
}

export function validateWidget(raw: unknown): IUIWidget | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const { type, chartKind } = normalizeWidgetType(obj.type);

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

  const rawColumns = Array.isArray(obj.columns)
    ? obj.columns
    : Array.isArray(obj.headers)
      ? obj.headers
      : null;

  if (type === 'table' && rawColumns && Array.isArray(obj.rows)) {
    const columns = rawColumns
      .map((c) => (typeof c === 'string' || typeof c === 'number' ? String(c).trim() : ''))
      .filter(Boolean);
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

  if (type === 'proscons' && (Array.isArray(obj.pros) || Array.isArray(obj.cons))) {
    const extractPoint = (entry: unknown): string => {
      if (typeof entry === 'string') return entry.trim();
      if (entry && typeof entry === 'object') {
        const rec = entry as Record<string, unknown>;
        return (
          asOptionalString(rec.text) ||
          asOptionalString(rec.title) ||
          asOptionalString(rec.content) ||
          ''
        );
      }
      return '';
    };
    const pros = Array.isArray(obj.pros) ? obj.pros.map(extractPoint).filter(Boolean) : [];
    const cons = Array.isArray(obj.cons) ? obj.cons.map(extractPoint).filter(Boolean) : [];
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

  const chartItems = Array.isArray(obj.items)
    ? obj.items
    : Array.isArray(obj.data)
      ? obj.data
      : null;

  if (type === 'chart' && chartItems) {
    const items = chartItems
      .map((item) => {
        if (!item || typeof item !== 'object') return null;
        const it = item as Record<string, unknown>;
        const label =
          asOptionalString(it.label) ||
          asOptionalString(it.name) ||
          asOptionalString(it.title);
        const value = asNumber(it.value);
        if (!label || value === null) return null;
        return {
          label,
          value,
          note: asOptionalString(it.note) || asOptionalString(it.detail),
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));

    if (items.length === 0) return null;
    const kind = obj.kind === 'line' || chartKind === 'line' ? 'line' : 'bar';
    const widget: IUIChartWidget = {
      type: 'chart',
      title: asOptionalString(obj.title),
      kind,
      unit: asOptionalString(obj.unit),
      items: items.slice(0, 12),
    };
    return widget;
  }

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
 * Extract top-level balanced JSON object substrings `{ ... }` (supports multiple pretty-printed objects).
 */
function extractBalancedObjects(input: string): string[] {
  const results: string[] = [];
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
          results.push(input.slice(start, i + 1));
          start = -1;
        }
      }
    }
  }

  return results;
}

/**
 * Parse a zephyr-ui block body into validated widgets.
 * Supports streaming JSONL, multi-line pretty-printed objects, and JSON arrays with light syntax tolerance.
 */
export function parseIUIWidgets(body: string, isClosed: boolean): IUIWidget[] {
  const widgets: IUIWidget[] = [];
  const trimmed = body.trim();
  if (!trimmed) return widgets;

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

  // Also check last line if it already looks complete while streaming
  if (!isClosed && lines.length > 0) {
    const last = lines[lines.length - 1].trim();
    if (last.startsWith('{') && last.endsWith('}')) {
      const parsed = tryParseJson(last);
      const valid = validateWidget(parsed);
      if (valid) {
        widgets.push(valid);
        parsedAnyLine = true;
      }
    }
  }

  if (parsedAnyLine) return widgets;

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
      if (widgets.length > 0) return widgets;
    } else if (parsed !== undefined) {
      const valid = validateWidget(parsed);
      if (valid) {
        widgets.push(valid);
        return widgets;
      }
    }
  }

  // 3) Fallback: multiple pretty-printed top-level JSON objects in one block
  const fragments = extractBalancedObjects(trimmed);
  for (const frag of fragments) {
    const parsed = tryParseJson(frag);
    const valid = validateWidget(parsed);
    if (valid) widgets.push(valid);
  }

  return widgets;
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

  const fragments = extractBalancedObjects(trimmed);
  if (fragments.length === 0) return [];
  const converted = fragments.map((frag) => validateWidget(tryParseJson(frag)));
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

    const body = raw.slice(bodyStart, closingStart);
    segments.push({
      kind: 'iui',
      raw: body,
      widgets: parseIUIWidgets(body, true),
      isClosed: true,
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

