import path from "path";
import fs from "fs";
import { randomUUID } from "node:crypto";
import { PROCESSED_DIR, ensureStorageDirs } from "../utils/storage.js";
import { subprocessGate } from "../utils/subprocessGate.js";

const jobs = new Map();
const JOB_TTL_MS = 60 * 60 * 1000;

function cleanupExpiredJobs() {
  const cutoff = Date.now() - JOB_TTL_MS;
  for (const [id, job] of jobs) {
    if (job.createdAt.getTime() < cutoff) jobs.delete(id);
  }
}

export const createUpscaleJob = async (filePath, type = "image") => {
  cleanupExpiredJobs();
  ensureStorageDirs();

  if (type === "video") {
    const err = new Error(
      "Video AI upscaling is disabled in this release because optional native dependencies (onnxruntime-node, canvas) are not installed. Use Image Enhancement instead."
    );
    err.status = 501;
    throw err;
  }

  const jobId = randomUUID();
  jobs.set(jobId, {
    id: jobId,
    status: "pending",
    progress: 0,
    type,
    engine: "sharp-lanczos3",
    inputPath: filePath,
    createdAt: new Date(),
  });

  subprocessGate.run(() => processImage(jobId, filePath)).catch((error) => {
    const job = jobs.get(jobId);
    if (job) {
      job.status = "failed";
      job.error = error.message;
    }
  }).finally(() => fs.promises.unlink(filePath).catch(() => {}));
  return jobId;
};

export const getJobStatus = (jobId) => {
  return jobs.get(jobId) || null;
};

const processImage = async (jobId, inputPath) => {
  const job = jobs.get(jobId);
  if (!job) return;
  job.status = "processing";
  const outputFile = `enhanced_${jobId}.png`;
  const outputPath = path.join(PROCESSED_DIR, outputFile);

  try {
    const { default: sharp } = await import("sharp");

    const metadata = await sharp(inputPath, { limitInputPixels: 40_000_000 }).metadata();
    if (!metadata.width || !metadata.height) {
      throw new Error("Could not read image dimensions");
    }

    const maxEdge = 3840;
    let targetWidth, targetHeight;
    if (metadata.width >= metadata.height) {
      targetWidth = maxEdge;
      targetHeight = Math.max(1, Math.round(metadata.height * (targetWidth / metadata.width)));
    } else {
      targetHeight = maxEdge;
      targetWidth = Math.max(1, Math.round(metadata.width * (targetHeight / metadata.height)));
    }

    // Balanced Lanczos3 resampling with mild sharpening (no artificial oversaturation)
    await sharp(inputPath, { limitInputPixels: 40_000_000 })
      .resize({ width: targetWidth, height: targetHeight, kernel: "lanczos3" })
      .sharpen({ sigma: 1.0 })
      .png({ compressionLevel: 6 })
      .toFile(outputPath);

    job.status = "completed";
    job.progress = 100;
    job.dimensions = { width: targetWidth, height: targetHeight };
    job.outputUrl = `/uploads/processed/${outputFile}`;
  } catch (error) {
    await fs.promises.unlink(outputPath).catch(() => {});
    console.error("Image enhancement error:", error.message);
    job.status = "failed";
    job.error = error.message;
  }
};
