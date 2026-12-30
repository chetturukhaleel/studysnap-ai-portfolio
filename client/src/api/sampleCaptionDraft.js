const SAMPLE_CAPTION_DRAFT_KEY = "studysnap.sample-caption-draft.v1";

function getStorage(storage) {
  if (storage) return storage;
  try { return globalThis.localStorage; } catch { return null; }
}

function normalizeDraft(draft) {
  if (!draft || !Array.isArray(draft.words) || draft.words.length > 1200) return null;
  const words = draft.words.map((entry) => {
    if (!entry || typeof entry.word !== "string" || !entry.word.trim() || entry.word.length > 200) return null;
    const start = Number(entry.start);
    const end = Number(entry.end);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) return null;
    return { word: entry.word.trim(), start, end };
  });
  if (words.some((word) => !word)) return null;
  const fontSize = Number(draft.fontSize);
  const yPos = Number(draft.yPos);
  const syncOffset = Number(draft.syncOffset);
  if (!Number.isFinite(fontSize) || fontSize < 8 || fontSize > 128 || !Number.isFinite(yPos) || yPos < 0 || yPos > 100 ||
      !Number.isFinite(syncOffset) || Math.abs(syncOffset) > 60) return null;
  return {
    words,
    style: typeof draft.style === "string" ? draft.style.slice(0, 32) : "hormozi",
    textColor: /^#[0-9a-f]{6}$/i.test(draft.textColor || "") ? draft.textColor : "#FACC15",
    fontSize,
    yPos,
    syncOffset,
  };
}

export function readSampleCaptionDraft(storage, { maxAgeMs } = {}) {
  const target = getStorage(storage);
  if (!target) return null;
  try {
    const raw = target.getItem(SAMPLE_CAPTION_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (Number.isFinite(maxAgeMs)) {
      const savedAt = Number(parsed?.savedAt);
      if (!parsed || typeof parsed !== "object" || !Number.isFinite(savedAt) || savedAt > Date.now() || Date.now() - savedAt > maxAgeMs) {
        target.removeItem?.(SAMPLE_CAPTION_DRAFT_KEY);
        return null;
      }
      return normalizeDraft(parsed.draft);
    }
    return normalizeDraft(parsed);
  } catch {
    return null;
  }
}

export function writeSampleCaptionDraft(draft, storage, { maxAgeMs } = {}) {
  const target = getStorage(storage);
  const normalized = normalizeDraft(draft);
  if (!target || !normalized) return false;
  try {
    const serialized = JSON.stringify(Number.isFinite(maxAgeMs)
      ? { savedAt: Date.now(), draft: normalized }
      : normalized);
    if (serialized.length > 256_000) return false;
    target.setItem(SAMPLE_CAPTION_DRAFT_KEY, serialized);
    return true;
  } catch {
    return false;
  }
}
