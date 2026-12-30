import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import Job from "../src/models/job.model.js";
import { regenerateServerlessNotes } from "../src/controllers/serverlessPersistence.controller.js";

function capture() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

function queryResult(value) {
  return { select() { return this; }, lean: async () => value };
}

test("notes regeneration persists notes only for a completed browser job with source transcript", async (t) => {
  const originalReadyState = mongoose.connection.readyState;
  const originalFindOneAndUpdate = Job.findOneAndUpdate;
  const originalFindOne = Job.findOne;
  const jobId = "98c67065-45cf-4e16-bc2f-011dc2e61166";
  const updates = [];
  const fallbackJob = { processingMode: "browser", status: "partial", transcript: "Python is a programming language." };
  mongoose.connection.readyState = 1;
  t.after(() => {
    mongoose.connection.readyState = originalReadyState;
    Job.findOneAndUpdate = originalFindOneAndUpdate;
    Job.findOne = originalFindOne;
  });

  Job.findOneAndUpdate = (filter, update, options) => {
    updates.push({ filter, update, options });
    return queryResult({ jobId });
  };
  Job.findOne = () => queryResult(fallbackJob);

  const res = capture();
  let nextError;
  await regenerateServerlessNotes({ params: { jobId }, body: {
    finalNotes: "Python is a general-purpose programming language.",
    stageMetric: { stage: "notes_regeneration", outcome: "success", provider: "groq", durationMs: 240, sampledPeakRssMB: 98, transcript: "private text must not persist" },
  } }, res, (error) => { nextError = error; });

  assert.equal(nextError, undefined);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { success: true, jobId, notesMode: "extractive" });
  assert.equal(updates.length, 1);
  assert.equal(updates[0].filter.processingMode, "browser");
  assert.deepEqual(updates[0].filter.status, { $in: ["partial", "done"] });
  assert.ok(updates[0].filter.transcript.$regex.test(fallbackJob.transcript));
  assert.deepEqual(updates[0].update.$set, {
    finalNotes: "Python is a general-purpose programming language.",
    notesMode: "extractive",
  });
  assert.deepEqual(updates[0].update.$push.stageMetrics, {
    stage: "notes_regeneration", outcome: "success", provider: "groq", durationMs: 240, sampledPeakRssMB: 98,
  });
  assert.deepEqual(updates[0].update.$pull, { warnings: "AI notes generation was unavailable; the displayed notes are verbatim transcript excerpts, not an AI-generated summary." });
  assert.equal(JSON.stringify(updates[0].update).includes("private text"), false);

  const fallback = capture();
  await regenerateServerlessNotes({ params: { jobId }, body: { finalNotes: "Verbatim Source Excerpts", notesMode: "verbatim_fallback" } }, fallback, () => {});
  assert.equal(fallback.statusCode, 200);
  assert.equal(fallback.body.notesMode, "verbatim_fallback");
  assert.deepEqual(updates[1].update.$addToSet, {
    warnings: "AI notes generation was unavailable; the displayed notes are verbatim transcript excerpts, not an AI-generated summary.",
  });

  const invalid = capture();
  let invalidError;
  await regenerateServerlessNotes({ params: { jobId }, body: { finalNotes: "   " } }, invalid, (error) => { invalidError = error; });
  assert.equal(invalidError?.status, 400);
  assert.equal(updates.length, 2, "invalid notes must not issue a database update");

  Job.findOneAndUpdate = () => queryResult(null);
  Job.findOne = () => queryResult({ processingMode: "browser", status: "processing", transcript: "source" });
  const active = capture();
  await regenerateServerlessNotes({ params: { jobId }, body: { finalNotes: "Grounded notes" } }, active, () => {});
  assert.equal(active.statusCode, 409);

  Job.findOne = () => queryResult({ processingMode: "browser", status: "partial", transcript: "  " });
  const noTranscript = capture();
  await regenerateServerlessNotes({ params: { jobId }, body: { finalNotes: "Grounded notes" } }, noTranscript, () => {});
  assert.equal(noTranscript.statusCode, 422);
});
