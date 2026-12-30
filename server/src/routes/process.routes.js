import express from "express";
import path from "path";
import fs from "fs";
import { randomUUID } from "node:crypto";
import Job from "../models/job.model.js";
import { startProcess, startProcessFromURL } from "../controllers/process.controller.js";
import { startBrowserProcess } from "../controllers/browserProcess.controller.js";
import { startYouTubeGeminiAnalysis } from "../controllers/youtubeAnalysis.controller.js";
import { exportWithCaptions, buildSubtitleFile, checkLibassSupport } from "../services/export.service.js";
import { browserMediaUpload, videoUpload } from "../middleware/upload.js";
import { createRateLimiter, requireValidJobId } from "../middleware/validate.js";
import { UPLOAD_DIR, resolveWithinDir, toPublicUploadUrl } from "../utils/storage.js";
import { DEMO_JOB, DEMO_JOB_ID } from "../data/demoJob.js";
import { isDbConnected } from "../utils/db.js";
import { validateCaptionDraft } from "../utils/captionDraft.js";
import {
  createServerlessJob,
  deleteServerlessJob,
  failServerlessJob,
  getServerlessJob,
  persistServerlessFlashcards,
  persistServerlessFrames,
  regenerateServerlessNotes,
  persistServerlessTranscription,
  resumeServerlessJob,
  serverlessFrameUpload,
  streamServerlessPdf,
  completeServerlessJob,
  listServerlessJobs,
  saveServerlessCaptionDraft,
} from "../controllers/serverlessPersistence.controller.js";

const router = express.Router();
const processLimiter = createRateLimiter({ windowMs: 60_000, max: 15 });
// Browser-first jobs make multiple small, sequential requests. Their payloads
// are bounded independently by the controller; allow enough calls per minute
// for one normal job without opening the legacy full-media endpoints further.
const serverlessLimiter = createRateLimiter({ windowMs: 60_000, max: 60 });
const youtubeAnalysisLimiter = createRateLimiter({ windowMs: 60_000, max: 3, message: "Public video analysis is limited to 3 requests per minute. Retry shortly." });
const requireDatabase = (_req, res, next) => {
  if (!isDbConnected()) {
    return res.status(503).json({ error: "Database is not connected. Configure MONGODB_URI to process new uploads, or explore Sample Mode." });
  }
  return next();
};

// In-memory export job store with TTL cleanup
const exportJobs = new Map();
const EXPORT_TTL_MS = 60 * 60 * 1000;

function cleanupExportJobs() {
  const cutoff = Date.now() - EXPORT_TTL_MS;
  for (const [id, job] of exportJobs) {
    if (job.createdAt < cutoff) exportJobs.delete(id);
  }
}

// 1) UPLOAD & PROCESS
router.post("/file", processLimiter, requireDatabase, videoUpload.single("video"), startProcess);
router.post("/browser", processLimiter, requireDatabase, browserMediaUpload.fields([
  { name: "frames", maxCount: 120 },
  { name: "audio", maxCount: 1 },
]), startBrowserProcess);
router.post("/url", processLimiter, startProcessFromURL);
router.post("/url/analyze", youtubeAnalysisLimiter, requireDatabase, startYouTubeGeminiAnalysis);
router.post("/upload", processLimiter, requireDatabase, videoUpload.single("video"), startProcess);

// Lightweight persistence bridge for Vercel Hobby functions. AI inference and
// all source-media decoding stay on Vercel/browser; Render only validates and
// stores bounded JPEG batches, transcript chunks, metadata and PDF artifacts.
router.post("/serverless/jobs", serverlessLimiter, createServerlessJob);
router.get("/serverless/jobs", serverlessLimiter, listServerlessJobs);
router.get("/serverless/jobs/:jobId", serverlessLimiter, requireValidJobId("jobId"), getServerlessJob);
router.post("/serverless/jobs/:jobId/resume", serverlessLimiter, requireValidJobId("jobId"), resumeServerlessJob);
router.post("/serverless/jobs/:jobId/frames", serverlessLimiter, requireValidJobId("jobId"), serverlessFrameUpload.array("frames", 12), persistServerlessFrames);
router.post("/serverless/jobs/:jobId/transcription/:chunkIndex", serverlessLimiter, requireValidJobId("jobId"), persistServerlessTranscription);
router.post("/serverless/jobs/:jobId/complete", serverlessLimiter, requireValidJobId("jobId"), completeServerlessJob);
router.post("/serverless/jobs/:jobId/fail", serverlessLimiter, requireValidJobId("jobId"), failServerlessJob);
router.post("/serverless/jobs/:jobId/flashcards", serverlessLimiter, requireValidJobId("jobId"), persistServerlessFlashcards);
router.post("/serverless/jobs/:jobId/notes", serverlessLimiter, requireValidJobId("jobId"), regenerateServerlessNotes);
router.put("/serverless/jobs/:jobId/captions", serverlessLimiter, requireValidJobId("jobId"), saveServerlessCaptionDraft);
router.get("/serverless/jobs/:jobId/pdf", serverlessLimiter, requireValidJobId("jobId"), streamServerlessPdf);
router.delete("/serverless/jobs/:jobId", serverlessLimiter, requireValidJobId("jobId"), deleteServerlessJob);

// 2) JOB STATUS
router.get("/status/:jobId", requireValidJobId("jobId"), async (req, res, next) => {
  try {
    const { jobId } = req.params;
    if (jobId === DEMO_JOB_ID) {
      if (req.query.summary === "true") {
        return res.json({ job: {
          jobId: DEMO_JOB.jobId,
          isDemo: true,
          originalFileName: DEMO_JOB.originalFileName,
          status: DEMO_JOB.status,
          progress: DEMO_JOB.progress,
          error: null,
          warnings: [],
          createdAt: DEMO_JOB.createdAt,
          filePath: null,
        } });
      }
      return res.json({ job: DEMO_JOB });
    }

    if (!isDbConnected()) {
      return res.status(503).json({ error: "Database is not connected" });
    }

    const summary = req.query.summary === "true";
    const query = Job.findOne({ jobId });
    if (summary) query.select("jobId type processingMode originalFileName status progress error warnings createdAt processingStartedAt completedAt clientMetrics stageMetrics filePath");
    const job = await query.lean();
    if (!job) return res.status(404).json({ error: "Job not found" });

    if (job.slidesPdf && !job.slidesPdf.startsWith("/slides/")) {
      job.slidesPdf = `/slides/${job.jobId}/${job.jobId}-slides.pdf`;
    }

    // The client needs an asset URL, not a server filesystem path. This also
    // supports upload directories whose names do not contain "uploads".
    job.filePath = toPublicUploadUrl(job.filePath);

    return res.json({ job });
  } catch (err) {
    return next(err);
  }
});

// Save edits separately from the original provider transcript.
router.put("/captions/:jobId", requireValidJobId("jobId"), async (req, res, next) => {
  try {
    if (req.params.jobId === DEMO_JOB_ID) return res.status(400).json({ error: "The sample is read-only" });
    if (!isDbConnected()) return res.status(503).json({ error: "Database is not connected" });
    const captionDraft = validateCaptionDraft(req.body);
    if (!captionDraft) return res.status(400).json({ error: "Invalid caption draft" });
    const job = await Job.findOneAndUpdate({ jobId: req.params.jobId }, { captionDraft }, { returnDocument: "after" }).select("jobId").lean();
    if (!job) return res.status(404).json({ error: "Job not found" });
    return res.json({ success: true, jobId: job.jobId });
  } catch (error) {
    return next(error);
  }
});

// 3) SUBTITLE FILE EXPORT (.SRT / .VTT) — works everywhere, zero libass dependency
router.post("/export/subtitles", (req, res, next) => {
  try {
    const { words, format = "srt", syncOffset = 0, jobId = "captions" } = req.body || {};
    if (!Array.isArray(words) || words.length === 0) {
      return res.status(400).json({ error: "Caption words array is required" });
    }

    const ext = format === "vtt" ? "vtt" : "srt";
    const content = buildSubtitleFile(words, ext, syncOffset);
    const safeName = String(jobId).replace(/[^A-Za-z0-9_-]/g, "").slice(0, 48) || "captions";

    res.setHeader("Content-Type", ext === "vtt" ? "text/vtt; charset=utf-8" : "application/x-subrip; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${safeName}.${ext}"`);
    return res.send(content);
  } catch (err) {
    return next(err);
  }
});

// 4) VIDEO EXPORT CAPABILITIES
router.get("/export/capabilities", async (_req, res) => {
  const libass = await checkLibassSupport();
  res.json({ burnedCaptions: libass, srt: true, vtt: true });
});

// 5) BURNED-IN MP4 EXPORT
router.post("/export/start", processLimiter, requireValidJobId("jobId"), async (req, res, next) => {
  try {
    cleanupExportJobs();
    const { jobId, words, style, fontSize, yPos, textColor, syncOffset = 0 } = req.body || {};

    if (!Array.isArray(words) || words.length === 0) {
      return res.status(400).json({ error: "Caption words are required for export" });
    }

    if (jobId === DEMO_JOB_ID) {
      return res.status(400).json({
        error: "Sample mode has no source video file. Download the synced .SRT / .VTT captions or upload your own video.",
      });
    }

    if (!isDbConnected()) {
      return res.status(503).json({ error: "Database is not connected" });
    }

    const job = await Job.findOne({ jobId }).lean();
    if (!job || !job.filePath) {
      return res.status(404).json({ error: "Job or source video not found" });
    }

    const videoPath = resolveWithinDir(UPLOAD_DIR, job.filePath);
    if (!fs.existsSync(videoPath)) {
      return res.status(404).json({ error: "Source video file missing from disk" });
    }

    const exportId = randomUUID();
    const outputPath = videoPath.replace(/\.[^/.]+$/, `_export_${exportId}.mp4`);

    exportJobs.set(exportId, {
      id: exportId,
      status: "processing",
      progress: 0,
      outputPath,
      createdAt: Date.now(),
    });

    exportWithCaptions(
      videoPath,
      { words, style, fontSize, yPos, textColor, syncOffset },
      outputPath,
      (progress) => {
        const entry = exportJobs.get(exportId);
        if (entry) entry.progress = progress;
      }
    )
      .then(() => {
        const entry = exportJobs.get(exportId);
        if (entry) {
          entry.status = "completed";
          entry.progress = 100;
        }
      })
      .catch((err) => {
        console.error("Export failed:", err.message);
        const entry = exportJobs.get(exportId);
        if (entry) {
          entry.status = "failed";
          entry.error = err.message;
        }
      });

    return res.status(202).json({ exportId, message: "Export started" });
  } catch (err) {
    return next(err);
  }
});

router.get("/export/status/:exportId", (req, res) => {
  const job = exportJobs.get(req.params.exportId);
  if (!job) return res.status(404).json({ error: "Export job not found" });
  const { outputPath: _hidden, ...publicJob } = job;
  return res.json(publicJob);
});

router.get("/export/download/:exportId", (req, res) => {
  const job = exportJobs.get(req.params.exportId);
  if (!job || job.status !== "completed" || !fs.existsSync(job.outputPath)) {
    return res.status(404).json({ error: "Exported file not ready or not found" });
  }
  return res.download(job.outputPath, path.basename(job.outputPath), (err) => {
    if (err) console.error("Download error:", err.message);
  });
});

export default router;
