import { BUILTIN_PROMPTS } from './defaults';
import { INTELLIGENT_UI_SYSTEM_PROMPT } from './iui';
import type { PageContext, PromptTemplate } from '../types';

export function getAllPrompts(customPrompts: PromptTemplate[]): PromptTemplate[] {
  const custom = [...customPrompts]
    .map((p) => ({ ...p, isBuiltin: false }))
    .sort((a, b) => a.order - b.order);
  return [...BUILTIN_PROMPTS, ...custom];
}

export function normalizeSlashCommand(input?: string): string | undefined {
  if (!input) return undefined;
  const cleaned = input
    .trim()
    .replace(/^\/+/, '')
    .replace(/\s+/g, '-')
    .toLowerCase();
  return cleaned || undefined;
}

export function formatNumberedPageContent(page: PageContext): string {
  if (page.paragraphs.length > 0) {
    return page.paragraphs.map((p) => `[${p.index}] ${p.text}`).join('\n\n');
  }
  return page.content;
}

export function renderPromptTemplate(
  template: PromptTemplate,
  page: PageContext | null,
  language: string,
): { prompt: string; embeddedContent: boolean } {
  const title = page?.title || '当前页面';
  const url = page?.url || '';
  const numberedContent = page ? formatNumberedPageContent(page) : '';
  const hasContentVar = template.content.includes('{{content}}');

  const rendered = template.content
    .replace(/\{\{\s*title\s*\}\}/g, title)
    .replace(/\{\{\s*url\s*\}\}/g, url)
    .replace(/\{\{\s*language\s*\}\}/g, language)
    .replace(/\{\{\s*content\s*\}\}/g, numberedContent);

  return {
    prompt: rendered.trim(),
    embeddedContent: hasContentVar,
  };
}

export function buildSystemPromptWithContext(
  baseSystemPrompt: string,
  page: PageContext | null,
  language: string,
  includePageContent: boolean,
  intelligentUIEnabled = false,
): string {
  const sections: string[] = [
    baseSystemPrompt.trim(),
    `目标输出语言：${language}。`,
  ];

  if (page && includePageContent && !page.restricted && page.content.trim()) {
    const metaLines = [
      `网页标题：${page.title}`,
      `网页链接：${page.url}`,
      page.byline ? `作者/来源：${page.byline}` : '',
      page.truncated ? '说明：原网页较长，以下正文已按上限截断。' : '',
    ].filter(Boolean);

    sections.push(
      [
        '--- 当前浏览网页上下文 ---',
        ...metaLines,
        '',
        formatNumberedPageContent(page),
        '--- 网页上下文结束 ---',
      ].join('\n'),
    );
  }

  // Place Intelligent UI spec AFTER webpage context so long pages don't bury the schema (recency anchor)
  if (intelligentUIEnabled) {
    sections.push(INTELLIGENT_UI_SYSTEM_PROMPT);
  }

  return sections.join('\n\n');
}

/**
 * Extract trailing <!--followups:["...","..."]--> block from assistant output
 * and strip any partial trailing HTML comment while streaming.
 */
export function extractFollowUps(raw: string): { cleanText: string; followUps: string[] } {
  const completeMatch = raw.match(/<!--\s*followups\s*:\s*(\[[\s\S]*?\])\s*-->\s*$/);
  if (completeMatch) {
    let followUps: string[] = [];
    try {
      const parsed = JSON.parse(completeMatch[1]);
      if (Array.isArray(parsed)) {
        followUps = parsed
          .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
          .map((item) => item.trim())
          .slice(0, 4);
      }
    } catch {
      followUps = [];
    }
    return {
      cleanText: raw.slice(0, completeMatch.index).trimEnd(),
      followUps,
    };
  }

  // Hide an incomplete trailing <!--followups:... comment while streaming
  const partialIndex = raw.lastIndexOf('<!--');
  if (partialIndex !== -1 && raw.slice(partialIndex).startsWith('<!--') && !raw.slice(partialIndex).includes('-->')) {
    const tail = raw.slice(partialIndex);
    if ('<!--followups:'.startsWith(tail) || tail.startsWith('<!--followups') || tail.startsWith('<!-- followups')) {
      return {
        cleanText: raw.slice(0, partialIndex).trimEnd(),
        followUps: [],
      };
    }
  }

  return { cleanText: raw, followUps: [] };
}

export function exportCustomPromptsJson(prompts: PromptTemplate[]): string {
  const clean = prompts.map(({ id, name, slashCommand, description, content, overrideSystem, pinned, order }) => ({
    id,
    name,
    slashCommand,
    description,
    content,
    overrideSystem,
    pinned,
    order,
  }));
  return JSON.stringify({ version: 1, app: 'zephyr', prompts: clean }, null, 2);
}

export function parseImportedPromptsJson(raw: string): PromptTemplate[] {
  const parsed = JSON.parse(raw);
  const list = Array.isArray(parsed) ? parsed : parsed?.prompts;
  if (!Array.isArray(list)) {
    throw new Error('JSON 格式无效：缺少 prompts 数组');
  }
  return list
    .filter((item) => item && typeof item.name === 'string' && typeof item.content === 'string')
    .map((item, idx) => ({
      id: typeof item.id === 'string' && item.id && !item.id.startsWith('builtin-')
        ? item.id
        : `custom-${Date.now()}-${idx}`,
      name: item.name.trim(),
      slashCommand: normalizeSlashCommand(item.slashCommand),
      description: typeof item.description === 'string' ? item.description.trim() : '',
      content: item.content,
      overrideSystem: typeof item.overrideSystem === 'string' && item.overrideSystem.trim()
        ? item.overrideSystem.trim()
        : undefined,
      isBuiltin: false,
      pinned: Boolean(item.pinned),
      order: typeof item.order === 'number' ? item.order : idx,
    }));
}
