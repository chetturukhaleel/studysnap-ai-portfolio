import test from "node:test";
import assert from "node:assert/strict";
import { canFallbackGroqFlashcards, validateFlashcards } from "../src/services/flashcard.service.js";

const source = "A database stores structured information. Captions show spoken words at the right time.";

test("accepts only bounded flashcards with exact source excerpts and removes duplicates", () => {
  const cards = validateFlashcards({ cards: [
    { front: "What does a database store?", back: "Structured information.", evidence: "A database stores structured information." },
    { front: "What stores structured information?", back: "A medical database stores structured information.", evidence: "A database stores structured information." },
    { front: "What does it store?", back: "Structured information for every medical patient.", evidence: "A database stores structured information." },
    { front: "what does a database store?", back: "Repeated.", evidence: "A database stores structured information." },
    { front: "Invented?", back: "Fabricated", evidence: "A database stores medical records." },
    { front: "No evidence", back: "No source", evidence: "" },
  ] }, source);
  assert.equal(cards.length, 1);
  assert.equal(cards[0].sourceQuote, "A database stores structured information.");
});

test("rejects an answer that only repeats the question wording, and deduplicates normalized questions", () => {
  const cards = validateFlashcards({ cards: [
    { front: "What is the most popular programming language?", back: "most popular programming language", evidence: "Python is the most popular programming language." },
    { front: "What is the most popular programming language?", back: "Python", evidence: "Python is the most popular programming language." },
    { front: "what   is the most popular programming language", back: "Python", evidence: "Python is the most popular programming language." },
  ] }, "Python is the most popular programming language.");
  assert.equal(cards.length, 1);
  assert.equal(cards[0].back, "Python");
});

test("allows an answer to reuse a topic noun when it adds the source-grounded fact", () => {
  const source = "Python programming language is widely used by beginners.";
  const cards = validateFlashcards([{ front: "Which programming language is widely used by beginners?", back: "Python programming language", evidence: source }], source);
  assert.equal(cards.length, 1);
});

test("rejects malformed flashcard output", () => {
  assert.deepEqual(validateFlashcards({ cards: "not an array" }, source), []);
  assert.deepEqual(validateFlashcards([{ front: "Q", back: "A", evidence: "not in the source" }], source), []);
});

test("flashcard provider fallback is limited to model or structured-output failures", () => {
  assert.equal(canFallbackGroqFlashcards({ status: 400, error: { error: { code: "json_validate_failed" } } }), true);
  assert.equal(canFallbackGroqFlashcards({ status: 404, error: { error: { code: "model_not_found" } } }), true);
  assert.equal(canFallbackGroqFlashcards({ code: "ai_output_invalid" }), true);
  assert.equal(canFallbackGroqFlashcards({ status: 400 }), false, "unclassified bad requests must not trigger another provider request");
  assert.equal(canFallbackGroqFlashcards({ status: 404 }), false, "unclassified not-found errors must not trigger another provider request");
  assert.equal(canFallbackGroqFlashcards({ status: 429 }), false, "quota failures must not trigger a second provider request");
  assert.equal(canFallbackGroqFlashcards({ status: 503 }), false, "service failures must not trigger a second provider request");
});
