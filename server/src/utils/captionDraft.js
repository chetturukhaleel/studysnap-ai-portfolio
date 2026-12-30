const STYLES = new Set(["hormozi", "devin", "beast", "neon", "glitch", "minimal", "gradient", "fire", "ice", "gold", "retro"]);

export function validateCaptionDraft(input) {
  const { words, style, fontSize, yPos, textColor, syncOffset } = input || {};
  const validWords = Array.isArray(words) && words.length > 0 && words.length <= 20_000 && words.every((item) =>
    item && typeof item.word === "string" && item.word.trim().length > 0 && item.word.length <= 200 &&
    Number.isFinite(item.start) && Number.isFinite(item.end) && item.start >= 0 && item.end >= item.start && item.end <= 86_400
  );
  if (!validWords || !STYLES.has(style) || !Number.isFinite(fontSize) || fontSize < 16 || fontSize > 120 ||
      !Number.isFinite(yPos) || yPos < 5 || yPos > 95 || typeof textColor !== "string" || !/^#[0-9a-f]{6}$/i.test(textColor) ||
      !Number.isFinite(syncOffset) || Math.abs(syncOffset) > 1) return null;
  return { words: words.map(({ word, start, end }) => ({ word: word.trim(), start, end })), style, fontSize, yPos, textColor, syncOffset };
}
