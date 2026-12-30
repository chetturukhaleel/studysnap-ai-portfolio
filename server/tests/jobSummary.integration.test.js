import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import mongoose from "mongoose";

test("job history and polling summaries avoid returning full transcripts and generated content", { skip: !process.env.TEST_MONGODB_URI }, async () => {
  const uri = new URL(process.env.TEST_MONGODB_URI);
  assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(uri.hostname), "test database must be local");
  assert.match(uri.pathname, /test/i, "test database name must contain 'test'");
  const uploadDir = await fs.mkdtemp(path.join(os.tmpdir(), "studysnap-job-summary-"));
  process.env.UPLOAD_DIR = uploadDir;
  const [{ default: app }, { default: Job }] = await Promise.all([
    import("../src/app.js?job-summary-test"),
    import("../src/models/job.model.js"),
  ]);
  const jobId = `test-${randomUUID()}`;
  const legacyJobId = `test-${randomUUID()}`;
  let server;
  await mongoose.connect(process.env.TEST_MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
  try {
    const transcript = "source speech ".repeat(5000);
    await Job.create({ jobId, type: "url", originalFileName: "", sourceUrl: "Public lecture", status: "processing", progress: 35, transcript, finalNotes: "source notes", flashcards: [{ front: "Q", back: "A" }] });
    await Job.create({ jobId: legacyJobId, type: "url", originalFileName: "Legacy lecture", status: "done", finalNotes: "", notes: "legacy notes" });
    server = await new Promise((resolve) => {
      const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
    });
    const base = `http://127.0.0.1:${server.address().port}`;
    const summaryResponse = await fetch(`${base}/api/process/status/${jobId}?summary=true`);
    const summaryText = await summaryResponse.text();
    const summary = JSON.parse(summaryText);
    assert.equal(summary.job.status, "processing");
    assert.equal("transcript" in summary.job, false);
    assert.equal("transcriptionData" in summary.job, false);

    const fullResponse = await fetch(`${base}/api/process/status/${jobId}`);
    const fullText = await fullResponse.text();
    const full = JSON.parse(fullText);
    assert.equal(full.job.transcript, transcript);
    assert.ok(Buffer.byteLength(summaryText) < Buffer.byteLength(fullText) / 100, "active polling payload should omit the large transcript");

    const historyResponse = await (await fetch(`${base}/api/jobs`)).json();
    const history = historyResponse.jobs.find((job) => job.jobId === jobId);
    assert.equal(history.originalFileName, "Public lecture");
    assert.equal(history.hasTranscript, true);
    assert.equal(history.hasNotes, true);
    assert.equal(history.flashcardsCount, 1);
    assert.equal("transcript" in history, false);
    assert.equal("finalNotes" in history, false);
    const oldHistoryProjection = await Job.find({ jobId }).select("jobId type originalFileName sourceUrl status progress finalNotes notes transcript slidesPdf flashcards createdAt error").lean();
    const priorDbBytes = Buffer.byteLength(JSON.stringify(oldHistoryProjection));
    const currentListBytes = Buffer.byteLength(JSON.stringify(history));
    assert.ok(priorDbBytes > currentListBytes * 100, "aggregation should avoid transferring source transcript content for the history list");
    const legacyHistory = historyResponse.jobs.find((job) => job.jobId === legacyJobId);
    assert.equal(legacyHistory.hasNotes, true, "legacy notes remain discoverable when finalNotes is an empty string");
    console.info("Measured job list query payload", JSON.stringify({ priorDbBytes, currentListBytes, reduction: Number((priorDbBytes / currentListBytes).toFixed(1)) }));
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    await Job.deleteOne({ jobId });
    await Job.deleteOne({ jobId: legacyJobId });
    await mongoose.disconnect();
    await fs.rm(uploadDir, { recursive: true, force: true });
  }
});
