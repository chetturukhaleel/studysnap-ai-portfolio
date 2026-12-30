import express from "express";
import path from "path";
import fs from "fs";
import { createUpscaleJob, getJobStatus } from "../services/upscale.service.js";
import { imageUpload, videoUpload } from "../middleware/upload.js";
import { createRateLimiter } from "../middleware/validate.js";
import { PROCESSED_DIR, resolveWithinDir } from "../utils/storage.js";

const router = express.Router();
const enhanceLimiter = createRateLimiter({ windowMs: 60_000, max: 15 });

router.post("/video", enhanceLimiter, videoUpload.single("video"), async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: "No video file uploaded" });
    const jobId = await createUpscaleJob(req.file.path, "video");
    return res.status(202).json({ jobId, message: "Video upscale started" });
  } catch (err) {
    // Remove unused upload if disabled
    if (req.file?.path && fs.existsSync(req.file.path)) {
      fs.unlink(req.file.path, () => {});
    }
    return next(err);
  }
});

router.post("/image", enhanceLimiter, imageUpload.single("image"), async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: "No image file uploaded" });
    const jobId = await createUpscaleJob(req.file.path, "image");
    return res.status(202).json({ jobId, message: "Image enhancement started" });
  } catch (err) {
    return next(err);
  }
});

router.get("/status/:id", (req, res) => {
  const job = getJobStatus(req.params.id);
  if (!job) return res.status(404).json({ error: "Job not found" });
  const { inputPath: _hidden, ...publicJob } = job;
  return res.json(publicJob);
});

router.get("/download/:jobId", (req, res, next) => {
  try {
    const job = getJobStatus(req.params.jobId);
    if (!job || !job.outputUrl) return res.status(404).json({ error: "File not ready or not found" });

    const filename = path.basename(job.outputUrl);
    const filePath = resolveWithinDir(PROCESSED_DIR, path.join(PROCESSED_DIR, filename));
    if (!fs.existsSync(filePath)) return res.status(404).json({ error: "Processed file missing" });

    return res.download(filePath, filename);
  } catch (err) {
    return next(err);
  }
});

export default router;
