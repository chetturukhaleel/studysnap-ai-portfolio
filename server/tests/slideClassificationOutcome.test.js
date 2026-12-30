import test from "node:test";
import assert from "node:assert/strict";
import { resolveSlideClassificationOutcome } from "../src/utils/slideClassificationOutcome.js";

test("failed or empty classification never substitutes the first arbitrary frame", () => {
  const availableFrames = ["frame-0000.jpg", "frame-0001.jpg"];
  assert.deepEqual(resolveSlideClassificationOutcome([], availableFrames, new Error("Gemini timed out")), {
    selectedFrames: [],
    warning: "Slide classification failed; no slide PDF was created.",
  });
  assert.deepEqual(resolveSlideClassificationOutcome([], availableFrames), {
    selectedFrames: [],
    warning: "No reliable slide frames were identified; no slide PDF was created.",
  });
  assert.deepEqual(resolveSlideClassificationOutcome(["slide-1.jpg"], availableFrames), {
    selectedFrames: ["slide-1.jpg"],
    warning: null,
  });
});
