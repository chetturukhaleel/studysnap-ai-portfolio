import fs from "fs";
import path from "path";
import ffmpeg from "fluent-ffmpeg";
import { randomUUID } from "node:crypto";
import { FRAMES_DIR } from "../utils/storage.js";
import { runFfmpeg } from "../utils/runFfmpeg.js";
import { runSubprocess } from "../utils/runSubprocess.js";
import { trackSubprocess } from "../utils/subprocessLifecycle.js";
import { getEnv } from "../config/env.js";

export function sampleFpsForDuration(requestedFps, durationSeconds, maxFrames = 150) {
  const fps = Number(requestedFps);
  const duration = Number(durationSeconds);
  const limit = Number(maxFrames);
  if (!Number.isFinite(fps) || fps <= 0 || !Number.isFinite(duration) || duration <= 0 ||
      !Number.isFinite(limit) || limit <= 0) {
    throw new Error("Valid frame sampling limits are required");
  }
  // Keep the full video's timeline represented while bounding CLIP/OCR work.
  return Math.min(fps, limit / duration);
}

async function readDurationSeconds(videoPath) {
  const result = await runSubprocess(process.env.FFPROBE_PATH || "ffprobe", [
    "-v", "error", "-show_entries", "format=duration",
    "-of", "default=noprint_wrappers=1:nokey=1", videoPath,
  ], { timeoutMs: 15_000, captureStdout: true });
  const duration = Number(result.stdout.trim());
  if (!Number.isFinite(duration) || duration <= 0) throw new Error("Could not read video duration");
  return duration;
}

export function listFrameFiles(framesDir) {
  if (!framesDir || !fs.existsSync(framesDir)) return [];
  return fs
    .readdirSync(framesDir)
    .filter((f) => /\.(jpg|jpeg|png)$/i.test(f))
    .sort()
    .map((f) => path.join(framesDir, f));
}

export async function extractFrames(videoPath, jobId, { fps = 0.5 } = {}) {
  const safeFps = Number.isFinite(Number(fps)) && Number(fps) > 0 && Number(fps) <= 5 ? Number(fps) : 0.5;
  const video = path.resolve(videoPath).replace(/\\/g, "/");
  if (!fs.existsSync(video)) {
    throw new Error(`Video file not found: ${video}`);
  }

  const { maxSlideCandidates } = getEnv();
  const durationSeconds = await readDurationSeconds(video);
  const effectiveFps = sampleFpsForDuration(safeFps, durationSeconds, maxSlideCandidates);

  const jobRoot = path.join(FRAMES_DIR, jobId);
  // Keep each extraction separate so a failed retry cannot destroy prior frames.
  const fpsFolder = path.join(jobRoot, `fps-${randomUUID()}`);
  fs.mkdirSync(fpsFolder, { recursive: true });

  const fpsPattern = path.join(fpsFolder, "frame-%04d.jpg");

  let frames;
  const untrack = trackSubprocess(() => {});
  try {
    await runFfmpeg(ffmpeg(video)
        .outputOptions(["-vf", `fps=${effectiveFps},scale=1280:-1`, "-q:v", "2"])
        .output(fpsPattern));

    frames = listFrameFiles(fpsFolder);
    if (frames.length === 0) throw new Error("No frames could be extracted from the video");
  } catch (error) {
    await fs.promises.rm(fpsFolder, { recursive: true, force: true });
    throw error;
  } finally {
    untrack();
  }

  console.log(`✅ Extracted ${frames.length} frames for job ${jobId}`);
  return fpsFolder.replace(/\\/g, "/");
}
