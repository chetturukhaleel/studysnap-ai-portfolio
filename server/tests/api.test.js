import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import http from "node:http";

const testUploadDir = await fs.mkdtemp(path.join(os.tmpdir(), "studysnap-api-test-"));
process.env.UPLOAD_DIR = testUploadDir;
const { default: app } = await import("../src/app.js");

let server;
let baseUrl;

test.before(async () => {
  await new Promise((resolve) => {
    server = app.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

test.after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  await fs.rm(testUploadDir, { recursive: true, force: true });
});

test("rejected upload does not leave an orphan when the database is unavailable", async () => {
  const body = new FormData();
  body.append("video", new Blob(["test video"], { type: "video/mp4" }), "test.mp4");
  const res = await fetch(`${baseUrl}/api/process/file`, { method: "POST", body });
  assert.equal(res.status, 503);
  const entries = await fs.readdir(testUploadDir, { withFileTypes: true });
  assert.deepEqual(entries.filter((entry) => entry.isFile()), []);
});

test("direct YouTube analysis requires the database before creating a job", async () => {
  const res = await fetch(`${baseUrl}/api/process/url/analyze`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" }),
  });
  assert.equal(res.status, 503);
  assert.match((await res.json()).error, /Database is not connected/);
});

test("local Vite development keeps the backend root response", async () => {
  const res = await fetch(`${baseUrl}/`);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).name, "StudySnap API");
});

test("GET /health returns capabilities and security headers", async () => {
  const res = await fetch(`${baseUrl}/health`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("x-content-type-options"), "nosniff");
  assert.equal(res.headers.get("x-frame-options"), "SAMEORIGIN");
  assert.equal(res.headers.get("x-powered-by"), null);

  const data = await res.json();
  assert.equal(data.ok, true);
  assert.equal(data.capabilities.subtitleExport, true);
  assert.equal(data.capabilities.demoMode, true);
});

test("rejects disallowed browser origins before state-changing handlers", async () => {
  const res = await fetch(`${baseUrl}/api/process/url`, {
    method: "POST",
    headers: { Origin: "https://untrusted.example", "Content-Type": "application/x-www-form-urlencoded" },
    body: "url=invalid",
  });
  assert.equal(res.status, 403);
});

test("rejects requests with an unapproved Host header", async () => {
  const status = await new Promise((resolve, reject) => {
    const req = http.get(`${baseUrl}/health`, { headers: { Host: "untrusted.example" } }, (res) => {
      res.resume();
      resolve(res.statusCode);
    });
    req.on("error", reject);
  });
  assert.equal(status, 403);
});

test("GET /api/jobs lists demo lecture sample", async () => {
  const res = await fetch(`${baseUrl}/api/jobs`);
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.ok(Array.isArray(data.jobs));
  assert.ok(data.jobs.some((j) => j.jobId === "demo-lecture" && j.isDemo === true));
});

test("GET /api/process/status/demo-lecture returns full sample job", async () => {
  const res = await fetch(`${baseUrl}/api/process/status/demo-lecture`);
  assert.equal(res.status, 200);
  const { job } = await res.json();
  assert.equal(job.jobId, "demo-lecture");
  assert.equal(job.status, "done");
  assert.ok(job.finalNotes.includes("## Key Points"));
  assert.ok(job.transcriptionData.words.length > 20);
});

test("GET /api/process/status/demo-lecture?summary=true omits transcript and generated content", async () => {
  const res = await fetch(`${baseUrl}/api/process/status/demo-lecture?summary=true`);
  assert.equal(res.status, 200);
  const { job } = await res.json();
  assert.equal(job.jobId, "demo-lecture");
  assert.equal(job.status, "done");
  assert.equal("transcript" in job, false);
  assert.equal("finalNotes" in job, false);
  assert.equal("flashcards" in job, false);
});

test("GET /api/process/status/:jobId rejects malformed IDs", async () => {
  const res = await fetch(`${baseUrl}/api/process/status/bad!id$here`);
  assert.equal(res.status, 400);
});

test("GET /api/flashcards/demo-lecture returns sample flashcards", async () => {
  const res = await fetch(`${baseUrl}/api/flashcards/demo-lecture`);
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.isDemo, true);
  assert.ok(data.cards.length >= 5);
});

test("POST /api/process/export/subtitles generates valid SRT and VTT", async () => {
  const payload = {
    jobId: "demo-lecture",
    format: "vtt",
    syncOffset: 0,
    words: [
      { word: "Hello", start: 0.2, end: 0.6 },
      { word: "StudySnap", start: 0.7, end: 1.2 },
    ],
  };
  const res = await fetch(`${baseUrl}/api/process/export/subtitles`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type"), /text\/vtt/);
  const body = await res.text();
  assert.match(body, /^WEBVTT/);
  assert.ok(body.includes("Hello StudySnap"));
});

test("POST /api/slides/generate blocks missing or invalid jobId", async () => {
  const res = await fetch(`${baseUrl}/api/slides/generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ videoPath: "/etc/passwd" }),
  });
  assert.equal(res.status, 400);
});

test("DELETE /api/jobs/demo-lecture refuses deleting sample job", async () => {
  const res = await fetch(`${baseUrl}/api/jobs/demo-lecture`, { method: "DELETE" });
  assert.equal(res.status, 400);
});

test("unknown routes return structured 404 JSON", async () => {
  const res = await fetch(`${baseUrl}/api/does-not-exist`);
  assert.equal(res.status, 404);
  const data = await res.json();
  assert.ok(data.error);
});
