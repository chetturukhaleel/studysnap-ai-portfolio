import crypto from "crypto";
import fs from "fs/promises";
import Job from "../models/job.model.js";
import jobManager from "../jobs/jobManager.js";
import { downloadYouTubeVideo } from "../services/youtube.service.js";
import { isDbConnected } from "../utils/db.js";
import { validateYouTubeUrl } from "../utils/urlValidator.js";
import { validateVideoFile } from "../services/mediaValidation.service.js";

function ensureDb(res) {
  if (!isDbConnected()) {
    res.status(503).json({
      error: "Database is not connected. Configure MONGODB_URI to process new uploads, or explore Sample Mode.",
    });
    return false;
  }
  return true;
}

export const startProcess = async (req, res, next) => {
  try {
    if (!ensureDb(res)) {
      if (req.file?.path) await fs.unlink(req.file.path).catch(() => {});
      return;
    }
    const file = req.file;
    if (!file) return res.status(400).json({ error: "Video file is required" });
    await validateVideoFile(file.path);

    const jobId = crypto.randomUUID();
    const absolutePath = file.path.replace(/\\/g, "/");

    await Job.create({
      jobId,
      type: "file",
      originalFileName: file.originalname || "uploaded-video.mp4",
      filePath: absolutePath,
      status: "queued",
      progress: 0,
    });

    // Do not start CPU/memory-heavy media work until the upload receipt is
    // flushed. On constrained hosts the old ordering could let a worker
    // restart interrupt the request that was supposed to return this job ID.
    res.once("finish", () => {
      console.info("[upload-response-finished]", JSON.stringify({
        jobId,
        status: res.statusCode,
        bytes: file.size,
        mediaType: file.mimetype,
      }));
      jobManager.enqueueJob(jobId);
    });
    return res.status(201).json({ success: true, jobId });
  } catch (err) {
    if (req.file?.path) await fs.unlink(req.file.path).catch(() => {});
    return next(err);
  }
};

export const startProcessFromURL = async (req, res, next) => {
  try {
    if (!ensureDb(res)) return;
    const { url } = req.body || {};
    const check = validateYouTubeUrl(url);
    if (!check.valid) {
      return res.status(400).json({ error: check.error });
    }

    const jobId = crypto.randomUUID();

    await Job.create({
      jobId,
      type: "url",
      sourceUrl: check.url,
      originalFileName: "YouTube Video",
      filePath: null,
      status: "downloading",
      progress: 0,
    });

    // Start the external downloader after the accepted response is flushed.
    // Keep the existing safe execFile implementation and durable job record.
    res.once("finish", () => {
      console.info("[youtube-download-accepted]", JSON.stringify({ jobId }));
      void (async () => {
        try {
          const absolutePath = await downloadYouTubeVideo(check.url, jobId);
          await Job.updateOne(
            { jobId },
            { filePath: absolutePath, status: "queued", progress: 5 }
          );
          jobManager.enqueueJob(jobId);
        } catch (err) {
          console.error("YouTube download failed:", err.message);
          await Job.updateOne(
            { jobId },
            { status: "failed", error: err.message }
          );
        }
      })();
    });

    return res.status(202).json({
      success: true,
      jobId,
      message: "YouTube download started",
    });
  } catch (err) {
    return next(err);
  }
};
