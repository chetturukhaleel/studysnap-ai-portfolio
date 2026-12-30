import test from "node:test";
import assert from "node:assert/strict";
import { canUseLocalNotesFallback, renderExtractiveNotes, renderLocalExcerptNotes } from "../src/services/notes.service.js";

test("notes retain only excerpts found in the original transcript", () => {
  const source = "Welcome to StudySnap. A database stores structured information.";
  const raw = JSON.stringify({ keyPoints: ["A database stores structured information.", "StudySnap is a database."], summary: [], detailedNotes: [] });
  const notes = renderExtractiveNotes(raw, source);
  assert.match(notes, /A database stores structured information/);
  assert.doesNotMatch(notes, /StudySnap is a database/);
});

test("notes reject invalid JSON and outputs with no matching source text", () => {
  assert.throws(() => renderExtractiveNotes("not json", "some source text"), /invalid notes JSON/);
  assert.throws(() => renderExtractiveNotes(JSON.stringify({ keyPoints: ["invented information"] }), "some source text"), /no notes excerpts/);
});

test("local notes fallback contains only verbatim source excerpts and handles unpunctuated speech", () => {
  const source = "The first idea is grounded. The second idea is measurable. The final idea is useful.";
  const notes = renderLocalExcerptNotes(source);
  assert.match(notes, /Verbatim Source Excerpts \(local fallback\)/);
  assert.match(notes, /AI notes generation was unavailable/);
  assert.match(notes, /The first idea is grounded\./);
  assert.match(notes, /The final idea is useful\./);
  assert.doesNotMatch(notes, /The first idea leads to the final idea/);

  const unpunctuated = "A".repeat(40);
  assert.match(renderLocalExcerptNotes(unpunctuated), /A{40}/);
});

test("local notes fallback is limited to transient provider failures", () => {
  assert.equal(canUseLocalNotesFallback({ status: 429 }), true);
  assert.equal(canUseLocalNotesFallback({ status: 503 }), true);
  assert.equal(canUseLocalNotesFallback({ name: "TimeoutError" }), true);
  assert.equal(canUseLocalNotesFallback({ code: "ECONNRESET" }), true);
  assert.equal(canUseLocalNotesFallback({ status: 401 }), false);
  assert.equal(canUseLocalNotesFallback(new Error("invalid response")), false);
});
