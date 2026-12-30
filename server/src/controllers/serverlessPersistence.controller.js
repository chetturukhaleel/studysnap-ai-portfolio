import crypto from "node:crypto";
import mongoose from "mongoose";
import multer from "multer";
import PDFDocument from "pdfkit";
import sharp from "sharp";
import Job from "../models/job.model.js";
import { isDbConnected } from "../utils/db.js";
import { DEMO_JOB } from "../data/demoJob.js";
import { validateCaptionDraft } from "../utils/captionDraft.js";

const MAX_BATCH_BYTES = 3_750_000;
const MAX_FRAME_BYTES = 1_250_000;
const MAX_FRAME_COUNT = 12;
const MAX_FRAMES = 120;
const MAX_DURATION_SECONDS = 20 * 60;
const MAX_JOB_FRAME_BYTES = 18 * 1024 * 1024;
const bucket = () => new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: "studysnap_slides" });

export const serverlessFrameUpload = multer({
  storage: multer.memoryStorage(),
  limits: { files: MAX_FRAME_COUNT, fileSize: MAX_FRAME_BYTES, fieldSize: 32_000, fields: 4 },
});

export async function listServerlessJobs(_req, res, next) {
  try {
    if (!requireDatabase(res)) return;
    const demo = {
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
    const jobs = await Job.aggregate([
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
        hasNotes: { $or: [
          { $gt: [{ $strLenCP: { $trim: { input: { $ifNull: ["$finalNotes", ""] } } } }, 0] },
          { $gt: [{ $strLenCP: { $trim: { input: { $ifNull: ["$notes", ""] } } } }, 0] },
        ] },
        hasTranscript: { $gt: [{ $strLenCP: { $trim: { input: { $ifNull: ["$transcript", ""] } } } }, 0] },
        hasSlidesPdf: { $and: [{ $ne: ["$slidesPdf", null] }, { $ne: ["$slidesPdf", ""] }] },
        flashcardsCount: { $size: { $ifNull: ["$flashcards", []] } },
        error: { $ifNull: ["$error", null] },
        warnings: { $ifNull: ["$warnings", []] },
        createdAt: 1,
      } },
    ]);
    return res.json({ dbConnected: true, jobs: [demo, ...jobs] });
  } catch (error) { return next(error); }
}

function badRequest(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

function requireDatabase(res) {
  if (isDbConnected()) return true;
  res.status(503).json({ error: "Database is not connected." });
  return false;
}

async function saveGridFile(buffer, filename, metadata) {
  const id = new mongoose.Types.ObjectId();
  const stream = bucket().openUploadStreamWithId(id, filename, { contentType: "image/jpeg", metadata });
  await new Promise((resolve, reject) => {
    stream.once("finish", resolve);
    stream.once("error", reject);
    stream.end(buffer);
  });
  return id;
}

export async function createServerlessJob(req, res, next) {
  try {
    if (!requireDatabase(res)) return;
    const jobId = String(req.body?.jobId || "");
    const durationSeconds = Number(req.body?.durationSeconds);
    if (!/^[0-9a-f-]{36}$/i.test(jobId) || !Number.isFinite(durationSeconds) || durationSeconds < 0 || durationSeconds > MAX_DURATION_SECONDS) {
      throw badRequest("Invalid serverless job metadata.");
    }
    const sourceUrl = String(req.body?.sourceUrl || "").slice(0, 500);
    const sourceFingerprint = String(req.body?.sourceFingerprint || "").slice(0, 300);
    const inputFrameCount = Math.min(MAX_FRAMES, Math.max(1, Number(req.body?.inputFrameCount) || 1));
    const notesMode = req.body?.notesMode === "gemini_youtube" ? "gemini_youtube" : "";
    if (notesMode === "gemini_youtube" && sourceUrl) {
      const cached = await Job.findOne({ sourceUrl, notesMode, status: "done" }).sort({ createdAt: -1 }).select("jobId").lean();
      if (cached) return res.json({ success: true, jobId: cached.jobId, cached: true });
      const active = await Job.findOne({ sourceUrl, notesMode, status: "processing", createdAt: { $gte: new Date(Date.now() - 15 * 60_000) } })
        .sort({ createdAt: -1 }).select("jobId").lean();
      if (active) return res.json({ success: true, jobId: active.jobId, cached: true, pending: true });
    }
    if (!sourceUrl && sourceFingerprint) {
      const existing = await Job.findOne({
        processingMode: "browser",
        sourceFingerprint,
        status: { $in: ["processing", "partial", "failed"] },
        createdAt: { $gte: new Date(Date.now() - 15 * 60_000) },
      }).sort({ createdAt: -1 });
      if (existing) {
        if (existing.status === "processing") {
          return res.json({ success: true, jobId: existing.jobId, cached: true, pending: true });
        }
        const changedFramePlan = Number(existing.inputFrameCount || 0) !== inputFrameCount || Math.abs(Number(existing.sourceDurationSeconds || 0) - durationSeconds) > 1;
        const update = {
          status: "processing",
          error: null,
          completedAt: null,
          warnings: (existing.warnings || []).filter((warning) => !String(warning).startsWith("Slide classification failed:")),
          progress: Math.min(85, Math.max(1, Number(existing.progress) || 1)),
        };
        if (changedFramePlan) {
          update.inputFrameCount = inputFrameCount;
          update.sourceDurationSeconds = durationSeconds || null;
          update.processedFrameIndexes = [];
        }
        await Job.updateOne({ _id: existing._id, status: { $in: ["partial", "failed"] } }, { $set: update });
        return res.json({ success: true, jobId: existing.jobId, cached: true, resumed: true });
      }
    }
    const job = await Job.create({
      jobId,
      type: sourceUrl ? "url" : "file",
      processingMode: "browser",
      originalFileName: String(req.body?.originalFileName || (sourceUrl ? "YouTube video — Gemini analysis" : "Browser processed video")).slice(0, 180),
      sourceUrl,
      sourceFingerprint,
      sourceDurationSeconds: durationSeconds || null,
      inputFrameCount,
      clientMetrics: req.body?.clientMetrics && typeof req.body.clientMetrics === "object" ? req.body.clientMetrics : {},
      status: "processing",
      progress: 1,
      notesMode,
      browserSlides: [],
      browserSlideBytes: 0,
      processedFrameIndexes: [],
      transcribedChunkIds: [],
      transcript: "",
      transcriptionData: { words: [], segments: [] },
      stageMetrics: [],
      processingStartedAt: new Date(),
    });
    return res.status(201).json({ success: true, jobId: job.jobId, cached: false });
  } catch (error) { return next(error); }
}

export async function getServerlessJob(req, res, next) {
  try {
    if (!requireDatabase(res)) return;
    const fields = req.query.summary === "true"
      ? "jobId type processingMode originalFileName status progress error warnings sourceUrl finalNotes notes transcript transcriptionData flashcards flashcardProvider slidesPdf createdAt completedAt processingStartedAt clientMetrics stageMetrics captionDraft"
      : "jobId type processingMode originalFileName status progress error warnings sourceDurationSeconds inputFrameCount browserSlides browserSlideBytes processedFrameIndexes transcribedChunkIds transcript transcriptionData finalNotes notes notesMode flashcards flashcardProvider slidesPdf sourceUrl createdAt completedAt processingStartedAt clientMetrics stageMetrics captionDraft";
    const job = await Job.findOne({ jobId: req.params.jobId })
      .select(fields)
      .lean();
    if (!job) return res.status(404).json({ error: "Study job not found." });
    return res.json({ job });
  } catch (error) { return next(error); }
}

export async function resumeServerlessJob(req, res, next) {
  try {
    if (!requireDatabase(res)) return;
    const job = await Job.findOne({ jobId: req.params.jobId, processingMode: "browser" });
    if (!job) return res.status(404).json({ error: "Study job not found." });
    if (job.status === "processing") return res.json({ success: true, jobId: job.jobId, resumed: true, cached: true });
    const retryableSlideWarning = (job.warnings || []).some((warning) => String(warning).startsWith("Slide classification failed:"));
    if (!["partial", "failed"].includes(job.status) || (!job.error && !retryableSlideWarning)) {
      return res.status(409).json({ error: "This study job is already complete and cannot be resumed." });
    }
    const durationSeconds = Number(req.body?.durationSeconds);
    const inputFrameCount = Number(req.body?.inputFrameCount);
    if (!Number.isFinite(durationSeconds) || Math.abs(durationSeconds - Number(job.sourceDurationSeconds || 0)) > 1 ||
        !Number.isInteger(inputFrameCount) || inputFrameCount !== Number(job.inputFrameCount || 0)) {
      return res.status(409).json({ error: "The selected video does not match the interrupted study job." });
    }
    job.status = "processing";
    job.error = null;
    job.warnings = (job.warnings || []).filter((warning) => !String(warning).startsWith("Slide classification failed:"));
    job.completedAt = null;
    job.progress = Math.min(85, Math.max(1, Math.round(5 + 70 * (job.processedFrameIndexes?.length || 0) / Math.max(1, job.inputFrameCount || 1))));
    await job.save();
    return res.json({ success: true, jobId: job.jobId, resumed: true, cached: false });
  } catch (error) { return next(error); }
}

export async function persistServerlessFrames(req, res, next) {
  const uploadedIds = [];
  try {
    if (!requireDatabase(res)) return;
    const job = await Job.findOne({ jobId: req.params.jobId, processingMode: "browser", status: "processing" });
    if (!job) return res.status(404).json({ error: "Active browser job not found." });
    const files = req.files || [];
    if (files.length > MAX_FRAME_COUNT || files.reduce((sum, frame) => sum + frame.size, 0) > MAX_BATCH_BYTES) {
      throw badRequest("Frame batch exceeds the serverless persistence budget.", 413);
    }
    let metadata;
    let processedIndexes;
    let stageMetric;
    try {
      metadata = JSON.parse(req.body?.frameMetadata || "[]");
      processedIndexes = JSON.parse(req.body?.processedIndexes || "[]");
      stageMetric = req.body?.stageMetric ? JSON.parse(req.body.stageMetric) : null;
    } catch { throw badRequest("Frame batch metadata is invalid."); }
    if (!Array.isArray(metadata) || metadata.length !== files.length || !Array.isArray(processedIndexes) || processedIndexes.length > MAX_FRAME_COUNT) {
      throw badRequest("Frame indexes and selected images do not match.");
    }
    const acceptedIndexes = new Set(job.processedFrameIndexes || []);
    for (const index of processedIndexes) {
      if (!Number.isInteger(index) || index < 0 || index >= (job.inputFrameCount || MAX_FRAMES)) throw badRequest("Frame index is outside the submitted video range.");
    }
    if (processedIndexes.every((index) => acceptedIndexes.has(index))) return res.json({ success: true, cached: true, selected: 0 });

    const selected = [];
    let batchBytes = 0;
    for (let i = 0; i < files.length; i += 1) {
      const file = files[i];
      const frame = metadata[i];
      if (file.mimetype !== "image/jpeg" || file.size <= 0 || file.size > MAX_FRAME_BYTES ||
          !Number.isInteger(frame?.index) || !Number.isFinite(frame?.timeSeconds) || frame.timeSeconds < 0 ||
          frame.timeSeconds > (job.sourceDurationSeconds || MAX_DURATION_SECONDS)) throw badRequest("Selected slide image is invalid.");
      if (acceptedIndexes.has(frame.index)) continue;
      const image = await sharp(file.buffer, { limitInputPixels: 1280 * 720 }).metadata();
      if (image.format !== "jpeg" || !image.width || !image.height || image.width > 1280 || image.height > 720 || image.width * image.height > 1280 * 720) {
        throw badRequest("Selected slide image has invalid dimensions or encoding.");
      }
      const hash = crypto.createHash("sha256").update(file.buffer).digest("hex");
      if ((job.browserSlides || []).some((slide) => slide.hash === hash) || selected.some((slide) => slide.hash === hash)) continue;
      selected.push({ buffer: file.buffer, index: frame.index, timeSeconds: frame.timeSeconds, width: image.width, height: image.height, hash });
      batchBytes += file.size;
    }
    if (job.browserSlideBytes + batchBytes > MAX_JOB_FRAME_BYTES || (job.browserSlides?.length || 0) + selected.length > MAX_FRAMES) {
      throw badRequest("This study job reached its stored slide-image budget.", 413);
    }
    for (const frame of selected) {
      const gridFsId = await saveGridFile(frame.buffer, `${job.jobId}/${frame.index}.jpg`, { jobId: job.jobId, index: frame.index, timeSeconds: frame.timeSeconds });
      uploadedIds.push(gridFsId);
      job.browserSlides.push({ index: frame.index, timeSeconds: frame.timeSeconds, width: frame.width, height: frame.height, hash: frame.hash, gridFsId });
    }
    const processed = new Set(job.processedFrameIndexes || []);
    for (const index of processedIndexes) processed.add(index);
    job.processedFrameIndexes = [...processed].sort((a, b) => a - b);
    job.browserSlideBytes = (job.browserSlideBytes || 0) + batchBytes;
    job.progress = Math.min(75, Math.round(5 + 70 * job.processedFrameIndexes.length / Math.max(1, job.inputFrameCount || MAX_FRAMES)));
    if (stageMetric && typeof stageMetric === "object") job.stageMetrics.push(stageMetric);
    await job.save();
    return res.json({ success: true, cached: false, selected: selected.length, slideCount: job.browserSlides.length });
  } catch (error) {
    await Promise.all(uploadedIds.map((id) => bucket().delete(id).catch(() => {})));
    return next(error);
  }
}

export async function persistServerlessTranscription(req, res, next) {
  try {
    if (!requireDatabase(res)) return;
    const job = await Job.findOne({ jobId: req.params.jobId, processingMode: "browser", status: "processing" });
    if (!job) return res.status(404).json({ error: "Active browser job not found." });
    const chunkIndex = Number(req.params.chunkIndex);
    const text = String(req.body?.text || "").slice(0, 24_000);
    const words = Array.isArray(req.body?.words) ? req.body.words.slice(0, 6000) : [];
    if (!Number.isInteger(chunkIndex) || chunkIndex < 0 || chunkIndex > 12 || words.some((word) =>
      typeof word?.word !== "string" || !Number.isFinite(word?.start) || !Number.isFinite(word?.end) || word.start < 0 || word.end < word.start ||
      word.end > (job.sourceDurationSeconds || MAX_DURATION_SECONDS) + 2)) throw badRequest("Transcription segment is invalid.");
    if ((job.transcribedChunkIds || []).includes(chunkIndex)) return res.json({ success: true, cached: true, chunkIndex });
    job.transcribedChunkIds.push(chunkIndex);
    job.transcript = [job.transcript, text.trim()].filter(Boolean).join(" ").slice(0, 180_000);
    const prior = Array.isArray(job.transcriptionData?.words) ? job.transcriptionData.words : [];
    job.transcriptionData = { words: [...prior, ...words], segments: [] };
    if (req.body?.stageMetric && typeof req.body.stageMetric === "object") job.stageMetrics.push(req.body.stageMetric);
    job.progress = Math.min(85, 75 + job.transcribedChunkIds.length * 2);
    await job.save();
    return res.json({ success: true, cached: false, chunkIndex, wordCount: words.length });
  } catch (error) { return next(error); }
}

export async function completeServerlessJob(req, res, next) {
  try {
    if (!requireDatabase(res)) return;
    const job = await Job.findOne({ jobId: req.params.jobId, processingMode: "browser", status: "processing" });
    if (!job) return res.status(404).json({ error: "Active browser job not found." });
    const notes = String(req.body?.finalNotes || "").slice(0, 12_000);
    const warnings = Array.isArray(req.body?.warnings) ? req.body.warnings.filter((item) => typeof item === "string").map((item) => item.slice(0, 240)).slice(0, 10) : [];
    if (!job.browserSlides.length && job.notesMode !== "gemini_youtube") warnings.push("No presentation slides were classified; the PDF is unavailable.");
    if (!job.transcript.trim() && job.notesMode !== "gemini_youtube") warnings.push("No speech was detected; transcript notes are unavailable.");
    job.finalNotes = notes;
    if (req.body?.notesMode === "gemini_youtube") job.notesMode = "gemini_youtube";
    else if (notes) job.notesMode = "extractive";
    job.slidesPdf = job.browserSlides.length ? `/api/process/serverless/jobs/${encodeURIComponent(job.jobId)}/pdf` : null;
    job.warnings = [...new Set(warnings)];
    job.error = null;
    job.status = warnings.length ? "partial" : "done";
    job.progress = 100;
    job.completedAt = new Date();
    if (Array.isArray(req.body?.stageMetrics)) job.stageMetrics.push(...req.body.stageMetrics.slice(0, 5));
    await job.save();
    return res.json({ success: true, jobId: job.jobId, status: job.status, slideCount: job.browserSlides.length, warnings: job.warnings });
  } catch (error) { return next(error); }
}

export async function saveServerlessCaptionDraft(req, res, next) {
  try {
    if (!requireDatabase(res)) return;
    const captionDraft = validateCaptionDraft(req.body);
    if (!captionDraft) throw badRequest("Invalid caption draft.");
    const job = await Job.findOneAndUpdate(
      { jobId: req.params.jobId, processingMode: "browser" },
      { $set: { captionDraft } },
      { returnDocument: "after" },
    ).select("jobId captionDraft").lean();
    if (!job) return res.status(404).json({ error: "Browser study job not found." });
    return res.json({ success: true, jobId: job.jobId, captionDraft: job.captionDraft });
  } catch (error) { return next(error); }
}

export async function failServerlessJob(req, res, next) {
  try {
    if (!requireDatabase(res)) return;
    const job = await Job.findOne({ jobId: req.params.jobId, processingMode: "browser", status: "processing" });
    if (!job) return res.status(404).json({ error: "Active browser job not found." });
    job.status = job.browserSlides.length || job.transcript ? "partial" : "failed";
    job.error = String(req.body?.error || "Browser processing was interrupted.").slice(0, 240);
    job.progress = Math.min(99, Number(req.body?.progress) || job.progress || 0);
    job.completedAt = new Date();
    await job.save();
    return res.json({ success: true, jobId: job.jobId, status: job.status });
  } catch (error) { return next(error); }
}

export async function persistServerlessFlashcards(req, res, next) {
  try {
    if (!requireDatabase(res)) return;
    const cards = Array.isArray(req.body?.cards) ? req.body.cards.slice(0, 10) : [];
    if (!cards.length || cards.some((card) => typeof card?.front !== "string" || typeof card?.back !== "string" || typeof card?.sourceQuote !== "string")) {
      throw badRequest("Flashcard data is invalid.");
    }
    const job = await Job.findOne({ jobId: req.params.jobId });
    if (!job) return res.status(404).json({ error: "Study job not found." });
    job.flashcards = cards;
    job.flashcardProvider = String(req.body?.provider || "unknown").slice(0, 40);
    if (req.body?.stageMetric && typeof req.body.stageMetric === "object") job.stageMetrics.push(req.body.stageMetric);
    await job.save();
    const result = { jobId: job.jobId, flashcards: job.flashcards, flashcardProvider: job.flashcardProvider };
    return res.json({ success: true, jobId: result.jobId, count: result.flashcards.length, provider: result.flashcardProvider });
  } catch (error) { return next(error); }
}

/** Save regenerated notes without retranscribing or overwriting other artifacts. */
export async function regenerateServerlessNotes(req, res, next) {
  try {
    if (!requireDatabase(res)) return;
    const finalNotes = typeof req.body?.finalNotes === "string" ? req.body.finalNotes.trim() : "";
    if (!finalNotes || finalNotes.length > 12_000) {
      throw badRequest("Notes must contain 1 to 12,000 characters.");
    }
    const notesMode = req.body?.notesMode === "verbatim_fallback" ? "verbatim_fallback" : "extractive";
    const fallbackWarning = "AI notes generation was unavailable; the displayed notes are verbatim transcript excerpts, not an AI-generated summary.";

    const update = {
      $set: { finalNotes, notesMode },
    };
    if (notesMode === "verbatim_fallback") update.$addToSet = { warnings: fallbackWarning };
    else update.$pull = { warnings: fallbackWarning };
    const metric = req.body?.stageMetric;
    if (metric && typeof metric === "object" && !Array.isArray(metric)) {
      // Persist only bounded operational fields. Provider output, prompts,
      // transcript text and arbitrary caller properties never enter telemetry.
      const safeMetric = {};
      if (typeof metric.stage === "string" && /^[a-z0-9_-]{1,60}$/i.test(metric.stage)) safeMetric.stage = metric.stage;
      if (["succeeded", "failed"].includes(metric.status)) safeMetric.status = metric.status;
      if (["success", "failed", "failure"].includes(metric.outcome)) safeMetric.outcome = metric.outcome;
      if (["groq", "gemini", "extractive", "local", "unknown"].includes(metric.provider)) safeMetric.provider = metric.provider;
      if (Number.isFinite(metric.durationMs) && metric.durationMs >= 0 && metric.durationMs <= 300_000) safeMetric.durationMs = Math.round(metric.durationMs);
      if (Number.isFinite(metric.sampledPeakRssMB) && metric.sampledPeakRssMB >= 0 && metric.sampledPeakRssMB <= 2_048) safeMetric.sampledPeakRssMB = Math.round(metric.sampledPeakRssMB);
      if (Object.keys(safeMetric).length) update.$push = { stageMetrics: safeMetric };
    }

    const job = await Job.findOneAndUpdate({
      jobId: req.params.jobId,
      processingMode: "browser",
      status: { $in: ["partial", "done"] },
      transcript: { $regex: /\S/ },
    }, update, { returnDocument: "after" }).select("jobId").lean();
    if (job) return res.json({ success: true, jobId: job.jobId, notesMode });

    const existing = await Job.findOne({ jobId: req.params.jobId }).select("processingMode status transcript").lean();
    if (!existing || existing.processingMode !== "browser") return res.status(404).json({ error: "Browser study job not found." });
    if (!String(existing.transcript || "").trim()) return res.status(422).json({ error: "This study job has no saved transcript to ground notes in." });
    return res.status(409).json({ error: "Notes can be regenerated only after the study job is partial or complete." });
  } catch (error) { return next(error); }
}

export async function streamServerlessPdf(req, res, next) {
  try {
    if (!requireDatabase(res)) return;
    const job = await Job.findOne({ jobId: req.params.jobId, processingMode: "browser" }).select("jobId browserSlides").lean();
    if (!job?.browserSlides?.length) return res.status(404).json({ error: "Slide PDF is not available for this job." });
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${job.jobId}-slides.pdf"`);
    res.setHeader("Cache-Control", "private, no-store");
    const pdf = new PDFDocument({ autoFirstPage: false, compress: true });
    pdf.on("error", (error) => res.destroy(error));
    pdf.pipe(res);
    const ordered = [...job.browserSlides].sort((a, b) => a.index - b.index);
    for (const slide of ordered) {
      const chunks = [];
      for await (const chunk of bucket().openDownloadStream(slide.gridFsId)) chunks.push(chunk);
      const image = Buffer.concat(chunks);
      const landscape = Number(slide.width) >= Number(slide.height);
      const width = landscape ? 842 : 595;
      const height = landscape ? 595 : 842;
      pdf.addPage({ size: [width, height], margin: 0 });
      pdf.image(image, { fit: [width, height], align: "center", valign: "center" });
    }
    pdf.end();
  } catch (error) { return next(error); }
}

export async function deleteServerlessJob(req, res, next) {
  try {
    if (!requireDatabase(res)) return;
    const job = await Job.findOne({ jobId: req.params.jobId });
    if (!job) return res.status(404).json({ error: "Study job not found." });
    if (job.processingMode !== "browser") return res.status(409).json({ error: "This legacy server job must be deleted by its original processing service." });
    for (const slide of job.browserSlides || []) await bucket().delete(slide.gridFsId).catch(() => {});
    await Job.deleteOne({ jobId: job.jobId });
    return res.json({ success: true, jobId: job.jobId });
  } catch (error) { return next(error); }
}
