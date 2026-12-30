import test from "node:test";
import assert from "node:assert/strict";
import { validateYouTubeUrl } from "../src/utils/urlValidator.js";

test("accepts standard YouTube video URLs", () => {
  assert.equal(validateYouTubeUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ").valid, true);
  assert.equal(validateYouTubeUrl("https://youtu.be/dQw4w9WgXcQ").valid, true);
  assert.equal(validateYouTubeUrl("https://youtube.com/shorts/abcDEF_123").valid, true);
  assert.equal(validateYouTubeUrl("https://m.youtube.com/live/xyz789-AB").valid, true);
});

test("rejects command injection payloads", () => {
  assert.equal(validateYouTubeUrl('https://youtube.com/watch?v=dQw4w9WgXcQ" && rm -rf /').valid, false);
  assert.equal(validateYouTubeUrl("https://youtube.com/watch?v=$(whoami)").valid, false);
  assert.equal(validateYouTubeUrl("https://youtu.be/abc;id").valid, false);
});

test("rejects non-YouTube hosts, bad schemes, and credentials", () => {
  assert.equal(validateYouTubeUrl("https://evil.com/watch?v=dQw4w9WgXcQ").valid, false);
  assert.equal(validateYouTubeUrl("file:///etc/passwd").valid, false);
  assert.equal(validateYouTubeUrl("javascript:alert(1)").valid, false);
  assert.equal(validateYouTubeUrl("https://user:pass@www.youtube.com/watch?v=dQw4w9WgXcQ").valid, false);
  assert.equal(validateYouTubeUrl("not a url").valid, false);
  assert.equal(validateYouTubeUrl("").valid, false);
});
