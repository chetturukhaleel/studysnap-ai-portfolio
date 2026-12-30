import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { validateVideoFile } from "../src/services/mediaValidation.service.js";

test("rejects a file that only pretends to be an MP4", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "studysnap-media-test-"));
  const file = path.join(dir, "fake.mp4");
  try {
    await fs.writeFile(file, "not a video");
    await assert.rejects(validateVideoFile(file), (error) => error.status === 400);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
