import Job from "../models/job.model.js";
import { generateFlashcards } from "../services/flashcard.service.js";
import { DEMO_JOB_ID, DEMO_FLASHCARDS } from "../data/demoJob.js";
import { isDbConnected } from "../utils/db.js";

const inFlight = new Map();

export async function getFlashcards(req, res, next) {
  try {
    const { jobId } = req.params;
    const forceRefresh = req.query.refresh === "true";

    if (jobId === DEMO_JOB_ID) {
      return res.json({
        jobId,
        isDemo: true,
        cached: true,
        provider: "sample",
        count: DEMO_FLASHCARDS.length,
        cards: DEMO_FLASHCARDS,
      });
    }

    if (!isDbConnected()) {
      return res.status(503).json({ error: "Database is not connected" });
    }

    const job = await Job.findOne({ jobId });
    if (!job) {
      return res.status(404).json({ error: "Job not found" });
    }

    // Serve cached flashcards from MongoDB unless explicitly refreshed
    if (!forceRefresh && Array.isArray(job.flashcards) && job.flashcards.length > 0) {
      return res.json({
        jobId,
        cached: true,
        provider: job.flashcardProvider || "unknown",
        count: job.flashcards.length,
        cards: job.flashcards,
      });
    }

    const notes = job.finalNotes || job.notes || "";
    const transcript = job.transcript || "";

    if (!notes && !transcript) {
      return res.json({ jobId, cached: false, count: 0, cards: [] });
    }

    let result;
    try {
      let pending = inFlight.get(jobId);
      if (!pending) {
        pending = (async () => {
          const generated = await generateFlashcards({ notes, transcript });
          await Job.updateOne({ jobId }, { flashcards: generated.cards, flashcardProvider: generated.provider });
          return generated;
        })().finally(() => inFlight.delete(jobId));
        inFlight.set(jobId, pending);
      }
      result = await pending;
    } catch {
      const error = new Error("Flashcard generation failed. Check the configured AI providers and try again.");
      error.status = 502;
      throw error;
    }

    return res.json({
      jobId,
      cached: false,
      provider: result.provider,
      count: result.cards.length,
      cards: result.cards,
    });
  } catch (err) {
    return next(err);
  }
}
