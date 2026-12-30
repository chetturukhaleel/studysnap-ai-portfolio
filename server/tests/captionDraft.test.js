import test from "node:test";
import assert from "node:assert/strict";
import { validateCaptionDraft } from "../src/utils/captionDraft.js";

const draft = {
  words: [{ word: " Hello ", start: 0.1, end: 0.5 }], style: "hormozi",
  fontSize: 40, yPos: 68, textColor: "#FACC15", syncOffset: 0,
};

test("caption drafts preserve valid edits while discarding extra fields", () => {
  assert.deepEqual(validateCaptionDraft({ ...draft, words: [{ ...draft.words[0], extra: "ignored" }] }).words,
    [{ word: "Hello", start: 0.1, end: 0.5 }]);
});

test("caption drafts reject malformed and excessive input", () => {
  assert.equal(validateCaptionDraft({ ...draft, words: [{ word: "x", start: 2, end: 1 }] }), null);
  assert.equal(validateCaptionDraft({ ...draft, words: Array(20_001).fill(draft.words[0]) }), null);
  assert.equal(validateCaptionDraft({ ...draft, textColor: "not-a-color" }), null);
  assert.equal(validateCaptionDraft({ ...draft, syncOffset: 2 }), null);
});
