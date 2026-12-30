import express from "express";
import fs from "fs";
import path from "path";
import Job from "../models/job.model.js";
import { DEMO_JOB, DEMO_JOB_ID } from "../data/demoJob.js";
import { isDbConnected } from "../utils/db.js";
import { requireValidJobId } from "../middleware/validate.js";
import { UPLOAD_DIR, FRAMES_DIR, SLIDES_DIR, resolveWithinDir } from "../utils/storage.js";

const router = express.Router();

// GET /api/jobs — list recent jobs (always includes clearly marked demo job)
router.get("/", async (_req, res, next) => {
  try {
    const demoSummary = {
      jobId: DEMO_JOB.jobId,
      isDemo: true,
      type: DEMO_JOB.type,
      processingMode: "sample",
      originalFileName: DEMO_JOB.originalFileName,
      status: DEMO_JOB.status,
      progress: DEMO_JOB.progress,
      hasNotes: true,
      hasTranscript: true,
      hasSlidesPdf: false,
      flashcardsCount: DEMO_JOB.flashcards.length,
      createdAt: DEMO_JOB.createdAt,
    };

    if (!isDbConnected()) {
      return res.json({ dbConnected: false, jobs: [demoSummary] });
    }

    const mapped = await Job.aggregate([
      { $sort: { createdAt: -1 } },
      { $limit: 50 },
      { $project: {
        jobId: 1,
        isDemo: { $literal: false },
        type: 1,
        processingMode: { $ifNull: ["$processingMode", "server"] },
        originalFileName: { $let: {
          vars: {
            fileName: { $trim: { input: { $ifNull: ["$originalFileName", ""] } } },
            sourceUrl: { $trim: { input: { $ifNull: ["$sourceUrl", ""] } } },
          },
          in: { $cond: [
            { $gt: [{ $strLenCP: "$$fileName" }, 0] }, "$$fileName",
            { $cond: [{ $gt: [{ $strLenCP: "$$sourceUrl" }, 0] }, "$$sourceUrl", "Untitled Video"] },
          ] },
        } },
        status: 1,
        progress: 1,
        // Match the application's finalNotes || notes fallback even when
        // finalNotes exists as an empty string on older records.
        hasNotes: { $or: [
          { $gt: [{ $strLenCP: { $trim: { input: { $ifNull: ["$finalNotes", ""] } } } }, 0] },
          { $gt: [{ $strLenCP: { $trim: { input: { $ifNull: ["$notes", ""] } } } }, 0] },
        ] },
        hasTranscript: { $gt: [{ $strLenCP: { $trim: { input: { $ifNull: ["$transcript", ""] } } } }, 0] },
        hasSlidesPdf: { $and: [{ $ne: ["$slidesPdf", null] }, { $ne: ["$slidesPdf", ""] }] },
        flashcardsCount: { $size: { $ifNull: ["$flashcards", []] } },
        error: { $ifNull: ["$error", null] },
        createdAt: 1,
      } },
    ]);

    return res.json({ dbConnected: true, jobs: [demoSummary, ...mapped] });
  } catch (err) {
    return next(err);
  }
});

// DELETE /api/jobs/:jobId — remove a real job and its generated artifacts
router.delete("/:jobId", requireValidJobId("jobId"), async (req, res, next) => {
  try {
    const { jobId } = req.params;
    if (jobId === DEMO_JOB_ID) {
      return res.status(400).json({ error: "Sample demo job cannot be deleted" });
    }
    if (!isDbConnected()) {
      return res.status(503).json({ error: "Database is not connected" });
    }

    const job = await Job.findOneAndDelete({ jobId, status: { $in: ["done", "partial", "failed"] } }).lean();
    if (!job) {
      if (await Job.exists({ jobId })) {
        return res.status(409).json({ error: "Wait for the job to finish before deleting it" });
      }
      return res.status(404).json({ error: "Job not found" });
    }

    // Best-effort cleanup of job files inside UPLOAD_DIR
    try {
      if (job.filePath) {
        const videoPath = resolveWithinDir(UPLOAD_DIR, job.filePath);
        if (fs.existsSync(videoPath)) fs.unlinkSync(videoPath);
        const audioPath = videoPath.replace(/\.[^/.]+$/, "_audio.mp3");
        if (fs.existsSync(audioPath)) fs.unlinkSync(audioPath);
      }
      if (job.processingMode === "browser") {
        for (const frameUrl of job.framesPath || []) {
          if (!frameUrl.startsWith("/uploads/")) continue;
          const framePath = resolveWithinDir(UPLOAD_DIR, frameUrl.slice("/uploads/".length));
          if (fs.existsSync(framePath)) fs.unlinkSync(framePath);
        }
      }
      const framesFolder = resolveWithinDir(FRAMES_DIR, path.join(FRAMES_DIR, jobId));
      if (fs.existsSync(framesFolder)) fs.rmSync(framesFolder, { recursive: true, force: true });
      const slidesFolder = resolveWithinDir(SLIDES_DIR, path.join(SLIDES_DIR, jobId));
      if (fs.existsSync(slidesFolder)) fs.rmSync(slidesFolder, { recursive: true, force: true });
    } catch (cleanupErr) {
      console.warn("Cleanup warning for deleted job:", cleanupErr.message);
    }

    return res.json({ success: true, jobId });
  } catch (err) {
    return next(err);
  }
});

export default router;
