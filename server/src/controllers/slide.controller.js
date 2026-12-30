import Job from "../models/job.model.js";
import { extractFrames, listFrameFiles } from "../services/frameExtractor.service.js";
import { buildCleanSlidesPDF } from "../services/slideBuilder.service.js";
import { UPLOAD_DIR, resolveWithinDir } from "../utils/storage.js";
import { isDbConnected } from "../utils/db.js";
import { isValidJobId } from "../middleware/validate.js";

/**
 * Generates clean slides PDF strictly for an existing job or a path validated inside UPLOAD_DIR.
 */
export const generateSlidesFromVideo = async (req, res, next) => {
  try {
    const { jobId, fps } = req.body || {};
    if (!isValidJobId(jobId)) {
      return res.status(400).json({ success: false, error: "A valid jobId is required" });
    }

    if (!isDbConnected()) {
      return res.status(503).json({ success: false, error: "Database is not connected" });
    }

    const job = await Job.findOne({ jobId }).lean();
    if (!job || !job.filePath) {
      return res.status(404).json({ success: false, error: "Job or source video not found" });
    }

    const safeVideoPath = resolveWithinDir(UPLOAD_DIR, job.filePath);
    const framesDir = await extractFrames(safeVideoPath, jobId, { fps: fps ?? 1 });
    const frameFiles = listFrameFiles(framesDir);

    const pdfUrl = await buildCleanSlidesPDF(frameFiles, jobId);
    await Job.updateOne({ jobId }, { slidesPdf: pdfUrl });

    return res.json({ success: true, pdfPath: pdfUrl });
  } catch (err) {
    return next(err);
  }
};
