import type { DiscussionCoverageMode, DiscussionMeta, PageImage, PageParagraph } from '../../types';

export interface DiscussionExtractResult {
  title: string;
  siteName: string;
  byline?: string;
  content: string;
  paragraphs: PageParagraph[];
  images?: PageImage[];
  charCount: number;
  truncated: boolean;
  contentType: 'discussion' | 'article';
  discussion?: DiscussionMeta;
}

interface RawDiscussionItem {
  role: 'op' | 'comment';
  author?: string;
  element?: Element | null;
  text: string;
  tag: string;
  postNumber?: number;
  postId?: number;
}

const NOISE_COMMENT_PATTERN =
  /^(回复|引用|赞|点赞|感谢|举报|编辑|删除|分享|收藏|置顶|展开|收起|reply|quote|like|share|report|edit|delete|\d+\s*(楼|小时前|分钟前|天前|个月前|年前|h|m|d|ago))$/i;

const NON_CONTENT_IMAGE_URL_RE =
  /(\/user_avatar\/|\/letter_avatar|\/images\/emoji\/|\/emoji\/|favicon|\/avatar\/|gravatar\.com\/avatar|\.svg(\?|$)|^data:image\/svg)/i;

function resolveAbsImageUrl(raw: string | null | undefined, baseUrl: string): string | null {
  const trimmed = (raw || '').trim();
  if (!trimmed || trimmed.startsWith('data:image/svg')) return null;
  if (trimmed.startsWith('data:image/')) return trimmed;
  try {
    const u = new URL(trimmed, baseUrl);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    if (NON_CONTENT_IMAGE_URL_RE.test(u.href)) return null;
    return u.href;
  } catch {
    return null;
  }
}

function isNoiseImageElement(img: Element): boolean {
  const cls = (img.getAttribute('class') || '').toLowerCase();
  if (/(avatar|emoji|icon|logo|badge|reaction|smil|thumb-small)/.test(cls)) return true;
  if (
    img.closest(
      '.avatar, .topic-avatar, .user-card-avatar, .reactions, .emoji, aside.quote, .quote, .lightbox-wrapper .meta',
    )
  ) {
    return true;
  }
  const attrW = Number(img.getAttribute('width') || 0);
  const attrH = Number(img.getAttribute('height') || 0);
  if ((attrW > 0 && attrW < 96) || (attrH > 0 && attrH < 72)) return true;
  if (img instanceof HTMLImageElement && img.isConnected) {
    const nw = img.naturalWidth;
    const nh = img.naturalHeight;
    if ((nw > 0 && nw < 120) || (nh > 0 && nh < 90)) return true;
    const rect = img.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0 && (rect.width < 100 || rect.height < 72)) return true;
  }
  return false;
}

function extractImagesFromRoot(
  root: ParentNode,
  baseUrl: string,
  role: 'op' | 'comment',
  seenUrls: Set<string>,
  limit: number,
): PageImage[] {
  const out: PageImage[] = [];
  const imgs = Array.from(root.querySelectorAll('img'));
  for (const img of imgs) {
    if (out.length >= limit) break;
    if (isNoiseImageElement(img)) continue;
    // Prefer Discourse lightbox full-res link when available
    const lightboxHref = img.closest('a.lightbox')?.getAttribute('href');
    const rawSrc =
      lightboxHref ||
      (img instanceof HTMLImageElement ? img.currentSrc : '') ||
      img.getAttribute('data-actualsrc') ||
      img.getAttribute('data-original') ||
      img.getAttribute('data-src') ||
      img.getAttribute('src');
    const url = resolveAbsImageUrl(rawSrc, baseUrl);
    if (!url || seenUrls.has(url)) continue;
    seenUrls.add(url);

    const w =
      (img instanceof HTMLImageElement && img.naturalWidth) ||
      Number(img.getAttribute('width') || 0) ||
      undefined;
    const h =
      (img instanceof HTMLImageElement && img.naturalHeight) ||
      Number(img.getAttribute('height') || 0) ||
      undefined;
    const alt = normalizeText(img.getAttribute('alt') || '') || undefined;
    out.push({ url, alt, width: w, height: h, role });
  }
  return out;
}

function normalizeText(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function isVisible(el: Element): boolean {
  const htmlEl = el as HTMLElement;
  if (htmlEl.hidden) return false;
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse') {
    return false;
  }
  const rect = el.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) return false;
  // Exclude 1x1 screen-reader-only visually hidden clips
  if (rect.width <= 1 && rect.height <= 1 && style.overflow === 'hidden') return false;
  return true;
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

function htmlToCleanBlocks(
  html: string,
  stripQuotes: boolean,
): Array<{ text: string; tag: string }> {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const root = doc.body;
  if (stripQuotes) {
    root
      .querySelectorAll(
        'aside.quote, .quote, .quoted-content, .lightbox-wrapper .meta, .cooked-selection-barrier, script, style, noscript',
      )
      .forEach((n) => n.remove());
  } else {
    root.querySelectorAll('script, style, noscript').forEach((n) => n.remove());
  }

  const blockNodes = Array.from(root.querySelectorAll('h1, h2, h3, h4, h5, h6, p, li, blockquote, pre'));
  const blocks: Array<{ text: string; tag: string }> = [];
  const seen = new Set<string>();
  for (const el of blockNodes) {
    if (el.tagName === 'LI' && el.querySelector('p, blockquote, pre')) continue;
    const text = normalizeText(el.textContent || '');
    const isHeading = /^H[1-6]$/.test(el.tagName);
    if (!text || (!isHeading && text.length < 6) || (isHeading && text.length < 2)) continue;
    if (seen.has(text)) continue;
    seen.add(text);
    blocks.push({ text, tag: el.tagName.toLowerCase() });
  }

  if (blocks.length === 0) {
    const whole = normalizeText(root.textContent || '');
    if (whole.length >= 4) {
      blocks.push({ text: whole, tag: 'div' });
    }
  }
  return blocks;
}

interface DiscoursePostJson {
  id: number;
  post_number: number;
  username?: string;
  name?: string;
  cooked?: string;
  hidden?: boolean;
  deleted_at?: string | null;
}

interface DiscourseTopicJson {
  title?: string;
  fancy_title?: string;
  posts_count?: number;
  has_summary?: boolean;
  post_stream?: {
    posts?: DiscoursePostJson[];
    stream?: number[];
  };
}

const DISCOURSE_FULL_FETCH_LIMIT = 200;
const DISCOURSE_SAMPLE_HEAD = 40;
const DISCOURSE_SAMPLE_TAIL = 40;
const DISCOURSE_SAMPLE_SUMMARY_MAX = 60;
const DISCOURSE_SAMPLE_ANCHOR_RADIUS = 8;
const DISCOURSE_SAMPLE_FETCH_CAP = 120;
const DISCOURSE_BATCH_SIZE = 20;
const DISCOURSE_BATCH_CONCURRENCY = 2;

async function fetchJsonWithTimeout<T>(url: string, timeoutMs: number): Promise<{
  ok: boolean;
  status: number;
  data: T | null;
}> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) {
      return { ok: false, status: res.status, data: null };
    }
    const data = (await res.json().catch(() => null)) as T | null;
    return { ok: data !== null, status: res.status, data };
  } catch {
    return { ok: false, status: 0, data: null };
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * Locate the user's current reading anchor in a Discourse topic (from viewport DOM or URL)
 * so large-thread sampling always includes replies around where the user is currently reading.
 */
function findDiscourseCurrentAnchorIndex(
  streamIds: number[],
  urlPostNumber: number | null,
): number | null {
  // 1. Prefer an actually mounted & visible post near the top of the viewport for exact stream index
  const viewportMid = window.innerHeight * 0.35;
  const visiblePosts = Array.from(
    document.querySelectorAll('article[data-post-id], [data-post-number]'),
  );
  let bestId: number | null = null;
  let bestPostNum: number | null = null;
  let bestDist = Infinity;
  for (const el of visiblePosts) {
    const rect = el.getBoundingClientRect();
    if (rect.height <= 0 || rect.bottom < 0 || rect.top > window.innerHeight) continue;
    const dist = Math.abs(rect.top - viewportMid);
    if (dist >= bestDist) continue;
    const rawId = Number(el.getAttribute('data-post-id'));
    if (Number.isSafeInteger(rawId) && rawId > 0) {
      bestDist = dist;
      bestId = rawId;
      bestPostNum = null;
      continue;
    }
    const rawNum = Number(el.getAttribute('data-post-number'));
    if (Number.isSafeInteger(rawNum) && rawNum > 0) {
      bestDist = dist;
      bestId = null;
      bestPostNum = rawNum;
    }
  }
  if (bestId !== null) {
    const idx = streamIds.indexOf(bestId);
    if (idx >= DISCOURSE_SAMPLE_HEAD) return idx;
  }
  if (bestPostNum !== null && bestPostNum > DISCOURSE_SAMPLE_HEAD) {
    return Math.min(streamIds.length - 1, Math.max(0, bestPostNum - 1));
  }

  // 2. Fallback to post number from URL (e.g. /t/slug/12345/350)
  if (urlPostNumber !== null && urlPostNumber > DISCOURSE_SAMPLE_HEAD) {
    return Math.min(streamIds.length - 1, Math.max(0, urlPostNumber - 1));
  }
  return null;
}

/**
 * Fetch Discourse topic via same-origin JSON API:
 * - Small/medium threads (<= 200 posts): fetch all posts in controlled 2-way batches up to budget.
 * - Large threads (> 200 posts): smartly sample OP + head + official top replies (?filter=summary)
 *   + current reading anchor window + tail to stay fast, high-signal, and rate-limit safe.
 * - Per-batch timeouts and 429 early-stop preserve already fetched posts instead of dropping everything.
 */
async function tryExtractDiscourseViaApi(maxChars: number): Promise<{
  platform: string;
  title: string;
  opAuthor?: string;
  items: RawDiscussionItem[];
  images: PageImage[];
  allowSinglePost?: boolean;
  totalCommentCount?: number;
  fetchedAllStream?: boolean;
  sampled?: boolean;
} | null> {
  const isDiscoursePage =
    Boolean(document.querySelector('.topic-post, #topic-title')) ||
    Boolean(document.querySelector('meta[name="generator"][content*="Discourse" i]'));
  if (!isDiscoursePage) return null;

  const topicMatch = window.location.pathname.match(/^(.*)\/t\/(?:[^/]+\/)?(\d+)(?:\/(\d+))?\/?$/);
  if (!topicMatch) return null;
  const basePrefix = topicMatch[1] || '';
  const topicId = topicMatch[2];
  const urlPostNum = topicMatch[3] ? Number(topicMatch[3]) : null;

  const topicUrl = `${window.location.origin}${basePrefix}/t/${topicId}.json`;
  const topicResp = await fetchJsonWithTimeout<DiscourseTopicJson>(topicUrl, 5500);
  if (!topicResp.ok || !topicResp.data) return null;

  const data = topicResp.data;
  const initialPosts = Array.isArray(data.post_stream?.posts) ? data.post_stream!.posts! : [];
  if (initialPosts.length === 0) return null;

  const postMap = new Map<number, DiscoursePostJson>();
  for (const p of initialPosts) {
    if (p && typeof p.id === 'number') postMap.set(p.id, p);
  }

  const streamIds = Array.isArray(data.post_stream?.stream) ? data.post_stream!.stream! : [];
  const totalPosts = streamIds.length > 0 ? streamIds.length : Math.max(data.posts_count || 0, initialPosts.length);
  const totalCommentCount = Math.max(0, totalPosts - 1);
  const isLargeThread = streamIds.length > DISCOURSE_FULL_FETCH_LIMIT;

  let targetIds: number[] = [];
  let sampled = false;

  if (!isLargeThread) {
    // Small/medium thread: fetch every post missing from the initial payload
    targetIds = streamIds.filter((id) => !postMap.has(id));
  } else {
    // Large thread (> 200 posts): smartly combine head + tail + current anchor + official top replies
    // Lock head, tail, and anchor quotas first so top-reply IDs never evict tail/anchor posts.
    sampled = true;
    const selectedSet = new Set<number>();
    const addMissing = (ids: number[], cap: number) => {
      let added = 0;
      for (const id of ids) {
        if (added >= cap || selectedSet.size >= DISCOURSE_SAMPLE_FETCH_CAP) break;
        if (postMap.has(id) || selectedSet.has(id)) continue;
        selectedSet.add(id);
        added++;
      }
    };

    // 1. Official top replies (?filter=summary) — 1 single request for high-signal posts
    let summaryMissingIds: number[] = [];
    if (data.has_summary !== false) {
      const summaryResp = await fetchJsonWithTimeout<DiscourseTopicJson>(
        `${topicUrl}?filter=summary`,
        4000,
      );
      if (summaryResp.ok && summaryResp.data?.post_stream) {
        const sumPosts = Array.isArray(summaryResp.data.post_stream.posts)
          ? summaryResp.data.post_stream.posts
          : [];
        for (const p of sumPosts) {
          if (p && typeof p.id === 'number') postMap.set(p.id, p);
        }
        const sumStream = Array.isArray(summaryResp.data.post_stream.stream)
          ? summaryResp.data.post_stream.stream
          : [];
        summaryMissingIds = sumStream.slice(0, DISCOURSE_SAMPLE_SUMMARY_MAX);
      }
    }

    // 2. Lock guaranteed quotas for head, tail latest, and current reading anchor
    addMissing(streamIds.slice(0, DISCOURSE_SAMPLE_HEAD), DISCOURSE_SAMPLE_HEAD);
    addMissing(streamIds.slice(-DISCOURSE_SAMPLE_TAIL), DISCOURSE_SAMPLE_TAIL);

    const anchorIdx = findDiscourseCurrentAnchorIndex(
      streamIds,
      urlPostNum && Number.isSafeInteger(urlPostNum) ? urlPostNum : null,
    );
    if (anchorIdx !== null) {
      const start = Math.max(0, anchorIdx - DISCOURSE_SAMPLE_ANCHOR_RADIUS);
      const end = Math.min(streamIds.length, anchorIdx + DISCOURSE_SAMPLE_ANCHOR_RADIUS + 1);
      addMissing(streamIds.slice(start, end), DISCOURSE_SAMPLE_ANCHOR_RADIUS * 2 + 1);
    }

    // 3. Fill remaining fetch budget with additional official top-reply IDs
    addMissing(summaryMissingIds, DISCOURSE_SAMPLE_SUMMARY_MAX);

    // Preserve natural chronological stream order
    targetIds = streamIds.filter((id) => selectedSet.has(id));
  }

  let roughChars = Array.from(postMap.values()).reduce((sum, p) => sum + (p.cooked?.length || 0), 0);
  const roughCharBudget = Math.max(maxChars * 1.6, 60000);
  let hitLimit = false;
  let hitCharBudget = false;

  const batches: number[][] = [];
  for (let i = 0; i < targetIds.length; i += DISCOURSE_BATCH_SIZE) {
    batches.push(targetIds.slice(i, i + DISCOURSE_BATCH_SIZE));
  }

  for (let i = 0; i < batches.length; i += DISCOURSE_BATCH_CONCURRENCY) {
    if (roughChars >= roughCharBudget) {
      hitCharBudget = true;
      break;
    }
    const windowBatches = batches.slice(i, i + DISCOURSE_BATCH_CONCURRENCY);
    const results = await Promise.all(
      windowBatches.map((batch) => {
        const qs = batch.map((id) => `post_ids[]=${encodeURIComponent(String(id))}`).join('&');
        return fetchJsonWithTimeout<{ post_stream?: { posts?: DiscoursePostJson[] } }>(
          `${window.location.origin}${basePrefix}/t/${topicId}/posts.json?${qs}`,
          4500,
        );
      }),
    );

    let batchFailed = false;
    for (const res of results) {
      if (res.ok && res.data?.post_stream?.posts) {
        for (const p of res.data.post_stream.posts) {
          if (p && typeof p.id === 'number') {
            if (!postMap.has(p.id)) {
              roughChars += p.cooked?.length || 0;
            }
            postMap.set(p.id, p);
          }
        }
      } else {
        batchFailed = true;
        if (res.status === 429 || res.status === 403) {
          hitLimit = true;
        }
      }
    }

    if (hitLimit || batchFailed) {
      hitLimit = true;
      break;
    }
  }

  const orderedPosts = Array.from(postMap.values()).sort(
    (a, b) => (a.post_number || 0) - (b.post_number || 0),
  );
  if (orderedPosts.length === 0) return null;

  // When every batch of a non-sampled thread succeeded within budget, all visible stream posts were scanned
  // (soft-deleted/hidden IDs omitted by Discourse's /posts.json endpoint must not misclassify as partial).
  const fetchedAllStream = !sampled && !hitLimit && !hitCharBudget;

  const title = cleanTitle(data.title || document.title);
  const items: RawDiscussionItem[] = [];
  const images: PageImage[] = [];
  const seenImageUrls = new Set<string>();
  let opAuthor: string | undefined;

  for (const post of orderedPosts) {
    if (post.deleted_at || post.hidden || !post.cooked) continue;
    const isOp = post.post_number === 1;
    const author = post.username || post.name || undefined;

    // Bind live DOM element when this post is currently mounted in the viewport
    const safePostId = Number.isSafeInteger(post.id) && post.id > 0 ? post.id : null;
    const safePostNum =
      Number.isSafeInteger(post.post_number) && post.post_number > 0 ? post.post_number : null;
    const domSelector = [
      safePostId !== null ? `article[data-post-id="${safePostId}"] .cooked` : '',
      safePostNum !== null ? `#post_${safePostNum} .cooked` : '',
      safePostNum !== null ? `[data-post-number="${safePostNum}"] .cooked` : '',
    ]
      .filter(Boolean)
      .join(', ');
    const domCooked = domSelector ? document.querySelector(domSelector) : null;

    // Extract substantive images from OP (up to 6) and comments (up to 8 total)
    if (images.length < 8) {
      const doc = new DOMParser().parseFromString(post.cooked, 'text/html');
      const extractedImgs = extractImagesFromRoot(
        doc.body,
        window.location.href,
        isOp ? 'op' : 'comment',
        seenImageUrls,
        isOp ? 6 : 8 - images.length,
      );
      images.push(...extractedImgs);
    }

    if (isOp) {
      if (!opAuthor && author) opAuthor = author;
      const postNumber = safePostNum ?? 1;
      const postId = safePostId ?? undefined;
      if (domCooked && isVisible(domCooked)) {
        items.push(
          ...collectOpBlocks(domCooked, author).map((b) => ({
            ...b,
            postNumber,
            postId,
          })),
        );
      } else {
        const blocks = htmlToCleanBlocks(post.cooked, false);
        for (const b of blocks) {
          items.push({
            role: 'op',
            author,
            element: null,
            text: b.text,
            tag: b.tag,
            postNumber,
            postId,
          });
        }
      }
    } else {
      const labelAuthor = author && opAuthor && author === opAuthor ? `${author} (楼主)` : author;
      const blocks = htmlToCleanBlocks(post.cooked, true);
      let combined = normalizeText(blocks.map((b) => b.text).join(' '));
      if (!combined || combined.length < 4 || NOISE_COMMENT_PATTERN.test(combined)) continue;
      if (combined.length > 1400) {
        combined = `${combined.slice(0, 1400).trimEnd()}…`;
      }
      items.push({
        role: 'comment',
        author: labelAuthor ? normalizeText(labelAuthor).slice(0, 40) : undefined,
        element: domCooked && isVisible(domCooked) ? domCooked : null,
        text: combined,
        tag: 'div',
        postNumber: safePostNum ?? undefined,
        postId: safePostId ?? undefined,
      });
    }
  }

  if (items.length === 0 && images.length === 0) return null;
  return {
    platform: 'Discourse',
    title,
    opAuthor,
    items,
    images,
    allowSinglePost: true,
    totalCommentCount,
    fetchedAllStream,
    sampled,
  };
}

// 1. Discourse DOM fallback (linux.do, meta.discourse.org, community.openai.com, etc.)
function tryExtractDiscourse(): {
  platform: string;
  title: string;
  opAuthor?: string;
  items: RawDiscussionItem[];
  images: PageImage[];
  allowSinglePost?: boolean;
  totalCommentCount?: number;
  fetchedAllStream?: boolean;
} | null {
  const postNodes = Array.from(document.querySelectorAll('.topic-post'));
  if (postNodes.length === 0) return null;

  const titleEl = document.querySelector('#topic-title h1, .fancy-title, h1.topic-title');
  const title = cleanTitle(titleEl?.textContent || document.title);
  const items: RawDiscussionItem[] = [];
  const images: PageImage[] = [];
  const seenImageUrls = new Set<string>();
  let opAuthor: string | undefined;

  postNodes.forEach((postEl, idx) => {
    const cooked = postEl.querySelector('.cooked');
    if (!cooked || !isVisible(cooked)) return;

    const articleEl = postEl.querySelector('article[data-post-id], article[id^="post_"]');
    const postIdMatch = articleEl?.id?.match(/^post_(\d+)$/);
    const dataPostNumRaw =
      postEl.getAttribute('data-post-number') ||
      articleEl?.getAttribute('data-post-number') ||
      postEl.closest('[data-post-number]')?.getAttribute('data-post-number');
    const parsedDataPostNum = dataPostNumRaw ? Number(dataPostNumRaw) : NaN;
    const postNumber = postIdMatch
      ? Number(postIdMatch[1])
      : Number.isSafeInteger(parsedDataPostNum) && parsedDataPostNum > 0
        ? parsedDataPostNum
        : null;
    const rawPostId = Number(articleEl?.getAttribute('data-post-id'));
    const postId = Number.isSafeInteger(rawPostId) && rawPostId > 0 ? rawPostId : undefined;
    const isOp = postNumber !== null ? postNumber === 1 : idx === 0;
    const isTopicOwner = postEl.classList.contains('topic-owner');

    const author =
      normalizeText(
        postEl.querySelector('.topic-meta-data .names .username a, .topic-meta-data .names a, .names .first a')
          ?.textContent || '',
      ) || undefined;

    if (images.length < 8) {
      images.push(
        ...extractImagesFromRoot(
          cooked,
          window.location.href,
          isOp ? 'op' : 'comment',
          seenImageUrls,
          isOp ? 6 : 8 - images.length,
        ),
      );
    }

    if (isOp) {
      if (!opAuthor && author) opAuthor = author;
      items.push(
        ...collectOpBlocks(cooked, author).map((b) => ({
          ...b,
          postNumber: postNumber ?? 1,
          postId,
        })),
      );
    } else {
      const labelAuthor =
        author && isTopicOwner ? `${author} (楼主)` : author;
      const item = extractCommentItem(cooked, labelAuthor, true);
      if (item) {
        items.push({
          ...item,
          postNumber: postNumber ?? undefined,
          postId,
        });
      }
    }
  });

  if (items.length === 0 && images.length === 0) return null;

  // Estimate total replies from Discourse timeline indicator (e.g. "1 / 66") when API fell back to DOM
  const timelineText = normalizeText(
    document.querySelector('.timeline-replies')?.textContent || '',
  );
  const timelineMatch = timelineText.match(/\/\s*(\d+)/);
  const totalPostsFromDom = timelineMatch ? Number(timelineMatch[1]) : null;
  const totalCommentCount =
    totalPostsFromDom && Number.isSafeInteger(totalPostsFromDom) && totalPostsFromDom > 0
      ? Math.max(0, totalPostsFromDom - 1)
      : undefined;
  const fetchedAllStream =
    totalPostsFromDom !== null ? postNodes.length >= totalPostsFromDom : undefined;

  return {
    platform: 'Discourse',
    title,
    opAuthor,
    items,
    images,
    allowSinglePost: true,
    totalCommentCount,
    fetchedAllStream,
  };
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
  const isZhihuQuestionPage =
    /(^|\.)zhihu\.com$/i.test(window.location.hostname) &&
    /^\/question\/\d+/.test(window.location.pathname);
  const commentSelectors = [
    '.comments-list .comment-content',
    '.comment-list .comment-body',
    '.comment-list .comment-content',
    '[data-testid="comment-content"]',
    '.post-comment .post-content',
    '.reply-list .reply-content',
    ...(isZhihuQuestionPage ? ['.List-item .RichContent-inner'] : []),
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
      (b) => !b.element || !commentBodies.some((c) => c.contains(b.element!)),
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
export async function extractDiscussionPage(
  maxChars: number,
): Promise<DiscussionExtractResult | null> {
  const extracted = (await tryExtractDiscourseViaApi(maxChars)) ||
    tryExtractDiscourse() ||
    tryExtractV2EX() ||
    tryExtractGitHubDiscussion() ||
    tryExtractReddit() ||
    tryExtractHackerNews() ||
    tryExtractStackExchange() ||
    tryExtractGenericDiscussion();

  if (!extracted) return null;
  const extractedImages: PageImage[] =
    'images' in extracted && Array.isArray(extracted.images) ? extracted.images : [];
  const allowSinglePost =
    'allowSinglePost' in extracted && Boolean(extracted.allowSinglePost);

  if (extracted.items.length === 0 && extractedImages.length === 0) return null;

  // Clear previous DOM citation indices
  document.querySelectorAll('[data-zephyr-idx]').forEach((el) => {
    el.removeAttribute('data-zephyr-idx');
  });

  const opItems = extracted.items.filter((i) => i.role === 'op');
  const commentItems = extracted.items.filter((i) => i.role === 'comment');
  if (commentItems.length === 0 && !allowSinglePost) return null;

  // Also collect DOM images for non-Discourse discussion platforms if not already collected
  const finalImages: PageImage[] = [...extractedImages];
  if (finalImages.length === 0) {
    const seen = new Set<string>();
    for (const item of [...opItems, ...commentItems]) {
      if (finalImages.length >= 8) break;
      const container = item.element?.parentElement || item.element;
      if (!container) continue;
      finalImages.push(
        ...extractImagesFromRoot(
          container,
          window.location.href,
          item.role,
          seen,
          8 - finalImages.length,
        ),
      );
    }
  }

  // Reserve up to 55% of budget for OP so long OPs never crowd out all user comments
  const opBudget = commentItems.length > 0 ? Math.max(4000, Math.floor(maxChars * 0.55)) : maxChars;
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
    item.element?.setAttribute('data-zephyr-idx', String(index));
    paragraphs.push({
      index,
      text: item.text,
      tag: item.tag,
      role: 'op',
      author: item.author,
      ...(item.postNumber !== undefined ? { postNumber: item.postNumber } : {}),
      ...(item.postId !== undefined ? { postId: item.postId } : {}),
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
    item.element?.setAttribute('data-zephyr-idx', String(index));
    paragraphs.push({
      index,
      text: item.text,
      tag: item.tag,
      role: 'comment',
      author: item.author,
      ...(item.postNumber !== undefined ? { postNumber: item.postNumber } : {}),
      ...(item.postId !== undefined ? { postId: item.postId } : {}),
    });
    accChars += item.text.length;
    commentCount++;
  }

  if (commentCount === 0 && opCount === 0 && finalImages.length === 0) return null;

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

  const extractedTotalComments =
    'totalCommentCount' in extracted && typeof extracted.totalCommentCount === 'number'
      ? extracted.totalCommentCount
      : undefined;
  const extractedFetchedAll =
    'fetchedAllStream' in extracted && typeof extracted.fetchedAllStream === 'boolean'
      ? extracted.fetchedAllStream
      : undefined;
  const extractedSampled =
    'sampled' in extracted && typeof extracted.sampled === 'boolean' ? extracted.sampled : false;

  const isThreadWithComments = commentCount > 0;
  let coverageMode: DiscussionCoverageMode | undefined;
  if (isThreadWithComments) {
    if (extractedSampled) {
      coverageMode = 'sampled';
      truncated = true;
    } else if (truncated) {
      coverageMode = 'partial';
    } else if (extractedFetchedAll === true) {
      coverageMode = 'full';
    } else if (extractedFetchedAll === false) {
      coverageMode = 'partial';
      truncated = true;
    }
  }

  return {
    title: extracted.title,
    siteName: window.location.hostname,
    byline: extracted.opAuthor,
    content,
    paragraphs,
    images: finalImages.length > 0 ? finalImages : undefined,
    charCount: content.length,
    truncated,
    contentType: isThreadWithComments ? 'discussion' : 'article',
    discussion: isThreadWithComments
      ? {
          platform: extracted.platform,
          opAuthor: extracted.opAuthor,
          opParagraphCount: opCount,
          commentCount,
          ...(extractedTotalComments !== undefined ? { totalCommentCount: extractedTotalComments } : {}),
          ...(coverageMode ? { coverageMode } : {}),
        }
      : undefined,
  };
}
