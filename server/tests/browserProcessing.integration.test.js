import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import mongoose from "mongoose";
import sharp from "sharp";

test("browser-first multipart does not invent a slide PDF when classification is unavailable", {
  skip: !process.env.TEST_MONGODB_URI,
}, async (t) => {
  const uri = new URL(process.env.TEST_MONGODB_URI);
  assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(uri.hostname), "test database must be local");
  assert.match(uri.pathname, /test/i, "test database name must contain 'test'");
  const uploadDir = await fs.mkdtemp(path.join(os.tmpdir(), "studysnap-browser-job-"));
  const sourceAudioDir = await fs.mkdtemp(path.join(os.tmpdir(), "studysnap-browser-audio-"));
  const previous = Object.fromEntries(["NODE_ENV", "RENDER", "HOST", "PORT", "UPLOAD_DIR", "CLIENT_DIST_DIR", "SLIDE_CLASSIFIER_PROVIDER", "GROQ_API_KEY", "GEMINI_API_KEY"].map((key) => [key, process.env[key]]));
  Object.assign(process.env, {
    NODE_ENV: "test",
    HOST: "127.0.0.1",
    PORT: "0",
    UPLOAD_DIR: uploadDir,
    SLIDE_CLASSIFIER_PROVIDER: "gemini",
    GROQ_API_KEY: "",
    GEMINI_API_KEY: "",
  });
  delete process.env.RENDER;
  const [{ default: app }, { default: Job }] = await Promise.all([
    import("../src/app.js?browser-processing-integration"),
    import("../src/models/job.model.js"),
  ]);
  let server;
  const jobId = `test-${randomUUID()}`;
  t.after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (mongoose.connection.readyState) {
      await Job.deleteOne({ jobId }).catch(() => {});
      await mongoose.disconnect();
    }
    await fs.rm(uploadDir, { recursive: true, force: true });
    await fs.rm(sourceAudioDir, { recursive: true, force: true });
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  await mongoose.connect(process.env.TEST_MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
  server = await new Promise((resolve) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
  });
  const frame = await sharp({ create: { width: 640, height: 360, channels: 3, background: "#1e3a8a" } }).jpeg().toBuffer();
  const fixture = path.resolve("../qa-evidence/media/captioned-controlled-e2e.mp4");
  const audioPath = path.join(sourceAudioDir, "controlled-audio.mp3");
  execFileSync("ffmpeg", ["-v", "error", "-i", fixture, "-vn", "-ac", "1", "-ar", "16000", "-b:a", "48k", audioPath]);
  const audio = await fs.readFile(audioPath);
  const form = new FormData();
  form.append("frames", new Blob([frame], { type: "image/jpeg" }), "frame-0000.jpg");
  form.append("audio", new Blob([audio], { type: "audio/mpeg" }), "audio.mp3");
  form.append("durationSeconds", "10");
  form.append("frameTimesSeconds", "[0.1]");
  form.append("originalFileName", "controlled browser fixture.mp4");
  form.append("clientMetrics", JSON.stringify({ extractionMs: 200, frameExtractionMs: 120, audioExtractionMs: 80 }));

  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/process/browser`, { method: "POST", body: form });
  if (response.status !== 201) throw new Error(`Browser upload returned HTTP ${response.status}: ${await response.text()}`);
  const accepted = await response.json();
  assert.equal(accepted.processingMode, "browser");
  assert.ok(accepted.jobId);

  let job;
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    job = await Job.findOne({ jobId: accepted.jobId }).lean();
    if (["done", "partial", "failed"].includes(job?.status)) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.equal(job.status, "partial", JSON.stringify({ status: job.status, error: job.error, warnings: job.warnings }));
  assert.equal(job.filePath, null, "the browser endpoint must not retain the source video");
  assert.equal(job.processingMode, "browser");
  assert.equal(job.clientMetrics.extractionMs, 200);
  assert.equal(job.inputFramePaths.length, 0, "temporary upload references should be cleared after processing");
  assert.equal(job.audioPath, null);
  assert.equal((await fs.readdir(uploadDir)).some((name) => name.endsWith(".mp3")), false, "temporary compressed audio should be deleted after transcription attempt");
  assert.equal(job.framesPath.length, 0, "unclassified frames must not be presented as extracted slides");
  assert.equal(job.slidesPdf, null, "a PDF must not be reported when no slide was classified");
  assert.ok(job.warnings.some((warning) => /slide classification failed/i.test(warning)));
  assert.ok(job.warnings.some((warning) => /PDF could not be generated/i.test(warning)));
  assert.ok(job.stageMetrics.some((stage) => stage.stage === "slide_classification"));
  assert.equal(job.stageMetrics.some((stage) => stage.stage === "pdf_generation" && stage.status === "succeeded"), false);
  assert.ok(job.completedAt);
  await assert.rejects(fs.access(path.join(uploadDir, "slides", job.jobId, `${job.jobId}-slides.pdf`)));
});
