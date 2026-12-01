import type { DiscussionMeta, PageParagraph } from '../../types';

export interface DiscussionExtractResult {
  title: string;
  siteName: string;
  byline?: string;
  content: string;
  paragraphs: PageParagraph[];
  charCount: number;
  truncated: boolean;
  contentType: 'discussion';
  discussion: DiscussionMeta;
}

interface RawDiscussionItem {
  role: 'op' | 'comment';
  author?: string;
  element: Element;
  text: string;
  tag: string;
}

const NOISE_COMMENT_PATTERN =
  /^(回复|引用|赞|点赞|感谢|举报|编辑|删除|分享|收藏|置顶|展开|收起|reply|quote|like|share|report|edit|delete|\d+\s*(楼|小时前|分钟前|天前|个月前|年前|h|m|d|ago))$/i;

function normalizeText(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function isVisible(el: Element): boolean {
  const htmlEl = el as HTMLElement;
  if (htmlEl.hidden) return false;
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
    return false;
  }
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

/**
 * Extract clean text from a post/comment body while stripping quoted blocks
 * (so replies quoting the OP do not get misattributed as the commenter's own words).
 */
function extractCleanBodyText(el: Element, stripQuotes: boolean): string {
  if (!stripQuotes) {
    return normalizeText(el.textContent || '');
  }
  const clone = el.cloneNode(true) as Element;
  clone
    .querySelectorAll(
      'aside.quote, .quote, .quoted-content, .lightbox-wrapper .meta, .cooked-selection-barrier, script, style, noscript',
    )
    .forEach((n) => n.remove());
  return normalizeText(clone.textContent || '');
}

function collectOpBlocks(
  root: Element,
  author: string | undefined,
): RawDiscussionItem[] {
  const blockNodes = Array.from(root.querySelectorAll('h1, h2, h3, h4, p, li, blockquote, pre'));
  const items: RawDiscussionItem[] = [];
  const seen = new Set<string>();

  for (const el of blockNodes) {
    if (!isVisible(el)) continue;
    if (el.closest('aside.quote, nav, header, footer, [aria-hidden="true"]')) continue;
    if (el.tagName === 'LI' && el.querySelector('p, blockquote, pre')) continue;

    const text = normalizeText(el.textContent || '');
    const isHeading = /^H[1-4]$/.test(el.tagName);
    if (!text || (!isHeading && text.length < 8) || (isHeading && text.length < 2)) continue;
    if (seen.has(text)) continue;
    seen.add(text);

    items.push({
      role: 'op',
      author,
      element: el,
      text,
      tag: el.tagName.toLowerCase(),
    });
  }

  // Fallback to whole root container if OP uses plain divs/text nodes without <p>
  if (items.length === 0 && isVisible(root)) {
    const whole = extractCleanBodyText(root, false);
    if (whole.length >= 6) {
      items.push({
        role: 'op',
        author,
        element: root,
        text: whole,
        tag: 'div',
      });
    }
  }

  return items;
}

function extractCommentItem(
  bodyEl: Element,
  author: string | undefined,
  stripQuotes = true,
): RawDiscussionItem | null {
  if (!isVisible(bodyEl)) return null;
  let text = extractCleanBodyText(bodyEl, stripQuotes);
  if (!text || text.length < 4 || NOISE_COMMENT_PATTERN.test(text)) {
    return null;
  }
  if (text.length > 1400) {
    text = `${text.slice(0, 1400).trimEnd()}…`;
  }
  return {
    role: 'comment',
    author: author ? normalizeText(author).slice(0, 40) : undefined,
    element: bodyEl,
    text,
    tag: 'div',
  };
}

function cleanTitle(raw: string): string {
  return normalizeText(raw) || document.title || '未命名讨论';
}

// 1. Discourse (linux.do, meta.discourse.org, community.openai.com, etc.)
function tryExtractDiscourse(): {
  platform: string;
  title: string;
  opAuthor?: string;
  items: RawDiscussionItem[];
} | null {
  const postNodes = Array.from(document.querySelectorAll('.topic-post'));
  if (postNodes.length < 2) return null;

  const titleEl = document.querySelector('#topic-title h1, .fancy-title, h1.topic-title');
  const title = cleanTitle(titleEl?.textContent || document.title);
  const items: RawDiscussionItem[] = [];
  let opAuthor: string | undefined;

  postNodes.forEach((postEl, idx) => {
    const cooked = postEl.querySelector('.cooked');
    if (!cooked || !isVisible(cooked)) return;

    const articleEl = postEl.querySelector('article[data-post-id], article[id^="post_"]');
    const postIdMatch = articleEl?.id?.match(/^post_(\d+)$/);
    const postNumber = postIdMatch ? Number(postIdMatch[1]) : null;
    const isOp = postNumber !== null ? postNumber === 1 : idx === 0;
    const isTopicOwner = postEl.classList.contains('topic-owner');

    const author =
      normalizeText(
        postEl.querySelector('.topic-meta-data .names .username a, .topic-meta-data .names a, .names .first a')
          ?.textContent || '',
      ) || undefined;

    if (isOp) {
      if (!opAuthor && author) opAuthor = author;
      items.push(...collectOpBlocks(cooked, author));
    } else {
      const labelAuthor =
        author && isTopicOwner ? `${author} (楼主)` : author;
      const item = extractCommentItem(cooked, labelAuthor, true);
      if (item) items.push(item);
    }
  });

  const commentCount = items.filter((i) => i.role === 'comment').length;
  if (commentCount === 0) return null;

  return { platform: 'Discourse', title, opAuthor, items };
}

// 2. V2EX
function tryExtractV2EX(): {
  platform: string;
  title: string;
  opAuthor?: string;
  items: RawDiscussionItem[];
} | null {
  const host = window.location.hostname.toLowerCase();
  if (!host.includes('v2ex.com') && !document.querySelector('#Main .topic_content')) {
    return null;
  }

  const replyCells = Array.from(document.querySelectorAll('#Main .cell[id^="r_"]'));
  if (replyCells.length === 0) return null;

  const title = cleanTitle(document.querySelector('#Main .header h1')?.textContent || document.title);
  const opAuthor =
    normalizeText(document.querySelector('#Main .header small.gray a')?.textContent || '') ||
    undefined;

  const items: RawDiscussionItem[] = [];
  const opContent = document.querySelector('#Main .topic_content');
  if (opContent) {
    items.push(...collectOpBlocks(opContent, opAuthor));
  }
  document.querySelectorAll('#Main .subtle .topic_content').forEach((subtle) => {
    items.push(...collectOpBlocks(subtle, opAuthor));
  });

  for (const cell of replyCells) {
    const body = cell.querySelector('.reply_content');
    if (!body) continue;
    const author =
      normalizeText(cell.querySelector('strong a.dark')?.textContent || '') || undefined;
    const item = extractCommentItem(body, author, false);
    if (item) items.push(item);
  }

  if (items.filter((i) => i.role === 'comment').length === 0) return null;
  return { platform: 'V2EX', title, opAuthor, items };
}

// 3. GitHub Issues / Discussions / Pull Requests
function tryExtractGitHubDiscussion(): {
  platform: string;
  title: string;
  opAuthor?: string;
  items: RawDiscussionItem[];
} | null {
  const host = window.location.hostname.toLowerCase();
  if (host !== 'github.com') return null;
  if (!/\/(issues|discussions|pull)\/\d+/.test(window.location.pathname)) return null;

  const commentBodies = Array.from(
    document.querySelectorAll(
      '.js-comment-container .comment-body, [data-testid="issue-body-viewer"] .markdown-body, [data-testid="comment-viewer-outer-box"] .markdown-body, .timeline-comment .comment-body',
    ),
  ).filter((el) => isVisible(el));

  if (commentBodies.length < 2) return null;

  // Deduplicate nested matches
  const uniqueBodies = commentBodies.filter(
    (el, idx) => !commentBodies.some((other, oIdx) => oIdx !== idx && other.contains(el)),
  );
  if (uniqueBodies.length < 2) return null;

  const title = cleanTitle(
    document.querySelector('h1 bdi, .js-issue-title, [data-testid="issue-title"]')?.textContent ||
      document.title,
  );

  const items: RawDiscussionItem[] = [];
  let opAuthor: string | undefined;

  uniqueBodies.forEach((body, idx) => {
    const container =
      body.closest('.js-comment-container, .timeline-comment, [data-testid="comment-viewer-outer-box"], [data-testid="issue-body-viewer"]') ||
      body.parentElement;
    const author =
      normalizeText(
        container?.querySelector('a.author, [data-testid="issue-body-header-author"], [data-testid="avatar-link"]')?.textContent ||
          '',
      ) || undefined;

    if (idx === 0) {
      opAuthor = author;
      items.push(...collectOpBlocks(body, author));
    } else {
      const item = extractCommentItem(body, author, true);
      if (item) items.push(item);
    }
  });

  if (items.filter((i) => i.role === 'comment').length === 0) return null;
  return { platform: 'GitHub', title, opAuthor, items };
}

// 4. Reddit (Shreddit & Old Reddit)
function tryExtractReddit(): {
  platform: string;
  title: string;
  opAuthor?: string;
  items: RawDiscussionItem[];
} | null {
  const host = window.location.hostname.toLowerCase();
  if (!host.includes('reddit.com')) return null;

  const shredditComments = Array.from(document.querySelectorAll('shreddit-comment'));
  const oldComments =
    shredditComments.length === 0
      ? Array.from(document.querySelectorAll('.comment .entry .usertext-body .md'))
      : [];

  if (shredditComments.length === 0 && oldComments.length === 0) return null;

  const postEl = document.querySelector('shreddit-post');
  const title = cleanTitle(
    postEl?.getAttribute('post-title') ||
      document.querySelector('h1')?.textContent ||
      document.title,
  );
  const opAuthor =
    postEl?.getAttribute('author') ||
    normalizeText(document.querySelector('.top-matter .author')?.textContent || '') ||
    undefined;

  const items: RawDiscussionItem[] = [];
  const opBody =
    document.querySelector('shreddit-post [slot="text-body"], [id$="-post-rtjson-content"]') ||
    document.querySelector('.expando .usertext-body .md');
  if (opBody) {
    items.push(...collectOpBlocks(opBody, opAuthor));
  }

  if (shredditComments.length > 0) {
    for (const node of shredditComments) {
      const body = node.querySelector('[slot="comment"]');
      if (!body) continue;
      const author = node.getAttribute('author') || undefined;
      const item = extractCommentItem(body, author, false);
      if (item) items.push(item);
    }
  } else {
    for (const body of oldComments) {
      const entry = body.closest('.entry');
      const author =
        normalizeText(entry?.querySelector('.author')?.textContent || '') || undefined;
      const item = extractCommentItem(body, author, false);
      if (item) items.push(item);
    }
  }

  if (items.filter((i) => i.role === 'comment').length === 0) return null;
  return { platform: 'Reddit', title, opAuthor, items };
}

// 5. Hacker News
function tryExtractHackerNews(): {
  platform: string;
  title: string;
  opAuthor?: string;
  items: RawDiscussionItem[];
} | null {
  if (window.location.hostname.toLowerCase() !== 'news.ycombinator.com') return null;
  const commentRows = Array.from(document.querySelectorAll('tr.athing.comtr'));
  if (commentRows.length === 0) return null;

  const title = cleanTitle(
    document.querySelector('.fatitem .titleline a')?.textContent || document.title,
  );
  const opAuthor =
    normalizeText(document.querySelector('.fatitem .hnuser')?.textContent || '') || undefined;

  const items: RawDiscussionItem[] = [];
  const topText = document.querySelector('.fatitem .toptext');
  if (topText) {
    items.push(...collectOpBlocks(topText, opAuthor));
  } else {
    const titleEl = document.querySelector('.fatitem .titleline');
    if (titleEl && isVisible(titleEl)) {
      items.push({
        role: 'op',
        author: opAuthor,
        element: titleEl,
        text: cleanTitle(titleEl.textContent || ''),
        tag: 'h1',
      });
    }
  }

  for (const row of commentRows) {
    const body = row.querySelector('.commtext');
    if (!body) continue;
    const author = normalizeText(row.querySelector('.hnuser')?.textContent || '') || undefined;
    const item = extractCommentItem(body, author, false);
    if (item) items.push(item);
  }

  if (items.filter((i) => i.role === 'comment').length === 0) return null;
  return { platform: 'Hacker News', title, opAuthor, items };
}

// 6. Stack Overflow / Stack Exchange
function tryExtractStackExchange(): {
  platform: string;
  title: string;
  opAuthor?: string;
  items: RawDiscussionItem[];
} | null {
  const questionBody = document.querySelector('#question .js-post-body');
  const answerNodes = Array.from(document.querySelectorAll('#answers .answer'));
  if (!questionBody || answerNodes.length === 0) return null;

  const title = cleanTitle(
    document.querySelector('#question-header h1')?.textContent || document.title,
  );
  const items: RawDiscussionItem[] = [...collectOpBlocks(questionBody, undefined)];

  for (const ans of answerNodes) {
    const body = ans.querySelector('.js-post-body');
    if (!body) continue;
    const votes = normalizeText(ans.querySelector('.js-vote-count')?.textContent || '');
    const accepted = Boolean(ans.querySelector('.js-accepted-answer-indicator:not(.d-none)'));
    const label = [accepted ? '已采纳' : '', votes ? `${votes}票` : ''].filter(Boolean).join(' · ') || undefined;
    const item = extractCommentItem(body, label, false);
    if (item) items.push(item);
  }

  if (items.filter((i) => i.role === 'comment').length === 0) return null;
  return { platform: 'Q&A', title, items };
}

// 7. Generic forum / comment thread heuristic (NodeSeek, Zhihu, blogs with comment lists, etc.)
function tryExtractGenericDiscussion(): {
  platform?: string;
  title: string;
  opAuthor?: string;
  items: RawDiscussionItem[];
} | null {
  const commentSelectors = [
    '.comments-list .comment-content',
    '.comment-list .comment-body',
    '.comment-list .comment-content',
    '[data-testid="comment-content"]',
    '.post-comment .post-content',
    '.reply-list .reply-content',
    '.List-item .RichContent-inner',
  ];

  let commentBodies: Element[] = [];
  for (const sel of commentSelectors) {
    const matched = Array.from(document.querySelectorAll(sel)).filter((el) => isVisible(el));
    if (matched.length >= 2) {
      commentBodies = matched;
      break;
    }
  }
  if (commentBodies.length < 2) return null;

  const title = cleanTitle(document.querySelector('h1')?.textContent || document.title);
  const items: RawDiscussionItem[] = [];

  const mainRoot =
    document.querySelector(
      '.topic-content, .post-content, .article-content, .QuestionRichText, article, main',
    ) || null;
  if (mainRoot && !commentBodies.some((c) => c === mainRoot || c.contains(mainRoot))) {
    const opBlocks = collectOpBlocks(mainRoot, undefined).filter(
      (b) => !commentBodies.some((c) => c.contains(b.element)),
    );
    items.push(...opBlocks);
  }

  for (const body of commentBodies) {
    const item = extractCommentItem(body, undefined, true);
    if (item) items.push(item);
  }

  if (items.filter((i) => i.role === 'comment').length < 2) return null;
  return { title, items };
}

/**
 * Detect and extract structured forum/discussion threads separating OP content from user comments.
 * Returns null for non-discussion pages so the caller falls back to standard article extraction.
 */
export function extractDiscussionPage(maxChars: number): DiscussionExtractResult | null {
  const extracted =
    tryExtractDiscourse() ||
    tryExtractV2EX() ||
    tryExtractGitHubDiscussion() ||
    tryExtractReddit() ||
    tryExtractHackerNews() ||
    tryExtractStackExchange() ||
    tryExtractGenericDiscussion();

  if (!extracted || extracted.items.length === 0) return null;

  // Clear previous DOM citation indices
  document.querySelectorAll('[data-zephyr-idx]').forEach((el) => {
    el.removeAttribute('data-zephyr-idx');
  });

  const opItems = extracted.items.filter((i) => i.role === 'op');
  const commentItems = extracted.items.filter((i) => i.role === 'comment');
  if (commentItems.length === 0) return null;

  // Reserve up to 55% of budget for OP so long OPs never crowd out all user comments
  const opBudget = Math.max(4000, Math.floor(maxChars * 0.55));
  const paragraphs: PageParagraph[] = [];
  const seenCommentText = new Set<string>();
  let accChars = 0;
  let truncated = false;
  let opCount = 0;
  let commentCount = 0;

  for (const item of opItems) {
    if (accChars + item.text.length > opBudget && opCount > 0) {
      truncated = true;
      break;
    }
    const index = paragraphs.length + 1;
    item.element.setAttribute('data-zephyr-idx', String(index));
    paragraphs.push({
      index,
      text: item.text,
      tag: item.tag,
      role: 'op',
      author: item.author,
    });
    accChars += item.text.length;
    opCount++;
  }

  for (const item of commentItems) {
    if (seenCommentText.has(item.text)) continue;
    seenCommentText.add(item.text);

    if (accChars + item.text.length > maxChars) {
      truncated = true;
      break;
    }
    const index = paragraphs.length + 1;
    item.element.setAttribute('data-zephyr-idx', String(index));
    paragraphs.push({
      index,
      text: item.text,
      tag: item.tag,
      role: 'comment',
      author: item.author,
    });
    accChars += item.text.length;
    commentCount++;
  }

  if (commentCount === 0) return null;

  const content = paragraphs
    .map((p) => {
      const prefix =
        p.role === 'comment'
          ? `[评论${p.author ? ` @${p.author}` : ''}] `
          : p.author
            ? `[楼主 @${p.author}] `
            : '';
      return `${prefix}${p.text}`;
    })
    .join('\n\n');

  return {
    title: extracted.title,
    siteName: window.location.hostname,
    byline: extracted.opAuthor,
    content,
    paragraphs,
    charCount: content.length,
    truncated,
    contentType: 'discussion',
    discussion: {
      platform: extracted.platform,
      opAuthor: extracted.opAuthor,
      opParagraphCount: opCount,
      commentCount,
    },
  };
}
