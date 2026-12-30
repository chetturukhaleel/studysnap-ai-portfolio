export function tokenizeSlideText(text) {
  if (typeof text !== "string") return [];
  return [...new Set(text.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [])];
}

export function tokenJaccardSimilarity(left = [], right = []) {
  const a = new Set(left);
  const b = new Set(right);
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const token of a) if (b.has(token)) intersection++;
  return intersection / (a.size + b.size - intersection);
}

export function tokenOverlapCoefficient(left = [], right = []) {
  const a = new Set(left);
  const b = new Set(right);
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const token of a) if (b.has(token)) intersection++;
  return intersection / Math.min(a.size, b.size);
}

export function isDuplicateSlide(candidate, retained, maxHashDistance = 5) {
  const distance = Math.max(0, Number(candidate.hashDistance) || 0);
  if (distance <= maxHashDistance) return true;

  // Small animation/camera changes can push an otherwise identical slide just
  // beyond the strict hash threshold. Require both a very close image hash and
  // substantial OCR token overlap before suppressing a frame.
  const nearHashLimit = Math.max(12, maxHashDistance + 4);
  return distance <= nearHashLimit && (
    tokenJaccardSimilarity(candidate.textTokens, retained.textTokens) >= 0.8 ||
    tokenOverlapCoefficient(candidate.textTokens, retained.textTokens) >= 0.88
  );
}
