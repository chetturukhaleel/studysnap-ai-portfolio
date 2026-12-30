import Job from "../models/job.model.js";
import { cleanupBrowserJobInputs, runJob } from "../services/video.service.js";
import { isDbConnected } from "../utils/db.js";

const queue = [];
const queuedSet = new Set();
let running = false;

export function enqueueJob(jobId) {
  if (!jobId || queuedSet.has(jobId)) return;
  queuedSet.add(jobId);
  queue.push(jobId);
  processQueue();
}

async function processQueue() {
  if (running) return;
  running = true;

  while (queue.length > 0) {
    const jobId = queue.shift();
    queuedSet.delete(jobId);

    try {
      if (!isDbConnected()) {
        console.warn(`Cannot process job ${jobId}: database is not connected`);
        continue;
      }

      const job = await Job.findOne({ jobId });
      if (!job) {
        console.warn(`Skipping missing job ${jobId}`);
        continue;
      }

      console.log(`▶ Processing job ${jobId}`);
      await runJob(jobId);
      console.log(`Job processing finished ${jobId}`);
    } catch (err) {
      console.error(`❌ Job failed ${jobId}:`, err.message);
      try {
        await Job.updateOne({ jobId }, { status: "failed", error: err.message, completedAt: new Date() });
        await cleanupBrowserJobInputs(jobId);
      } catch (dbErr) {
        console.error("Failed to persist job error state:", dbErr.message);
      }
    }
  }

  running = false;
}

/**
 * Recovers queued jobs after a server restart and marks interrupted processing jobs as failed
 * so they do not hang indefinitely at partial progress.
 */
async function recoverPendingJobs() {
  if (!isDbConnected()) return;

  const interruptedBrowserJobs = await Job.find({
    status: { $in: ["processing", "downloading"] },
    processingMode: "browser",
  }).select("jobId").lean();
  for (const job of interruptedBrowserJobs) await cleanupBrowserJobInputs(job.jobId);

  const interrupted = await Job.updateMany(
    { status: { $in: ["processing", "downloading"] } },
    { status: "failed", error: "Processing or download was interrupted by a server restart. Please try again." }
  );
  if (interrupted.modifiedCount > 0) {
    console.warn(`⚠️  Marked ${interrupted.modifiedCount} interrupted job(s) as failed`);
  }

  const pending = await Job.find({ status: "queued" }).sort({ createdAt: 1 }).select("jobId").lean();
  for (const doc of pending) {
    enqueueJob(doc.jobId);
  }
  if (pending.length > 0) {
    console.log(`🔁 Re-enqueued ${pending.length} pending job(s)`);
  }
}

export default {
  start: async () => {
    console.log("Job manager ready");
    await recoverPendingJobs();
    processQueue();
  },
  enqueueJob,
};
