import test from "node:test";
import assert from "node:assert/strict";
import { canSendDirectlyToGroq } from "../src/services/whisper.service.js";

test("small media types documented by Groq can bypass FFmpeg audio extraction", () => {
  for (const ext of [".mp4", ".webm", ".m4a", ".mp3", ".wav", ".flac", ".ogg", ".mpeg", ".mpga"]) {
    assert.equal(canSendDirectlyToGroq(`/tmp/lecture${ext}`, 4_000_000), true, ext);
  }
});

test("unsupported, empty and over-limit media retains the FFmpeg audio extraction path", () => {
  assert.equal(canSendDirectlyToGroq("/tmp/lecture.mov", 4_000_000), false);
  assert.equal(canSendDirectlyToGroq("/tmp/lecture.mp4", 0), false);
  assert.equal(canSendDirectlyToGroq("/tmp/lecture.mp4", 24 * 1024 * 1024 + 1), false);
});

test("direct small-video upload is opt-in because it trades FFmpeg CPU for more network bytes", () => {
  assert.equal(canSendDirectlyToGroq("/tmp/lecture.mp4", 1_000_000, 0), false);
  assert.equal(canSendDirectlyToGroq("/tmp/lecture.mp4", 1_000_000, 24 * 1024 * 1024), true);
});
