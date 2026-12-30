import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { classifyFrameBatches } from "../src/services/geminiSlideClassifier.service.js";
import { rejectLowConfidenceTextFrame } from "../src/services/frameClassifier.service.js";

test("Gemini Vision batches compressed frames and validates its structured classifications", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "studysnap-gemini-slides-"));
  try {
    const files = [];
    for (let i = 0; i < 3; i++) {
      const file = path.join(dir, `frame-${i}.jpg`);
      await sharp({ create: { width: 640, height: 360, channels: 3, background: i ? "#777777" : "#ffffff" } }).jpeg().toFile(file);
      files.push(file);
    }
    const requests = [];
    const client = { models: { generateContent: async (request) => {
      requests.push(request);
      return { text: JSON.stringify({ frames: [
        { index: 0, isSlide: true, confidence: 0.9 },
        { index: 1, isSlide: true, confidence: 0.4 },
      ] }) };
    } } };
    const result = await classifyFrameBatches(files, { client, model: "test-vision", batchSize: 2, timeoutMs: 1000 });
    assert.equal(requests.length, 2);
    assert.equal(requests[0].contents[0].parts.length, 3);
    assert.equal(requests[0].contents[0].parts[1].inlineData.mimeType, "image/jpeg");
    assert.equal(result.results[0].keep, true);
    assert.equal(result.results[1].keep, false);
    assert.equal(result.results[2].keep, true);
    assert.equal(result.stats.batches, 2);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("Gemini Vision rejects malformed provider output instead of treating it as success", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "studysnap-gemini-invalid-"));
  const file = path.join(dir, "frame.jpg");
  try {
    await sharp({ create: { width: 100, height: 100, channels: 3, background: "#fff" } }).jpeg().toFile(file);
    const client = { models: { generateContent: async () => ({ text: "not-json" }) } };
    await assert.rejects(classifyFrameBatches([file], { client }), /invalid slide-classification JSON/);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("rejects noisy low-confidence text overlays but preserves diagrams and readable slides", () => {
  assert.equal(rejectLowConfidenceTextFrame({ confidence: 42, wordCount: 8 }), true);
  assert.equal(rejectLowConfidenceTextFrame({ confidence: 72, wordCount: 8 }), false);
  assert.equal(rejectLowConfidenceTextFrame({ confidence: 10, wordCount: 3 }), false);
  assert.equal(rejectLowConfidenceTextFrame({ confidence: 0, wordCount: 0 }), false);
});
