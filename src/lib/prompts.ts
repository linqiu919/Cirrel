import { BUILTIN_PROMPTS } from './defaults';
import { formatTimestamp } from './extractors/common';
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
    if (page.contentType === 'discussion') {
      const opParas = page.paragraphs.filter((p) => p.role !== 'comment');
      const commentParas = page.paragraphs.filter((p) => p.role === 'comment');
      const blocks: string[] = [];

      if (opParas.length > 0) {
        blocks.push(
          [
            '【主帖 / 楼主内容】',
            ...opParas.map((p) =>
              p.author ? `[${p.index}] (楼主 @${p.author}) ${p.text}` : `[${p.index}] ${p.text}`,
            ),
          ].join('\n\n'),
        );
      }

      if (commentParas.length > 0) {
        blocks.push(
          [
            `【用户评论 / 社区回复（共 ${commentParas.length} 条）】`,
            ...commentParas.map((p) =>
              p.author ? `[${p.index}] (评论 @${p.author}) ${p.text}` : `[${p.index}] (评论) ${p.text}`,
            ),
          ].join('\n\n'),
        );
      }

      return blocks.join('\n\n');
    }

    return page.paragraphs
      .map((p) =>
        typeof p.startTime === 'number'
          ? `[${p.index}] [${formatTimestamp(p.startTime)}] ${p.text}`
          : `[${p.index}] ${p.text}`,
      )
      .join('\n\n');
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
  webSearchEnabled = false,
): string {
  const sections: string[] = [
    baseSystemPrompt.trim(),
    `目标输出语言：${language}。`,
  ];

  const hasText = Boolean(page && !page.restricted && page.content.trim());
  const hasPageImages = Boolean(page && !page.restricted && page.images && page.images.length > 0);

  if (page && includePageContent && !page.restricted && (hasText || hasPageImages)) {
    const isVideo = page.contentType === 'video' && Boolean(page.video);

    if (isVideo && page.video) {
      const sourceLabelMap = {
        manual: '人工字幕（CC）',
        ai: '平台 AI 字幕',
        auto: '自动生成字幕（ASR）',
        description: '仅视频简介与元信息（暂无字幕）',
        none: '暂无字幕',
      } as const;

      const metaLines = [
        `视频平台：${page.video.platform === 'bilibili' ? 'Bilibili' : 'YouTube'}`,
        `视频标题：${page.title}`,
        `视频链接：${page.url}`,
        page.video.author ? `UP主/频道：${page.video.author}` : '',
        page.video.durationSec ? `视频时长：${formatTimestamp(page.video.durationSec)}` : '',
        page.video.partLabel ? `当前分P：${page.video.partLabel}` : '',
        `文本来源：${sourceLabelMap[page.video.subtitleSource]}${page.video.subtitleLang ? ` (${page.video.subtitleLang})` : ''}`,
        page.truncated ? '说明：视频字幕较长，以下内容已按上限截断。' : '',
      ].filter(Boolean);

      sections.push(
        [
          '视频内容处理规则：',
          '- 以下正文来自视频字幕（可能偏口语化或含少量语音识别误差），请结合语境自动顺滑并按主题/章节逻辑提炼核心观点。',
          '- 每段已标注段落角标 [n] 与时间戳 [mm:ss]；归纳具体片段时优先保留角标 [n] 或时间戳 [mm:ss]，用户点击后可直接跳转对应视频画面。',
          '- 若使用 Intelligent UI 的 timeline 组件梳理视频章节，请将每个节点的 step 字段设为对应起点时间戳（如 "01:20"）。',
          '',
          '--- 当前观看视频上下文 ---',
          ...metaLines,
          '',
          formatNumberedPageContent(page),
          '--- 视频上下文结束 ---',
        ].join('\n'),
      );
    } else if (page.contentType === 'discussion' && page.discussion) {
      const metaLines = [
        `页面类型：论坛 / 社区讨论帖${page.discussion.platform ? `（${page.discussion.platform}）` : ''}`,
        `讨论标题：${page.title}`,
        `页面链接：${page.url}`,
        page.discussion.opAuthor ? `发帖人 / 楼主：@${page.discussion.opAuthor}` : '',
        `内容构成：主帖 ${page.discussion.opParagraphCount} 段 + 用户评论 ${page.discussion.commentCount} 条`,
        page.truncated ? '说明：讨论较长，部分靠后评论已按上限截断。' : '',
      ].filter(Boolean);

      sections.push(
        [
          '论坛/讨论帖总结规则：',
          '- 下文已明确区分「主帖 / 楼主内容」与「用户评论 / 社区回复」，请严格区分主帖观点与评论区反馈，切勿混为一谈，并忽略无关的站务公告或水贴。',
          '- 总结时除提炼主帖核心内容外，必须单独增加「#### 评论区观点与风向」板块：',
          '  1. 先用一句话概括评论区整体风向与情绪倾向（例如：普遍认同/支持、持怀疑/观望态度、实测打脸/纠偏、担忧风险、意见明显分化等）；',
          '  2. 按立场或高频话题归纳代表性评论内容（含实测反馈、补充方案、质疑理由或不同观点），并在句末标注对应评论的段落角标 [n] 以便点击跳转核对；',
          '  3. 若评论区对主帖内容存在关键补充、辟谣或反转，请重点突出标明。',
          '- 若启用了 Intelligent UI，可优先结合 `proscons`（正反观点/支持与质疑）或 `tabs`（按立场/主题切换查看评论要点）直观呈现评论风向。',
          ...(hasPageImages
            ? [
                '- 若用户消息中随附了帖子核心图片/截图，请务必结合图片中的文字、数据与界面细节一并分析。',
              ]
            : []),
          '',
          '--- 当前浏览讨论帖上下文 ---',
          ...metaLines,
          '',
          formatNumberedPageContent(page),
          '--- 讨论帖上下文结束 ---',
        ].join('\n'),
      );
    } else {
      const metaLines = [
        `网页标题：${page.title}`,
        `网页链接：${page.url}`,
        page.byline ? `作者/来源：${page.byline}` : '',
        page.truncated ? '说明：原网页较长，以下正文已按上限截断。' : '',
      ].filter(Boolean);

      sections.push(
        [
          '补充规则：若网页中包含用户评论或社区回复，请明确区分原文内容与评论区的核心反馈及观点方向。',
          ...(hasPageImages
            ? [
                '多模态图片说明：若用户消息中随附了当前网页的核心图片/截图，请务必结合图片中的文字、图表、界面细节与网页正文一起完成完整总结与回答。',
              ]
            : []),
          '',
          '--- 当前浏览网页上下文 ---',
          ...metaLines,
          '',
          hasText
            ? formatNumberedPageContent(page)
            : '（该网页正文以图片为主，几乎无纯文字，请直接阅读随附的图片内容进行总结与分析。）',
          '--- 网页上下文结束 ---',
        ].join('\n'),
      );
    }
  }

  // Allow web search & fact-checking beyond the page when web search is active
  if (webSearchEnabled) {
    sections.push(
      [
        '联网搜索与事实核查规则：',
        '- 总结当前网页本身时，以当前网页正文为准，并用 [1]、[2] 标注原网页段落出处。',
        '- 当用户的提问涉及核查真伪、验证数据/传言、补充背景资料或查询最新进展（超出当前网页内容范围）时，请主动调用联网搜索能力或结合提供的实时联网检索结果作答，不要因「原文未提及」而拒绝核查。',
        '- 引用外部联网来源时，请用 Markdown 链接（如 [来源名](URL)）明确标注出处，不要与原网页 [n] 段落编号混用，并客观说明外部证据与当前网页说法是否一致。',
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
