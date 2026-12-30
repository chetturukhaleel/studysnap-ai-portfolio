import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import app from "../src/app.js";
import Job from "../src/models/job.model.js";

test("caption draft persists without changing the original transcript", { skip: !process.env.TEST_MONGODB_URI }, async () => {
  const uri = new URL(process.env.TEST_MONGODB_URI);
  assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(uri.hostname), "test database must be local");
  assert.match(uri.pathname, /test/i, "test database name must contain 'test'");
  const jobId = `test-${randomUUID()}`;
  let server;
  await mongoose.connect(process.env.TEST_MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
  try {
    await Job.create({ jobId, status: "done", transcript: "original", transcriptionData: { words: [{ word: "original", start: 0, end: 0.5 }] } });
    server = await new Promise((resolve) => {
      const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
    });
    const base = `http://127.0.0.1:${server.address().port}`;
    const draft = { words: [{ word: "edited", start: 0, end: 0.5 }], style: "neon", fontSize: 40, yPos: 68, textColor: "#00ffff", syncOffset: 0.2 };
    const put = (body) => fetch(`${base}/api/process/captions/${jobId}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    assert.equal((await put(draft)).status, 200);
    assert.equal((await put({ ...draft, syncOffset: 5 })).status, 400);
    const { job } = await (await fetch(`${base}/api/process/status/${jobId}`)).json();
    assert.equal(job.captionDraft.words[0].word, "edited");
    assert.equal(job.transcriptionData.words[0].word, "original");
    assert.equal(job.captionDraft.syncOffset, 0.2);
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    await Job.deleteOne({ jobId });
    await mongoose.disconnect();
  }
});
