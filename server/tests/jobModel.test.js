import test from "node:test";
import assert from "node:assert/strict";
import Job from "../src/models/job.model.js";

test("partial jobs can persist user-facing warnings", async () => {
  const job = new Job({
    jobId: "test-partial-job",
    status: "partial",
    progress: 100,
    warnings: ["Study notes could not be generated."],
  });
  await job.validate();
  assert.equal(job.status, "partial");
  assert.deepEqual([...job.warnings], ["Study notes could not be generated."]);
});
