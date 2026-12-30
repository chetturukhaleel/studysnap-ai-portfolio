import test from "node:test";
import assert from "node:assert/strict";
import { readSampleCaptionDraft, writeSampleCaptionDraft } from "../src/api/sampleCaptionDraft.js";

function memoryStorage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
}

test("sample caption edits persist locally and reload in bounded normalized form", () => {
  const storage = memoryStorage();
  const draft = {
    words: [{ word: "RAG", start: 0.2, end: 0.6, ignored: "not persisted" }],
    style: "neon",
    textColor: "#00FFFF",
    fontSize: 40,
    yPos: 68,
    syncOffset: 0.15,
  };
  assert.equal(writeSampleCaptionDraft(draft, storage), true);
  assert.deepEqual(readSampleCaptionDraft(storage), {
    words: [{ word: "RAG", start: 0.2, end: 0.6 }],
    style: "neon",
    textColor: "#00FFFF",
    fontSize: 40,
    yPos: 68,
    syncOffset: 0.15,
  });
});

test("sample caption draft storage rejects malformed or oversized edits", () => {
  const storage = memoryStorage();
  assert.equal(writeSampleCaptionDraft({ words: [], fontSize: 40, yPos: 68, syncOffset: 0 }, storage), true);
  assert.deepEqual(readSampleCaptionDraft(storage)?.words, []);
  assert.equal(writeSampleCaptionDraft({ words: [{ word: "bad", start: 1, end: 0 }], fontSize: 40, yPos: 68, syncOffset: 0 }, storage), false);
  assert.equal(writeSampleCaptionDraft({ words: Array.from({ length: 1201 }, () => ({ word: "a", start: 0, end: 1 })), fontSize: 40, yPos: 68, syncOffset: 0 }, storage), false);
});

test("guest caption draft expires at its local TTL while sample-only storage stays compatible", () => {
  const storage = memoryStorage();
  const draft = { words: [{ word: "hello", start: 0, end: 0.5 }], style: "minimal", textColor: "#FFFFFF", fontSize: 32, yPos: 70, syncOffset: 0 };
  const ttlMs = 24 * 60 * 60 * 1000;
  assert.equal(writeSampleCaptionDraft(draft, storage, { maxAgeMs: ttlMs }), true);
  const saved = JSON.parse(storage.getItem("studysnap.sample-caption-draft.v1"));
  assert.deepEqual(readSampleCaptionDraft(storage, { maxAgeMs: ttlMs }), {
    words: [{ word: "hello", start: 0, end: 0.5 }], style: "minimal", textColor: "#FFFFFF", fontSize: 32, yPos: 70, syncOffset: 0,
  });
  saved.savedAt -= ttlMs + 1;
  storage.setItem("studysnap.sample-caption-draft.v1", JSON.stringify(saved));
  assert.equal(readSampleCaptionDraft(storage, { maxAgeMs: ttlMs }), null);
  assert.equal(storage.getItem("studysnap.sample-caption-draft.v1"), null);
  assert.equal(writeSampleCaptionDraft(draft, storage), true);
  assert.equal(readSampleCaptionDraft(storage)?.words[0].word, "hello");
});
