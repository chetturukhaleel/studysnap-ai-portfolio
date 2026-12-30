import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import Job from "../models/job.model.js";
import jobManager from "../jobs/jobManager.js";
import { isDbConnected } from "../utils/db.js";

const MAX_TOTAL_BYTES = 42 * 1024 * 1024;
const MAX_FRAME_BYTES = 1_250_000;
const MAX_FRAMES = 120;
const MAX_AUDIO_BYTES = 24 * 1024 * 1024;
const MAX_DURATION_SECONDS = 20 * 60;

const filesFromRequest = (req) => [...(req.files?.frames || []), ...(req.files?.audio || [])];
const cleanupFiles = async (files) => Promise.all(files.map((file) => fs.unlink(file.path).catch(() => {})));

function badRequest(message) {
  const error = new Error(message);
  error.status = 400;
  return error;
}

export async function startBrowserProcess(req, res, next) {
  const files = filesFromRequest(req);
  let createdJobId = null;
  try {
    if (!isDbConnected()) {
      await cleanupFiles(files);
      return res.status(503).json({ error: "Database is not connected. Browser media was discarded; retry when StudySnap is online." });
    }
    const frames = req.files?.frames || [];
    const audio = req.files?.audio || [];
    if (frames.length < 1 || frames.length > MAX_FRAMES || audio.length > 1) {
      throw badRequest("Browser processing requires 1–120 JPEG frames and at most one MP3 audio file.");
    }
    if (audio.length === 1 && audio[0].size > MAX_AUDIO_BYTES) throw badRequest("Compressed audio exceeds the 24 MB limit.");
    const totalBytes = files.reduce((total, file) => total + file.size, 0);
    if (totalBytes > MAX_TOTAL_BYTES) throw badRequest("Browser media exceeds the 42 MB combined upload budget.");

    const durationSeconds = Number(req.body?.durationSeconds);
    if (!Number.isFinite(durationSeconds) || durationSeconds <= 0 || durationSeconds > MAX_DURATION_SECONDS) {
      throw badRequest("Video duration must be between 0 and 20 minutes for browser processing.");
    }
    let frameTimesSeconds;
    try { frameTimesSeconds = JSON.parse(req.body?.frameTimesSeconds || ""); }
    catch { throw badRequest("Frame timestamp metadata is invalid."); }
    if (!Array.isArray(frameTimesSeconds) || frameTimesSeconds.length !== frames.length ||
        frameTimesSeconds.some((time, index) => !Number.isFinite(time) || time < 0 || time >= durationSeconds ||
          (index > 0 && time <= frameTimesSeconds[index - 1]))) {
      throw badRequest("Frame timestamps must be ordered and match the uploaded frames.");
    }

    for (const frame of frames) {
      if (frame.size <= 0 || frame.size > MAX_FRAME_BYTES) throw badRequest("An extracted JPEG frame exceeds the 1.25 MB limit.");
      const image = await sharp(frame.path, { limitInputPixels: 1280 * 720 }).metadata();
      if (image.format !== "jpeg" || !image.width || !image.height || image.width > 1280 || image.height > 1280 || image.width * image.height > 1280 * 720) {
        throw badRequest("An extracted frame has invalid dimensions or encoding.");
      }
    }
    let rawClientMetrics = {};
    try { rawClientMetrics = JSON.parse(req.body?.clientMetrics || "{}"); } catch { throw badRequest("Browser timing metadata is invalid."); }
    const clientMetrics = {};
    for (const key of ["extractionMs", "frameExtractionMs", "audioExtractionMs"]) {
      const value = Number(rawClientMetrics[key]);
      if (Number.isFinite(value) && value >= 0 && value <= 3_600_000) clientMetrics[key] = Math.round(value);
    }

    const jobId = crypto.randomUUID();
    createdJobId = jobId;
    await Job.create({
      jobId,
      type: "file",
      processingMode: "browser",
      originalFileName: String(req.body?.originalFileName || "Browser processed video").slice(0, 180),
      filePath: null,
      inputFramePaths: frames.map((frame) => path.resolve(frame.path)),
      inputFrameTimesSeconds: frameTimesSeconds,
      audioPath: audio[0] ? path.resolve(audio[0].path) : null,
      clientMetrics,
      sourceDurationSeconds: durationSeconds,
      status: "queued",
      progress: 0,
    });

    res.once("finish", () => {
      console.info("[browser-media-accepted]", JSON.stringify({
        jobId,
        frameCount: frames.length,
        frameBytes: frames.reduce((total, file) => total + file.size, 0),
        audioBytes: audio[0]?.size || 0,
        totalBytes,
        durationSeconds: Math.round(durationSeconds * 100) / 100,
      }));
      jobManager.enqueueJob(jobId);
    });
    res.once("close", () => {
      if (res.writableFinished) return;
      void (async () => {
        if (createdJobId) await Job.updateOne({ jobId: createdJobId }, { status: "failed", error: "Browser upload was canceled before processing began." }).catch(() => {});
        await cleanupFiles(files);
      })();
    });
    return res.status(201).json({ success: true, jobId, processingMode: "browser" });
  } catch (error) {
    await cleanupFiles(files);
    if (createdJobId) await Job.deleteOne({ jobId: createdJobId }).catch(() => {});
    return next(error);
  }
}
