const SEPARATOR_RE = /[-_/.:\s]+/g;
const BOUNDARY_CHARS = new Set(['-', '_', '/', '.', ':', ' ']);

function scoreSingleToken(token: string, target: string): number {
  if (!token || !target) return 0;

  // 1. Exact substring match (highest priority, boosted on prefix / word boundary)
  const exactIdx = target.indexOf(token);
  if (exactIdx !== -1) {
    let score = 100;
    if (exactIdx === 0) score += 30;
    else if (BOUNDARY_CHARS.has(target[exactIdx - 1])) score += 20;
    score -= Math.min(exactIdx, 40) * 0.4;
    score -= Math.min(target.length - token.length, 50) * 0.1;
    return Math.max(score, 1);
  }

  // 2. Separator-insensitive substring match (e.g. "gpt5" -> "gpt-5", "v41" -> "v4.1")
  const normToken = token.replace(SEPARATOR_RE, '');
  const normTarget = target.replace(SEPARATOR_RE, '');
  if (normToken && normTarget) {
    const normIdx = normTarget.indexOf(normToken);
    if (normIdx !== -1) {
      let score = 75;
      if (normIdx === 0) score += 15;
      score -= Math.min(normIdx, 40) * 0.3;
      return Math.max(score, 1);
    }
  }

  // 3. Ordered subsequence fuzzy match (e.g. "dsf" -> "deepseek-flash", "clson" -> "claude-sonnet")
  // Require token length >= 2 and first character at a word boundary so scattered letters
  // (like "ds" in "claude-sonnet" or "pro" in "openrouter/auto") don't produce noisy false positives.
  if (token.length < 2) return 0;

  let bestSubseqScore = 0;
  for (let start = 0; start < target.length; start++) {
    if (target[start] !== token[0]) continue;
    if (start !== 0 && !BOUNDARY_CHARS.has(target[start - 1])) continue;

    let ti = 1;
    let score = 14;
    let consecutive = 1;
    let prevIdx = start;
    for (let i = start + 1; i < target.length && ti < token.length; i++) {
      if (target[i] === token[ti]) {
        const isConsecutive = i === prevIdx + 1;
        const isBoundary = BOUNDARY_CHARS.has(target[i - 1]);
        consecutive = isConsecutive ? consecutive + 1 : 1;
        score += 4 + consecutive * 2 + (isBoundary ? 8 : 0);
        prevIdx = i;
        ti += 1;
      }
    }

    if (ti === token.length) {
      const span = prevIdx - start + 1;
      const spanPenalty = Math.min(span - token.length, 40) * 0.25;
      const startPenalty = Math.min(start, 30) * 0.2;
      const candidate = Math.max(1, Math.min(68, score - spanPenalty - startPenalty));
      if (candidate > bestSubseqScore) bestSubseqScore = candidate;
    }
  }

  return bestSubseqScore;
}

/**
 * Multi-token fuzzy matcher for model picker & provider search.
 * Supports space-separated keywords, separator-free matching ("gpt5", "v41"),
 * and ordered subsequence abbreviations ("dsf", "g3f", "clson").
 * Returns 0 when unmatched, or a positive relevance score for descending sort.
 */
export function scoreFuzzyModelMatch(
  query: string,
  fields: { id: string; label?: string; group?: string },
): number {
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return 1;

  const idLower = fields.id.toLowerCase();
  const labelLower = (fields.label || '').toLowerCase();
  const groupLower = (fields.group || '').toLowerCase();

  let total = 0;
  for (const token of tokens) {
    const idScore = scoreSingleToken(token, idLower);
    const labelScore = labelLower ? scoreSingleToken(token, labelLower) * 0.85 : 0;
    const groupScore = groupLower ? scoreSingleToken(token, groupLower) * 0.7 : 0;
    const best = Math.max(idScore, labelScore, groupScore);
    if (best <= 0) return 0;
    total += best;
  }

  return total;
}
