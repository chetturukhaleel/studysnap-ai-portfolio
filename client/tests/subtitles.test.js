import test from "node:test";
import assert from "node:assert/strict";
import { buildSubtitleContent } from "../src/media/subtitles.js";

test("browser SRT export applies offset, clamps negative time, and groups words", () => {
  const output = buildSubtitleContent([
    { word: "one", start: 0.1, end: 0.5 },
    { word: "two", start: 0.45, end: 0.8 },
    { word: "three", start: 0.82, end: 1.1 },
    { word: "four", start: 2, end: 2.4 },
  ], "srt", 0.2);
  assert.match(output, /00:00:00,000 --> 00:00:00,900\none two three/);
  assert.match(output, /2\n00:00:01,800 --> 00:00:02,200\nfour/);
});

test("browser VTT export has a valid header and dot millisecond separator", () => {
  const output = buildSubtitleContent([{ word: "Ready", start: 4.25, end: 4.8 }], "vtt");
  assert.equal(output, "WEBVTT\n\n00:00:04.250 --> 00:00:04.800\nReady\n");
});
