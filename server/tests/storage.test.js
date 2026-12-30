import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { resolveWithinDir, toPublicUploadUrl, UPLOAD_DIR } from "../src/utils/storage.js";

test("allows valid relative and contained absolute paths", () => {
  const rel = resolveWithinDir(UPLOAD_DIR, "src/uploads/test-video.mp4");
  assert.equal(rel, path.join(UPLOAD_DIR, "test-video.mp4"));

  const abs = resolveWithinDir(UPLOAD_DIR, path.join(UPLOAD_DIR, "frames", "a.jpg"));
  assert.equal(abs, path.join(UPLOAD_DIR, "frames", "a.jpg"));
});

test("blocks directory traversal and sibling prefix tricks", () => {
  assert.throws(() => resolveWithinDir(UPLOAD_DIR, "../../etc/passwd"), /Access denied/);
  assert.throws(() => resolveWithinDir(UPLOAD_DIR, "/etc/passwd"), /Access denied/);
  assert.throws(() => resolveWithinDir(UPLOAD_DIR, UPLOAD_DIR + "-evil/file.mp4"), /Access denied/);
  assert.throws(() => resolveWithinDir(UPLOAD_DIR, ""), /Invalid file path/);
});

test("converts storage path to public /uploads URL", () => {
  const full = path.join(UPLOAD_DIR, "slides", "abc", "abc-slides.pdf");
  assert.equal(toPublicUploadUrl(full), "/uploads/slides/abc/abc-slides.pdf");
});
