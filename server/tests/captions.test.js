import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeCaptions,
  chunkWords,
  generateSRT,
  generateVTT,
  generateASS,
  hexToASS,
  formatSrtTimestamp,
  formatAssTimestamp,
} from "../src/utils/captions.js";
import { displayAspectRatio } from "../src/services/export.service.js";

test("normalizeCaptions preserves spoken words, resolves overlap, and applies syncOffset", () => {
  const raw = [
    { word: "um", start: 0.1, end: 0.3 },
    { word: "[music]", start: 0.4, end: 0.7 },
    { word: "Hello", start: 1.0, end: 1.6 },
    { word: "world", start: 1.5, end: 2.0 },
  ];
  const result = normalizeCaptions(raw, 0.25);
  assert.deepEqual(result.map((w) => w.word), ["um", "[music]", "Hello", "world"]);
  assert.equal(result[2].start, 0.75);
  assert.ok(result[2].end <= result[3].start);
});

test("preserves repeated words and starts a new cue across a long pause", () => {
  const words = normalizeCaptions([
    { word: "no", start: 0, end: 0.2 }, { word: "no", start: 0.22, end: 0.4 },
    { word: "um", start: 0.5, end: 0.7 }, { word: "yes", start: 2, end: 2.3 },
  ]);
  assert.deepEqual(words.map((w) => w.word), ["no", "no", "um", "yes"]);
  const chunks = chunkWords(words);
  assert.equal(chunks.length, 2);
  assert.equal(chunks[0].end, 0.7);
  assert.equal(chunks[1].start, 2);
});

test("generateSRT and generateVTT produce valid subtitle formats", () => {
  const words = normalizeCaptions([
    { word: "One", start: 0.5, end: 1.0 },
    { word: "two", start: 1.1, end: 1.5 },
    { word: "three", start: 1.6, end: 2.0 },
    { word: "four", start: 2.2, end: 2.7 },
  ]);
  const chunks = chunkWords(words, 3);
  const srt = generateSRT(chunks);
  assert.match(srt, /^1\n00:00:00,500 --> 00:00:02,000\nOne two three/m);
  assert.match(srt, /^2\n00:00:02,200 --> 00:00:02,700\nfour/m);

  const vtt = generateVTT(chunks);
  assert.match(vtt, /^WEBVTT\n\n00:00:00\.500 --> 00:00:02\.000\nOne two three/m);
});

test("generateASS escapes braces in transcript words and converts hex colors", () => {
  assert.equal(hexToASS("#FF00AA"), "&HAA00FF&");
  assert.equal(hexToASS("#0F0"), "&H00FF00&");
  assert.equal(hexToASS("invalid"), "&H00FFFF&");

  const chunks = chunkWords([{ word: "{\\b9}Safe", start: 0.0, end: 1.0 }], 3);
  const ass = generateASS(chunks, "hormozi", 48, 70, "#FACC15");
  assert.ok(ass.includes("[V4+ Styles]"));
  assert.ok(!ass.includes("{\\b9}"));
  assert.ok(ass.includes("\\b9Safe"));
});

test("ASS layout matches landscape and portrait display aspect ratios", () => {
  const chunks = chunkWords([{ word: "test", start: 0, end: 1 }]);
  const landscape = generateASS(chunks, "hormozi", 40, 68, "#FACC15", 16 / 9);
  const portrait = generateASS(chunks, "hormozi", 40, 68, "#FACC15", 9 / 16);
  assert.match(landscape, /PlayResX: 1920\nPlayResY: 1080/);
  assert.match(portrait, /PlayResX: 1080\nPlayResY: 1920/);
});

test("ASS captions reveal words only when their word timestamps begin", () => {
  const words = normalizeCaptions([
    { word: "First", start: 1, end: 1.4 },
    { word: "second", start: 1.4, end: 1.8 },
    { word: "third", start: 1.8, end: 2.2 },
  ]);
  const ass = generateASS(chunkWords(words), "minimal", 32, 68, "#FFFFFF", 16 / 9);
  const events = ass.split("\n").filter((line) => line.startsWith("Dialogue:"));
  assert.equal(events.length, 3);
  const visibleText = events.map((line) => line.slice(line.lastIndexOf(",,") + 2).replace(/\{.*?\}/g, "").trim());
  assert.deepEqual(visibleText, ["First", "First second", "First second third"]);
});

test("subtitle timestamps round cleanly across second boundaries", () => {
  assert.equal(formatSrtTimestamp(5.8), "00:00:05,800");
  assert.equal(formatSrtTimestamp(59.9996), "00:01:00,000");
  assert.equal(formatAssTimestamp(59.999), "0:01:00.00");
});

test("display aspect accounts for rotation and non-square pixels", () => {
  assert.equal(displayAspectRatio({ width: 640, height: 360, sample_aspect_ratio: "1:1" }), 16 / 9);
  assert.equal(displayAspectRatio({ width: 640, height: 360, side_data_list: [{ rotation: 90 }] }), 9 / 16);
  assert.equal(displayAspectRatio({ width: 720, height: 576, sample_aspect_ratio: "16:15" }), 4 / 3);
  assert.throws(() => displayAspectRatio({ width: 0, height: 576 }), /dimensions/);
});
