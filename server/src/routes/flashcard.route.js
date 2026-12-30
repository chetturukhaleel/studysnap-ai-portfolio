import { Router } from "express";
import { getFlashcards } from "../controllers/flashcard.controller.js";
import { requireValidJobId, createRateLimiter } from "../middleware/validate.js";

const router = Router();
const flashcardLimiter = createRateLimiter({ windowMs: 60_000, max: 20 });

router.get("/:jobId", flashcardLimiter, requireValidJobId("jobId"), getFlashcards);

export default router;
