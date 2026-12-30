import { classifyFrames } from "../services/frameClassifier.service.js";

process.once("message", async ({ framesDir, options }) => {
  try {
    const result = await classifyFrames(framesDir, options, ({ completedBatches, totalBatches }) => {
      if (totalBatches > 0) process.send?.({ type: "progress", progress: 30 + Math.round((completedBatches / totalBatches) * 15) });
    });
    process.send?.(result);
  } catch (error) {
    process.send?.({ error: error.message });
  }
});
