import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { buildYtDlpArgs, resolveYtDlpBinary } from "../src/services/youtube.service.js";

test("youtube downloads pass configured FFmpeg and output paths as separate arguments", () => {
  const args = buildYtDlpArgs("https://youtu.be/abcdefghijk", "/tmp/test output.mp4", "/tmp/ffmpeg path/ffmpeg", 500000);
  assert.equal(args[args.indexOf("--ffmpeg-location") + 1], "/tmp/ffmpeg path/ffmpeg");
  assert.equal(args[args.indexOf("-o") + 1], "/tmp/test output.mp4");
  assert.equal(args[args.indexOf("--max-filesize") + 1], "500000");
  assert.equal(args[args.indexOf("--js-runtimes") + 1], "node");
  assert.equal(args.at(-1), "https://youtu.be/abcdefghijk");
});

test("YouTube downloader prefers the pinned app-local executable when configured", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "studysnap-ytdlp-path-"));
  const executable = path.join(dir, "yt-dlp");
  const previous = process.env.YTDLP_PATH;
  try {
    await fs.writeFile(executable, "test executable");
    process.env.YTDLP_PATH = executable;
    assert.equal(resolveYtDlpBinary(), executable);
  } finally {
    if (previous === undefined) delete process.env.YTDLP_PATH;
    else process.env.YTDLP_PATH = previous;
    await fs.rm(dir, { recursive: true, force: true });
  }
});
