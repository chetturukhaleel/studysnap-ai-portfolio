// Keep timestamp handling aligned with server/src/utils/captions.js.
export function normalizePreviewWords(rawWords, syncOffset = 0) {
  if (!Array.isArray(rawWords)) return [];
  const offset = Number.isFinite(Number(syncOffset)) ? Number(syncOffset) : 0;
  const words = rawWords
    .map((word, sourceIndex) => ({ ...word, sourceIndex }))
    .filter((w) => w && typeof w.word === "string" && Number.isFinite(Number(w.start)) && Number.isFinite(Number(w.end)))
    .map((w) => {
      const start = Math.max(0, Number(w.start) - offset);
      return { ...w, word: w.word.trim(), start, end: Math.max(start + 0.01, Number(w.end) - offset) };
    })
    .filter((w) => w.word.length > 0)
    .sort((a, b) => a.start - b.start);
  for (let i = 0; i < words.length; i++) {
    const current = words[i];
    if (i && current.start < words[i - 1].end) {
      const previous = words[i - 1];
      if (current.start > previous.start + 0.01) previous.end = current.start;
      else current.start = previous.end;
    }
    if (current.end <= current.start) current.end = current.start + 0.01;
  }
  return words;
}

export function createCaptionChunks(words, size = 3, maxGap = 0.45) {
  const chunks = [];
  let part = [];
  const flush = () => {
    if (!part.length) return;
    chunks.push({ words: part, start: part[0].start, end: part[part.length - 1].end, id: part[0].sourceIndex });
    part = [];
  };
  for (const word of words) {
    const previous = part[part.length - 1];
    if (part.length >= size || (previous && word.start - previous.end > maxGap)) flush();
    part.push(word);
  }
  flush();
  return chunks;
}
