import test from "node:test";
import assert from "node:assert/strict";
import { isDuplicateSlide, tokenJaccardSimilarity, tokenOverlapCoefficient, tokenizeSlideText } from "../src/utils/slideSimilarity.js";

test("normalizes OCR text and measures unique token overlap", () => {
  const a = tokenizeSlideText("Arrays, Hashing & Trees");
  const b = tokenizeSlideText("arrays: hashing, trees!");
  assert.deepEqual(a, ["arrays", "hashing", "trees"]);
  assert.equal(tokenJaccardSimilarity(a, b), 1);
});

test("deduplicates near-identical imagery only when OCR strongly overlaps", () => {
  const current = { hashDistance: 10, textTokens: ["dont", "give", "up", "because", "dsa", "mindset"] };
  const retained = { textTokens: ["dont", "give", "up", "because", "dsa", "mindset", "learn"] };
  assert.equal(isDuplicateSlide(current, retained, 8), true);
  assert.equal(isDuplicateSlide({ ...current, hashDistance: 13 }, retained, 8), false);
  assert.equal(isDuplicateSlide({ ...current, textTokens: ["different", "slide", "content"] }, retained, 8), false);
  assert.equal(tokenOverlapCoefficient(["title", "same", "slide"], ["title", "same", "slide", "new", "details"]), 1);
  assert.equal(isDuplicateSlide({ hashDistance: 10, textTokens: ["title", "same", "slide"] }, { textTokens: ["title", "same", "slide", "new", "details"] }, 8), true);
});

test("keeps the existing perceptual-hash threshold when OCR is absent", () => {
  assert.equal(isDuplicateSlide({ hashDistance: 5, textTokens: [] }, { textTokens: [] }, 5), true);
  assert.equal(isDuplicateSlide({ hashDistance: 6, textTokens: [] }, { textTokens: [] }, 5), false);
});
