import { test, expect } from "@playwright/test";
import { Buffer } from "node:buffer";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../");
const fixturePath = path.join(root, "qa-evidence/media/captioned-controlled-e2e.mp4");
const dispatchMatcher = /\/api\/studysnap\/dispatch(?:\?|$)/;

async function mockServerless(page, handle) {
  await page.route(dispatchMatcher, async (route) => {
    const target = new URL(route.request().url()).searchParams.get("path") || "";
    if (!await handle(route, target)) return route.fallback();
  });
}

test("Vercel production build extracts locally and sends bounded frame/audio dispatch requests", async ({ page }) => {
  const fixture = await fs.readFile(fixturePath);
  const calls = [];
  await mockServerless(page, async (route, target) => {
    const body = route.request().postDataBuffer() || Buffer.alloc(0);
    calls.push({ target, body, type: route.request().headers()["content-type"] });
    if (target === "/jobs") {
      await route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ success: true, jobId: "vercel-browser-e2e" }) });
      return true;
    }
    if (target === "/jobs/vercel-browser-e2e/frames") {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, inputFrames: 4, selected: [] }) });
      return true;
    }
    if (target === "/jobs/vercel-browser-e2e/transcription/0") {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, chunkIndex: 0, words: 16, durationMs: 70, sampledPeakRssMB: 96 }) });
      return true;
    }
    if (target === "/jobs/vercel-browser-e2e/complete") {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, jobId: "vercel-browser-e2e", status: "done" }) });
      return true;
    }
    if (target === "/jobs/vercel-browser-e2e?summary=true" || target === "/jobs/vercel-browser-e2e") {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ job: { jobId: "vercel-browser-e2e", status: "done", progress: 100, processingMode: "browser", transcript: "Fixture transcript", finalNotes: "Fixture notes", transcriptionData: { words: [] }, warnings: [] } }) });
      return true;
    }
    if (target === "/jobs/vercel-browser-e2e/flashcards") {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ cards: [], cached: true }) });
      return true;
    }
    return false;
  });
  await page.route("**/api/studysnap/proxy?path=**", async (route) => {
    const target = new URL(route.request().url()).searchParams.get("path") || "";
    if (!target.startsWith("/api/process/status/vercel-browser-e2e")) return route.fallback();
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ job: { jobId: "vercel-browser-e2e", status: "done", progress: 100, transcript: "Fixture transcript", finalNotes: "## Key Points\n- Fixture notes", transcriptionData: { words: [] }, stageMetrics: [], warnings: [] } }) });
  });

  const workerAssets = [];
  page.on("response", (response) => {
    if (/\/assets\/(?:worker|ffmpeg-core)-/.test(response.url())) workerAssets.push({ url: response.url(), status: response.status() });
  });

  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.getByLabel("Upload video file").setInputFiles({ name: "controlled-e2e.mp4", mimeType: "video/mp4", buffer: fixture });
  await page.getByRole("button", { name: /Browser-first study pack/ }).click();
  await expect(page).toHaveURL(/\/status\/vercel-browser-e2e$/);

  expect(calls.map(({ target }) => target)).toEqual([
    "/jobs",
    "/jobs/vercel-browser-e2e/frames",
    "/jobs/vercel-browser-e2e/transcription/0",
    "/jobs/vercel-browser-e2e/complete",
    "/jobs/vercel-browser-e2e?summary=true",
    "/jobs/vercel-browser-e2e",
    "/jobs/vercel-browser-e2e/flashcards",
  ]);
  expect(calls.every(({ body }) => body && body.byteLength < 4_500_000)).toBe(true);
  expect(calls.some(({ body }) => body.includes(fixture))).toBe(false);
  expect(calls.find(({ target }) => target.endsWith("/transcription/0"))?.type).toBe("audio/mpeg");
  expect(workerAssets.length).toBeGreaterThanOrEqual(3);
  expect(workerAssets.every(({ status }) => status === 200)).toBe(true);
});

test("a Gemini slide failure is explicit, transcription completes, and a user retry reuses saved audio", async ({ page }) => {
  const jobId = "123e4567-e89b-12d3-a456-426614174000";
  let creates = 0;
  let frames = 0;
  let resumes = 0;
  let transcriptRequests = 0;
  const targets = [];
  await mockServerless(page, async (route, target) => {
    targets.push({ method: route.request().method(), target });
    if (target === "/jobs") {
      creates += 1;
      await route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ success: true, jobId }) });
      return true;
    }
    if (target === `/jobs/${jobId}` || target === `/jobs/${jobId}?summary=true`) {
      if (route.request().method() === "DELETE") return route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ job: { jobId, processingMode: "browser", status: "partial", warnings: frames === 0 ? [] : ["Slide classification failed: Gemini timeout. Speech transcription will continue. Retrying this job will submit frames to Gemini again."], sourceDurationSeconds: 7.7, inputFrameCount: 4, processedFrameIndexes: [], transcribedChunkIds: frames === 0 ? [] : [0] } }) });
      return true;
    }
    if (target === `/jobs/${jobId}/resume`) {
      resumes += 1;
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, jobId, resumed: true }) });
      return true;
    }
    if (target === `/jobs/${jobId}/frames`) {
      frames += 1;
      if (frames === 1) await route.fulfill({ status: 504, contentType: "application/json", body: JSON.stringify({ error: "Gemini slide classification timed out. Speech transcription will continue." }) });
      else await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, inputFrames: 4, selected: [] }) });
      return true;
    }
    if (target === `/jobs/${jobId}/fail`) {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, status: "failed" }) });
      return true;
    }
    if (target === `/jobs/${jobId}/transcription/0`) {
      transcriptRequests += 1;
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, chunkIndex: 0 }) });
      return true;
    }
    if (target === `/jobs/${jobId}/complete`) {
      const payload = JSON.parse(route.request().postData() || "{}");
      if (frames === 1) expect(payload.warnings?.[0]).toContain("Slide classification failed:");
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, jobId, status: "done" }) });
      return true;
    }
    if (target === `/jobs/${jobId}/flashcards`) {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ cards: [], cached: true }) });
      return true;
    }
    return false;
  });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.getByLabel("Upload video file").setInputFiles(fixturePath);
  const firstFileMeta = await page.locator('input[type="file"]').evaluate((input) => ({ name: input.files[0].name, size: input.files[0].size, lastModified: input.files[0].lastModified }));
  const submit = page.getByRole("button", { name: /Browser-first study pack/ });
  await submit.click();
  await expect(page).toHaveURL(new RegExp(`/status/${jobId}$`));
  expect(frames).toBe(1);
  expect(transcriptRequests).toBe(1);
  const storedResume = await page.evaluate(() => sessionStorage.getItem("studysnap.vercel.resume.v1"));
  expect(storedResume, "resume state should remain after a slide-provider partial result").not.toBeNull();
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.getByLabel("Upload video file").setInputFiles(fixturePath);
  const retryFileMeta = await page.locator('input[type="file"]').evaluate((input) => ({ name: input.files[0].name, size: input.files[0].size, lastModified: input.files[0].lastModified }));
  expect(retryFileMeta).toEqual(firstFileMeta);
  const retrySubmit = page.getByRole("button", { name: /Browser-first study pack/ });
  await retrySubmit.click();
  await expect(page).toHaveURL(new RegExp(`/status/${jobId}$`));
  expect(creates, JSON.stringify(targets)).toBe(1);
  expect(frames).toBe(2);
  expect(resumes).toBe(1);
  expect(transcriptRequests).toBe(2); // The persisted chunk endpoint must return cached on retry; no second AI run in the real backend.
});

test("Vercel caption edits persist through the bridge and SRT/VTT downloads are generated in-browser", async ({ page }) => {
  const jobId = "123e4567-e89b-12d3-a456-426614174001";
  const job = {
    jobId,
    type: "file",
    processingMode: "browser",
    originalFileName: "caption-fixture.mp4",
    status: "done",
    progress: 100,
    sourceDurationSeconds: 4,
    transcriptionData: { words: [
      { word: "Hello", start: 0.2, end: 0.6 },
      { word: "from", start: 0.65, end: 0.9 },
      { word: "StudySnap", start: 1, end: 1.6 },
    ] },
    captionDraft: null,
    warnings: [],
  };
  let savedDraft;
  await mockServerless(page, async (route, target) => {
    if (target === `/jobs/${jobId}?summary=true` || target === `/jobs/${jobId}`) {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ job }) });
      return true;
    }
    if (target === `/jobs/${jobId}/captions`) {
      savedDraft = JSON.parse(route.request().postData() || "{}");
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, jobId }) });
      return true;
    }
    return false;
  });
  await page.route("**/api/studysnap/proxy?path=**", async (route) => {
    const target = new URL(route.request().url()).searchParams.get("path") || "";
    if (target === "/api/process/export/capabilities") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ burnedCaptions: false }) });
    return route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "Unexpected legacy route" }) });
  });

  await page.goto(`/reels/${jobId}`, { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("button", { name: "Save caption edits" })).toBeVisible();
  await page.getByRole("button", { name: "Save caption edits" }).click();
  await expect(page.getByRole("alert")).toContainText("Caption edits saved");
  expect(savedDraft?.words).toHaveLength(3);

  for (const format of ["srt", "vtt"]) {
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: `Export .${format.toUpperCase()}` }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe(`${jobId}.${format}`);
    const outputPath = path.join(os.tmpdir(), `studysnap-${jobId}.${format}`);
    await download.saveAs(outputPath);
    const output = await fs.readFile(outputPath, "utf8");
    expect(output).toContain(format === "srt" ? "00:00:00,200 -->" : "WEBVTT");
    expect(output).toContain("Hello from StudySnap");
    await fs.rm(outputPath, { force: true });
  }
});
