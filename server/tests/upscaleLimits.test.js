import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";

test("image enhancer bounds dimensions and removes its temporary upload", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "studysnap-upscale-"));
  process.env.UPLOAD_DIR = dir;
  const { createUpscaleJob, getJobStatus } = await import("../src/services/upscale.service.js");
  const input = path.join(dir, "input.png");
  try {
    await sharp({ create: { width: 64, height: 36, channels: 3, background: "#345678" } }).png().toFile(input);
    const id = await createUpscaleJob(input);
    let job;
    for (let i = 0; i < 100; i++) {
      job = getJobStatus(id);
      if (["completed", "failed"].includes(job.status)) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.equal(job.status, "completed");
    assert.deepEqual(job.dimensions, { width: 3840, height: 2160 });
    // Cleanup runs in a finally callback immediately after completion.
    for (let i = 0; i < 20 && await fs.stat(input).then(() => true, () => false); i++) {
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    await assert.rejects(fs.stat(input), { code: "ENOENT" });
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
