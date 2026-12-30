import fs from "fs";
import path from "path";
import Job from "../models/job.model.js";
import { SERVER_ROOT } from "../config/env.js";
import { UPLOAD_DIR, resolveWithinDir } from "../utils/storage.js";
import { extractFrames, listFrameFiles } from "./frameExtractor.service.js";
import { runWhisper } from "./whisper.service.js";
import { generateExtractiveNotes } from "./notes.service.js";
import { buildCleanSlidesPDF } from "./slideBuilder.service.js";
import { classifySlides } from "./slideClassifierRunner.js";
import { measureStage } from "../utils/stageMetrics.js";
import { getEnv } from "../config/env.js";
import { resolveSlideClassificationOutcome } from "../utils/slideClassificationOutcome.js";

export async function runJob(jobId) {
  const job = await Job.findOne({ jobId });
  if (!job) throw new Error("Job record not found");
  const browserMode = job.processingMode === "browser";

  const warnings = [];
  await Job.updateOne({ jobId }, { status: "processing", progress: 5, error: null, warnings: [], processingStartedAt: new Date(), completedAt: null, stageMetrics: [] });
  const measure = (stage, operation, provider) => measureStage(jobId, stage, operation, {
    provider,
    onStage: (metric) => Job.updateOne({ jobId }, { $push: { stageMetrics: {
      stage: metric.stage,
      status: metric.status,
      durationMs: metric.durationMs,
      provider: metric.provider || "",
      processPeakRssBytes: metric.processPeakRssBytes,
      processTreePeakRssBytes: metric.processTreePeakRssBytes,
      containerPeakMemoryBytes: metric.containerPeakMemoryBytes,
      peakChildProcessCount: metric.peakChildProcessCount,
      processTreeCpuMs: metric.processTreeCpuMs,
      processTreeMetricsSource: metric.processTreeMetricsSource,
      ...(metric.errorName ? { errorName: metric.errorName } : {}),
      ...(metric.errorCode ? { errorCode: metric.errorCode } : {}),
    } } }),
  });

  // Resolve and verify path stays within UPLOAD_DIR
  const videoFsPath = browserMode ? null : resolveWithinDir(UPLOAD_DIR, job.filePath).replace(/\\/g, "/");
  if (!browserMode && (!videoFsPath || !fs.existsSync(videoFsPath))) {
    throw new Error("Video file is missing from server storage.");
  }

  let framesDir = null;
  let frames;
  if (browserMode) {
    frames = Array.isArray(job.inputFramePaths)
      ? job.inputFramePaths.map((frame) => resolveWithinDir(UPLOAD_DIR, frame)).filter((frame) => fs.existsSync(frame))
      : [];
    if (frames.length === 0) throw new Error("Browser-extracted frames are missing from temporary storage.");
  } else {
    framesDir = await measure(
      "frame_extraction",
      () => extractFrames(videoFsPath, jobId),
      "ffmpeg",
    );
    frames = listFrameFiles(framesDir);
  }
  await Job.updateOne({ jobId }, { progress: 30 });

  // 2) Select best unique slide frames (CLIP + OCR + aHash dedupe)
  let selectedFrames = [];
  let classificationError = null;
  try {
    selectedFrames = await measure(
      "slide_classification",
      () => classifySlides(browserMode ? frames : framesDir, {
        dedupeDistance: 8,
        maxKeep: 30,
      }, undefined, (progress) => {
        void Job.updateOne({ jobId }, { progress });
      }),
      getEnv().slideClassifierProvider,
    );
  } catch (err) {
    console.error("classifyFrames failed:", err.message);
    classificationError = err;
  }
  const slideOutcome = resolveSlideClassificationOutcome(selectedFrames, frames, classificationError);
  selectedFrames = slideOutcome.selectedFrames;
  if (slideOutcome.warning) warnings.push(slideOutcome.warning);

  const publicFrames = selectedFrames.map((p) => {
    const rel = path.relative(UPLOAD_DIR, path.resolve(p));
    if (!rel.startsWith("..") && !path.isAbsolute(rel)) {
      return "/uploads/" + rel.split(path.sep).join("/");
    }
    const srcDir = path.join(SERVER_ROOT, "src");
    return "/" + path.relative(srcDir, p).split(path.sep).join("/");
  });

  await Job.updateOne({ jobId }, { framesPath: publicFrames, progress: 45 });

  // 3) Transcribe audio with Groq Whisper (word-level timestamps)
  let transcript = "";
  let transcriptionData = null;

  try {
    const audioPath = browserMode
      ? (job.audioPath ? resolveWithinDir(UPLOAD_DIR, job.audioPath) : null)
      : videoFsPath;
    if (!audioPath || !fs.existsSync(audioPath)) throw new Error("Compressed audio is unavailable");
    const result = await measure(
      "transcription",
      () => runWhisper(audioPath),
      browserMode ? "groq_whisper_browser_mp3" : "groq_whisper",
    );
    if (result && typeof result === "object") {
      transcript = result.text || "";
      transcriptionData = result;
    } else if (typeof result === "string") {
      transcript = result;
    }
  } catch {
    console.warn("Whisper transcription failed; check the provider configuration and connectivity.");
  }

  if (browserMode && job.audioPath) await fs.promises.unlink(job.audioPath).catch(() => {});

  if (!transcript.trim()) warnings.push("Transcription was unavailable or empty; notes and captions could not be generated.");

  await Job.updateOne({ jobId }, { transcript, transcriptionData, progress: 65 });

  // 4) Select verifiable transcript excerpts via the configured Groq model.
  let finalNotes = "";
  if (transcript.trim()) {
    try {
      finalNotes = await measure(
        "notes",
        () => generateExtractiveNotes(transcript),
        "groq",
      );
    } catch {
      console.warn("AI notes generation failed; check the provider configuration and connectivity.");
    }
    if (!finalNotes.trim()) warnings.push("Study notes could not be generated.");
  }

  await Job.updateOne({ jobId }, { finalNotes, notesMode: finalNotes ? "extractive" : "", progress: 80 });

  // 5) Build clean slides PDF
  let pdfPublic = null;
  if (selectedFrames.length > 0) {
    try {
      pdfPublic = await measure(
        "pdf_generation",
        () => buildCleanSlidesPDF(selectedFrames, jobId),
        "pdfkit",
      );
    } catch (err) {
      console.warn("PDF creation failed:", err.message);
    }
  }

  if (!pdfPublic) warnings.push("The slide PDF could not be generated.");

  await Job.updateOne(
    { jobId },
    {
      slidesPdf: pdfPublic,
      status: warnings.length ? "partial" : "done",
      warnings,
      progress: 100,
      completedAt: new Date(),
      ...(browserMode ? { inputFramePaths: [], audioPath: null } : {}),
    }
  );

  if (browserMode) {
    const selected = new Set(selectedFrames.map((file) => path.resolve(file)));
    await Promise.all(frames.filter((file) => !selected.has(path.resolve(file))).map((file) => fs.promises.unlink(file).catch(() => {})));
  }

  return true;
}

export async function cleanupBrowserJobInputs(jobId) {
  const job = await Job.findOne({ jobId, processingMode: "browser" }).select("inputFramePaths audioPath").lean();
  if (!job) return;
  const paths = [...(job.inputFramePaths || []), job.audioPath].filter(Boolean)
    .map((file) => { try { return resolveWithinDir(UPLOAD_DIR, file); } catch { return null; } })
    .filter(Boolean);
  await Promise.all(paths.map((file) => fs.promises.unlink(file).catch(() => {})));
  await Job.updateOne({ jobId }, { inputFramePaths: [], audioPath: null });
}
