import { randomUUID } from "node:crypto";
import Job from "../models/job.model.js";
import { getEnv } from "../config/env.js";
import { analyzePublicYouTubeVideo, canonicalizeYouTubeUrl } from "../services/youtubeAnalysis.service.js";
import { measureStage } from "../utils/stageMetrics.js";

const initializations = new Map();
const activeJobs = new Set();
const MAX_ACTIVE_ANALYSES = 1;

function safeFailureMessage(error) {
  if (error?.status === 429 || error?.providerStatus === 429) {
    return "Gemini's free video-analysis quota is busy or exhausted. Retry later, or use full media processing.";
  }
  if (error?.status === 400 || error?.providerStatus === 400 || error?.providerStatus === 403) {
    return "Gemini could not access this public video. Check that it is public and available in the provider region, or use full media processing.";
  }
  return "Gemini could not analyze this video. Try again later, or use full media processing.";
}

async function createOrFindJob(sourceUrl) {
  let pending = initializations.get(sourceUrl);
  const ownsInitialization = !pending;
  if (!pending) {
    pending = (async () => {
      const existing = await Job.findOne({
        sourceUrl,
        notesMode: "gemini_youtube",
        status: { $in: ["processing", "done"] },
      }).sort({ createdAt: -1 }).select("jobId status").lean();
      if (existing) return { jobId: existing.jobId, start: false, cached: existing.status === "done" };

      const jobId = randomUUID();
      await Job.create({
        jobId,
        type: "url",
        originalFileName: "YouTube video — Gemini analysis",
        sourceUrl,
        status: "processing",
        progress: 10,
        notesMode: "gemini_youtube",
      });
      return { jobId, start: true, cached: false };
    })().finally(() => initializations.delete(sourceUrl));
    initializations.set(sourceUrl, pending);
  }
  const result = await pending;
  // Only the request that created the record may start its worker. Other
  // simultaneous requests share the same ID but must not be treated as owners.
  return ownsInitialization ? result : { ...result, start: false };
}

function runAnalysis(jobId, sourceUrl) {
  if (activeJobs.has(jobId)) return;
  activeJobs.add(jobId);
  void measureStage(jobId, "gemini_youtube_analysis", () => analyzePublicYouTubeVideo(sourceUrl), { provider: "gemini" })
    .then(async (notes) => {
      await Job.updateOne({ jobId }, {
        finalNotes: notes,
        notesMode: "gemini_youtube",
        status: "done",
        progress: 100,
        error: null,
        warnings: [],
      });
    })
    .catch(async (error) => {
      console.warn("Gemini YouTube analysis failed", JSON.stringify({
        name: error?.name || "Error",
        status: Number.isFinite(error?.status) ? error.status : undefined,
        providerStatus: Number.isFinite(error?.providerStatus) ? error.providerStatus : undefined,
      }));
      try {
        await Job.updateOne({ jobId }, {
          status: "failed",
          error: safeFailureMessage(error),
        });
      } catch {
        console.warn("Could not persist Gemini YouTube failure state", JSON.stringify({ jobId }));
      }
    })
    .finally(() => activeJobs.delete(jobId));
}

export async function startYouTubeGeminiAnalysis(req, res, next) {
  try {
    if (!getEnv().geminiApiKey) {
      return res.status(503).json({ error: "Direct YouTube analysis is unavailable because Gemini is not configured. Full media processing remains available." });
    }
    const { url } = req.body || {};
    const sourceUrl = canonicalizeYouTubeUrl(url);
    const job = await createOrFindJob(sourceUrl);
    if (job.start && activeJobs.size >= MAX_ACTIVE_ANALYSES) {
      await Job.updateOne({ jobId: job.jobId }, {
        status: "failed",
        error: "Another direct video analysis is already running. Retry this video when it finishes.",
      });
      return res.status(429).json({ error: "A direct video analysis is already running. Retry shortly." });
    }
    if (job.start || (!job.cached && !activeJobs.has(job.jobId))) {
      // A processing record left by a backend restart has no in-memory worker;
      // safely resume it instead of returning a job that can never finish.
      runAnalysis(job.jobId, sourceUrl);
    }
    return res.status(job.cached ? 200 : 202).json({
      success: true,
      jobId: job.jobId,
      mode: "gemini_youtube",
      cached: job.cached,
      alreadyProcessing: !job.start && !job.cached,
      sourceUrl,
    });
  } catch (error) {
    return next(error);
  }
}
