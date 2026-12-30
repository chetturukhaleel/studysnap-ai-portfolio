import { test, expect } from "@playwright/test";
import { Buffer } from "node:buffer";
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../");
const fixturePath = path.join(root, "qa-evidence/media/captioned-controlled-e2e.mp4");

function decodeJpegToRgb(jpeg) {
  return execFileSync("ffmpeg", ["-v", "error", "-i", "pipe:0", "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1"], { input: jpeg, maxBuffer: 8 * 1024 * 1024 });
}

function meanAbsoluteDifference(left, right) {
  if (left.length !== right.length) throw new Error("Frame dimensions do not match the reference.");
  let total = 0;
  for (let index = 0; index < left.length; index += 1) total += Math.abs(left[index] - right[index]);
  return total / left.length;
}

test("extracts compressed, timestamped browser frames and MP3 while preserving frame quality", async ({ page }) => {
  const fixture = await fs.readFile(fixturePath);
  await page.goto("http://127.0.0.1:4173/", { waitUntil: "domcontentloaded" });
  let uploadBody;
  await page.route("**/api/process/browser", async (route) => {
    uploadBody = route.request().postDataBuffer();
    await route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ success: true, jobId: "browser-fixture" }) });
  });
  const result = await page.evaluate(async (bytes) => {
    const { extractBrowserMedia } = await import("/src/media/browserMedia.js");
    const file = new File([new Uint8Array(bytes)], "controlled.mp4", { type: "video/mp4" });
    const media = await extractBrowserMedia(file);
    const { submitBrowserMedia } = await import("/src/api/client.js");
    const submission = await submitBrowserMedia({ ...media, originalFileName: file.name });
    const images = await Promise.all(media.frames.map(async (frame) => Array.from(new Uint8Array(await frame.blob.arrayBuffer()))));
    return {
      durationSeconds: media.durationSeconds,
      width: media.width,
      height: media.height,
      frameTimes: media.frames.map((frame) => frame.timeSeconds),
      images,
      audioBytes: media.audio ? Array.from(new Uint8Array(await media.audio.arrayBuffer())) : [],
      metrics: media.clientMetrics,
      jobId: submission.jobId,
    };
  }, [...fixture]);

  expect(result.durationSeconds).toBeCloseTo(7.708, 2);
  expect(result.frameTimes).toEqual([0.1, 2, 4, 6]);
  expect(result.width).toBe(640);
  expect(result.height).toBe(360);
  expect(result.audioBytes.length).toBeGreaterThan(10_000);
  expect(result.metrics.extractionMs).toBeGreaterThan(0);
  expect(result.jobId).toBe("browser-fixture");
  expect(uploadBody).toBeTruthy();
  expect(uploadBody.includes(Buffer.from("frame-0000.jpg"))).toBe(true);
  expect(uploadBody.includes(Buffer.from("audio.mp3"))).toBe(true);
  expect(uploadBody.includes(fixture)).toBe(false);
  expect(uploadBody.length).toBeLessThan(fixture.length);

  const sourceRaw = execFileSync("ffmpeg", [
    "-v", "error", "-i", fixturePath, "-vf", "fps=0.5", "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1",
  ], { maxBuffer: 32 * 1024 * 1024 });
  const frameSize = result.width * result.height * 3;
  const differences = result.images.map((bytes, index) => {
    const browserRaw = decodeJpegToRgb(Buffer.from(bytes));
    const sourceRawFrame = sourceRaw.subarray(index * frameSize, (index + 1) * frameSize);
    return meanAbsoluteDifference(browserRaw, sourceRawFrame);
  });
  expect(differences.every((difference) => difference < 18)).toBe(true);

  const scratch = await fs.mkdtemp(path.join(os.tmpdir(), "studysnap-browser-media-"));
  try {
    const audioPath = path.join(scratch, "audio.mp3");
    await fs.writeFile(audioPath, Buffer.from(result.audioBytes));
    const audioInfo = execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_name,sample_rate,channels", "-of", "json", audioPath], { encoding: "utf8" });
    const streams = JSON.parse(audioInfo).streams;
    expect(streams).toHaveLength(1);
    expect(streams[0]).toMatchObject({ codec_name: "mp3", sample_rate: "16000", channels: 1 });
  } finally {
    await fs.rm(scratch, { recursive: true, force: true });
  }
  console.info("browser-media-benchmark", JSON.stringify({ extractionMs: result.metrics.extractionMs, frameCount: result.frameTimes.length, frameMeanAbsoluteDifference: differences, audioBytes: result.audioBytes.length }));
});

test("handles silent video and cancellation without retaining an extraction lock", async ({ page }) => {
  const fixture = await fs.readFile(fixturePath);
  const scratch = await fs.mkdtemp(path.join(os.tmpdir(), "studysnap-browser-silent-"));
  const silentPath = path.join(scratch, "silent.mp4");
  try {
    execFileSync("ffmpeg", ["-v", "error", "-i", fixturePath, "-an", "-c:v", "copy", "-movflags", "+faststart", silentPath]);
    const silentBytes = await fs.readFile(silentPath);
    await page.goto("http://127.0.0.1:4173/", { waitUntil: "domcontentloaded" });
    const silent = await page.evaluate(async (bytes) => {
      const { extractBrowserMedia } = await import("/src/media/browserMedia.js");
      const media = await extractBrowserMedia(new File([new Uint8Array(bytes)], "silent.mp4", { type: "video/mp4" }));
      return { frames: media.frames.length, audioBytes: media.audioBytes, durationSeconds: media.durationSeconds };
    }, [...silentBytes]);
    expect(silent.frames).toBeGreaterThan(0);
    expect(silent.audioBytes).toBe(0);

    const canceled = await page.evaluate(async (bytes) => {
      const { extractBrowserMedia } = await import("/src/media/browserMedia.js");
      const controller = new AbortController();
      try {
        await extractBrowserMedia(new File([new Uint8Array(bytes)], "controlled.mp4", { type: "video/mp4" }), {
          signal: controller.signal,
          onProgress: ({ stage }) => { if (stage === "frames") controller.abort(); },
        });
        return "completed";
      } catch (error) {
        return error.name;
      }
    }, [...fixture]);
    expect(canceled).toBe("AbortError");
    const retry = await page.evaluate(async (bytes) => {
      const { extractBrowserMedia } = await import("/src/media/browserMedia.js");
      return (await extractBrowserMedia(new File([new Uint8Array(bytes)], "controlled.mp4", { type: "video/mp4" }))).frames.length;
    }, [...fixture]);
    expect(retry).toBe(4);
  } finally {
    await fs.rm(scratch, { recursive: true, force: true });
  }
});
