import test from "node:test";
import assert from "node:assert/strict";
import { sampleFpsForDuration } from "../src/services/frameExtractor.service.js";

test("frame sampling preserves requested rate for short videos", () => {
  assert.equal(sampleFpsForDuration(0.5, 120, 150), 0.5);
});

test("frame sampling caps long-video candidates without truncating the timeline", () => {
  assert.equal(sampleFpsForDuration(0.5, 600, 150), 0.25);
  assert.equal(sampleFpsForDuration(1, 1800, 150), 1 / 12);
});

test("frame sampling rejects invalid limits", () => {
  assert.throws(() => sampleFpsForDuration(0, 60, 150), /limits/);
  assert.throws(() => sampleFpsForDuration(0.5, 0, 150), /limits/);
});
