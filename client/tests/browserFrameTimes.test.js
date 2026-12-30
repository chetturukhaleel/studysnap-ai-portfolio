import test from "node:test";
import assert from "node:assert/strict";
import { browserFrameTimes } from "../src/media/browserMedia.js";

test("matches FFmpeg's half-second candidate cadence without a duration-overhang frame", () => {
  assert.deepEqual(browserFrameTimes(7.708333), [0.1, 2, 4, 6]);
  const lecture = browserFrameTimes(60.000272);
  assert.equal(lecture.length, 30);
  assert.equal(lecture[0], 0.1);
  assert.equal(lecture.at(-1), 58);
});

test("bounds very long media to the configured frame cap across the full timeline", () => {
  const times = browserFrameTimes(3600, 0.5, 120);
  assert.equal(times.length, 120);
  assert.ok(times[0] > 0);
  assert.ok(times.at(-1) < 3600);
});

test("rejects invalid frame-planning inputs", () => {
  assert.throws(() => browserFrameTimes(0), /valid video duration/);
  assert.throws(() => browserFrameTimes(10, 0), /valid video duration/);
  assert.throws(() => browserFrameTimes(10, 0.5, 0), /valid video duration/);
});
