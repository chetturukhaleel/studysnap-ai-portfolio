import { test, expect } from "@playwright/test";
import { promisify } from "node:util";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const execFileAsync = promisify(execFile);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../");
const fixturePath = path.join(root, "qa-evidence/media/controlled-caption-export-source.mp4");
const jobId = "87654321-1234-4234-9234-123456789abc";
const portraitJobId = "87654321-1234-4234-9234-123456789abd";

async function mockJobStatusRoutes(page, jobs) {
  const jobMap = jobs instanceof Map ? jobs : new Map([[jobs.jobId, jobs]]);
  const replyWithJob = async (route, requestedId) => {
    const job = jobMap.get(requestedId);
    if (!job) return route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ error: "Unknown test job" }) });
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ job }) });
  };
  await page.route("**/api/studysnap/dispatch?path=**", async (route) => {
    const request = route.request();
    const target = new URL(request.url()).searchParams.get("path") || "";
    const match = target.match(/^\/jobs\/([0-9a-f-]{36})(?:\?summary=true)?$/i);
    if (request.method() === "GET" && match) return replyWithJob(route, match[1]);
    return route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ error: "Unexpected Vercel test request" }) });
  });
  await page.route("**/api/process/status/*", async (route) => {
    const jobId = new URL(route.request().url()).pathname.match(/\/api\/process\/status\/([0-9a-f-]{36})$/i)?.[1];
    return replyWithJob(route, jobId || "");
  });
  await page.route("**/api/process/export/capabilities", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ burnedCaptions: false, srt: true, vtt: true }),
  }));
}

async function decodedAudioStats(filePath) {
  const { stdout } = await execFileAsync("ffmpeg", [
    "-v", "error", "-i", filePath, "-vn", "-ac", "1", "-ar", "16000", "-f", "f32le", "pipe:1",
  ], { encoding: null, maxBuffer: 8 * 1024 * 1024 });
  const sampleCount = Math.floor(stdout.length / 4);
  let energy = 0;
  let peak = 0;
  for (let index = 0; index < sampleCount; index += 1) {
    const sample = stdout.readFloatLE(index * 4);
    energy += sample * sample;
    peak = Math.max(peak, Math.abs(sample));
  }
  return {
    sampleCount,
    durationSeconds: sampleCount / 16_000,
    rms: sampleCount ? Math.sqrt(energy / sampleCount) : 0,
    peak,
  };
}

test("canceling a local export releases the browser recorder so retry succeeds", async ({ page }) => {
  test.setTimeout(180_000);
  const jobId = "87654321-1234-4234-9234-123456789ac0";
  const fixture = path.join(root, "qa-evidence/media/controlled-caption-export-source-portrait.mp4");
  const job = {
    jobId,
    status: "done",
    progress: 100,
    processingMode: "browser",
    originalFileName: "controlled-caption-export-source-portrait.mp4",
    sourceDurationSeconds: 3,
    transcriptionData: { words: [{ word: "Retry", start: 0.2, end: 0.9 }] },
    captionDraft: null,
    warnings: [],
  };
  await mockJobStatusRoutes(page, job);
  await page.goto(`/reels/${jobId}`, { waitUntil: "domcontentloaded" });
  await page.getByLabel("Local source for MP4 export").setInputFiles(fixture);
  await expect(page.getByText(/controlled-caption-export-source-portrait\.mp4 selected · ready/)).toBeVisible();
  await page.getByRole("button", { name: "Export Captioned MP4" }).click();
  await expect(page.getByRole("button", { name: /Cancel local export/ })).toContainText(/· [1-9]\d?%/, { timeout: 10_000 });
  await page.getByRole("button", { name: /Cancel local export/ }).click();
  await expect(page.getByRole("alert")).toContainText("Local video export canceled");
  await page.waitForTimeout(250);
  const downloadPromise = page.waitForEvent("download", { timeout: 30_000 });
  await page.getByRole("button", { name: "Export Captioned MP4" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/-captioned\.mp4$/);
  const tempPath = path.join(os.tmpdir(), `studysnap-${jobId}-cancel-retry.mp4`);
  await download.saveAs(tempPath);
  const { stdout } = await execFileAsync("ffprobe", [
    "-v", "error", "-show_entries", "format=duration:stream=codec_name,codec_type,width,height", "-of", "json", tempPath,
  ]);
  const probe = JSON.parse(stdout);
  const videoTrack = probe.streams.find((stream) => stream.codec_type === "video");
  const audioTrack = probe.streams.find((stream) => stream.codec_type === "audio");
  expect(videoTrack?.codec_name).toBe("h264");
  expect([videoTrack?.width, videoTrack?.height]).toEqual([360, 640]);
  expect(audioTrack?.codec_name).toBe("aac");
  expect(Number(probe.format.duration)).toBeGreaterThan(2.9);
  expect(Number(probe.format.duration)).toBeLessThan(3.2);
});

test("browser-mode caption editor reselects the local source and downloads a real captioned MP4", async ({ page }) => {
  test.setTimeout(180_000);
  const job = {
    jobId,
    status: "done",
    progress: 100,
    processingMode: "browser",
    originalFileName: "captioned-controlled-e2e.mp4",
    sourceDurationSeconds: 7.708,
    sourceUrl: null,
    transcriptionData: {
      words: [
        { word: "Welcome!", start: 0.1, end: 0.6 },
        { word: "to", start: 0.65, end: 0.8 },
        { word: "StudySnap,", start: 0.85, end: 1.3 },
        { word: "a", start: 1.4, end: 1.55 },
        { word: "database", start: 1.56, end: 2.1 },
        { word: "stores", start: 2.1, end: 2.6 },
        { word: "structured", start: 3.1, end: 3.5 },
        { word: "information.", start: 3.5, end: 4.28 },
        { word: "Captions", start: 5.54, end: 5.85 },
        { word: "show", start: 5.85, end: 6.1 },
        { word: "spoken", start: 6.1, end: 6.56 },
        { word: "words", start: 6.56, end: 6.9 },
        { word: "at", start: 6.9, end: 7.0 },
        { word: "the", start: 7.0, end: 7.1 },
        { word: "right", start: 7.1, end: 7.4 },
        { word: "time.", start: 7.4, end: 7.7 },
      ],
    },
    captionDraft: null,
    warnings: [],
  };
  await mockJobStatusRoutes(page, job);

  await page.goto(`/reels/${jobId}`, { waitUntil: "domcontentloaded" });
  const input = page.getByLabel("Local source for MP4 export");
  await input.setInputFiles(fixturePath);
  await expect(page.getByText(/controlled-caption-export-source\.mp4 selected · ready/)).toBeVisible();
  const exportStartedAt = Date.now();
  const downloadPromise = page.waitForEvent("download", { timeout: 150_000 });
  await page.getByRole("button", { name: "Export Captioned MP4" }).click();
  await expect.poll(() => page.locator("video").evaluate((video) => video.loop)).toBe(false);
  const download = await downloadPromise;
  await expect.poll(() => page.locator("video").evaluate((video) => video.loop)).toBe(true);
  const exportElapsedMs = Date.now() - exportStartedAt;
  console.log(`Browser MP4 export: ${exportElapsedMs} ms wall time for 7.708 s 640x360 source`);
  expect(exportElapsedMs).toBeLessThan(120_000);
  expect(download.suggestedFilename()).toMatch(/-captioned\.mp4$/);

  const tempPath = path.join(os.tmpdir(), `studysnap-${jobId}.mp4`);
  await download.saveAs(tempPath);
  const stat = await fs.stat(tempPath);
  expect(stat.size).toBeGreaterThan(10_000);
  const header = await fs.readFile(tempPath).then((buffer) => buffer.subarray(4, 8).toString("ascii"));
  expect(header).toBe("ftyp");

  const { stdout } = await execFileAsync("ffprobe", [
    "-v", "error", "-show_entries", "format=duration:stream=codec_name,codec_type,width,height",
    "-of", "json", tempPath,
  ]);
  const probe = JSON.parse(stdout);
  const videoTrack = probe.streams.find((stream) => stream.codec_type === "video");
  const audioTrack = probe.streams.find((stream) => stream.codec_type === "audio");
  expect(videoTrack?.codec_name).toBe("h264");
  expect(videoTrack?.width).toBe(640);
  expect(videoTrack?.height).toBe(360);
  expect(audioTrack?.codec_name).toBe("aac");
  expect(Number(probe.format.duration)).toBeGreaterThan(7.5);
  expect(Number(probe.format.duration)).toBeLessThan(7.9);

  // A stream declaration alone is not evidence that a listener can hear it.
  // Decode both real fixture and export and compare signal energy as a guard
  // against silent MediaRecorder audio tracks.
  const sourceAudio = await decodedAudioStats(fixturePath);
  const exportedAudio = await decodedAudioStats(tempPath);
  console.log("Decoded MP4 audio (source → export):", sourceAudio, "→", exportedAudio);
  expect(sourceAudio.rms).toBeGreaterThan(0.01);
  expect(exportedAudio.rms).toBeGreaterThan(0.01);
  expect(exportedAudio.peak).toBeGreaterThan(0.05);
  const energyRatio = exportedAudio.rms / sourceAudio.rms;
  expect(energyRatio).toBeGreaterThan(0.5);
  expect(energyRatio).toBeLessThan(1.5);
});

test("local caption export preserves a portrait source's 9:16 dimensions", async ({ page }) => {
  test.setTimeout(180_000);
  const portraitFixture = path.join(root, "qa-evidence/media/controlled-caption-export-source-portrait.mp4");
  const job = {
    jobId: portraitJobId,
    status: "done",
    progress: 100,
    processingMode: "browser",
    originalFileName: "controlled-caption-export-source-portrait.mp4",
    sourceDurationSeconds: 3,
    transcriptionData: { words: [{ word: "Portrait", start: 0.3, end: 1.0 }, { word: "caption", start: 1.05, end: 1.7 }] },
    captionDraft: null,
    warnings: [],
  };
  await mockJobStatusRoutes(page, job);

  await page.goto(`/reels/${portraitJobId}`, { waitUntil: "domcontentloaded" });
  await page.getByLabel("Local source for MP4 export").setInputFiles(portraitFixture);
  await expect(page.getByText(/controlled-caption-export-source-portrait\.mp4 selected · ready/)).toBeVisible();
  const downloadPromise = page.waitForEvent("download", { timeout: 60_000 });
  await page.getByRole("button", { name: "Export Captioned MP4" }).click();
  const download = await downloadPromise;
  const tempPath = path.join(os.tmpdir(), `studysnap-${portraitJobId}.mp4`);
  await download.saveAs(tempPath);
  const { stdout } = await execFileAsync("ffprobe", [
    "-v", "error", "-show_entries", "format=duration:stream=codec_name,codec_type,width,height",
    "-of", "json", tempPath,
  ]);
  const probe = JSON.parse(stdout);
  const videoTrack = probe.streams.find((stream) => stream.codec_type === "video");
  const audioTrack = probe.streams.find((stream) => stream.codec_type === "audio");
  expect(videoTrack?.codec_name).toBe("h264");
  expect(videoTrack?.width).toBe(360);
  expect(videoTrack?.height).toBe(640);
  expect(audioTrack?.codec_name).toBe("aac");
  expect(Number(probe.format.duration)).toBeGreaterThan(2.9);
  expect(Number(probe.format.duration)).toBeLessThan(3.2);
});

test("local caption export preserves 4:3 and square dimensions after navigating between jobs", async ({ page }) => {
  test.setTimeout(180_000);
  const cases = [
    { id: "87654321-1234-4234-9234-123456789abe", name: "controlled-caption-export-source-4x3.mp4", width: 640, height: 480 },
    { id: "87654321-1234-4234-9234-123456789abf", name: "controlled-caption-export-source-square.mp4", width: 360, height: 360 },
  ].map((item) => ({ ...item, fixture: path.join(root, "qa-evidence/media", item.name) }));
  const jobs = new Map(cases.map((item) => [item.id, {
    jobId: item.id,
    status: "done",
    progress: 100,
    processingMode: "browser",
    originalFileName: item.name,
    sourceDurationSeconds: 3,
    transcriptionData: { words: [{ word: "StudySnap", start: 0.2, end: 0.9 }, { word: "captions", start: 1.0, end: 1.8 }] },
    captionDraft: null,
    warnings: [],
  }]));
  await mockJobStatusRoutes(page, jobs);

  for (const item of cases) {
    if (item === cases[0]) await page.goto(`/reels/${item.id}`, { waitUntil: "domcontentloaded" });
    else {
      await page.evaluate((jobId) => {
        window.history.pushState({}, "", `/reels/${jobId}`);
        window.dispatchEvent(new PopStateEvent("popstate"));
      }, item.id);
      await expect(page.getByText(/controlled-caption-export-source-4x3\.mp4 selected · ready/)).toHaveCount(0);
    }
    await page.getByLabel("Local source for MP4 export").setInputFiles(item.fixture);
    await expect(page.getByText(new RegExp(`${item.name.replaceAll(".", "\\.")} selected · ready`))).toBeVisible();
    console.log(`Recorder capabilities before ${item.width}x${item.height}:`, await page.evaluate(() => ({
      webmVp8: MediaRecorder.isTypeSupported("video/webm;codecs=vp8,opus"),
      webmVp9: MediaRecorder.isTypeSupported("video/webm;codecs=vp9,opus"),
      mp4Avc: MediaRecorder.isTypeSupported("video/mp4;codecs=avc1.42E01E,mp4a.40.2"),
      video: [document.querySelector("video")?.videoWidth, document.querySelector("video")?.videoHeight],
      readyState: document.querySelector("video")?.readyState,
    })));
    const downloadPromise = page.waitForEvent("download", { timeout: 60_000 });
    await page.getByRole("button", { name: "Export Captioned MP4" }).click();
    const outcome = await Promise.race([
      downloadPromise.then((download) => ({ download })),
      page.getByRole("alert").waitFor({ state: "visible", timeout: 15_000 }).then(async () => ({ error: await page.getByRole("alert").innerText() })),
    ]);
    if (outcome.error) throw new Error(`Local MP4 export failed for ${item.width}x${item.height}: ${outcome.error}`);
    const { download } = outcome;
    const tempPath = path.join(os.tmpdir(), `studysnap-${item.id}.mp4`);
    await download.saveAs(tempPath);
    const { stdout } = await execFileAsync("ffprobe", [
      "-v", "error", "-show_entries", "stream=codec_name,codec_type,width,height", "-of", "json", tempPath,
    ]);
    const tracks = JSON.parse(stdout).streams;
    const videoTrack = tracks.find((stream) => stream.codec_type === "video");
    const audioTrack = tracks.find((stream) => stream.codec_type === "audio");
    expect(videoTrack?.codec_name).toBe("h264");
    expect(videoTrack?.width).toBe(item.width);
    expect(videoTrack?.height).toBe(item.height);
    expect(audioTrack?.codec_name).toBe("aac");
  }
});

test("caption edits and sync offset reach SRT/VTT downloads", async ({ page }) => {
  const id = "87654321-1234-4234-9234-123456789ac1";
  const job = {
    jobId: id,
    status: "done",
    progress: 100,
    processingMode: "browser",
    originalFileName: "subtitle-controls.mp4",
    sourceDurationSeconds: 3,
    transcriptionData: { words: [
      { word: "Alpha", start: 0.5, end: 0.9 },
      { word: "Gamma", start: 1.0, end: 1.5 },
    ] },
    captionDraft: null,
    warnings: [],
  };
  const subtitleRequests = [];
  let persistedDraft = null;
  const legacyProxyRequests = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/studysnap/proxy") legacyProxyRequests.push(request.url());
  });
  const subtitleResponse = (payload) => {
    const punctuation = payload.format === "vtt" ? "." : ",";
    const timestamp = (seconds) => {
      const milliseconds = Math.round(seconds * 1000);
      const hours = String(Math.floor(milliseconds / 3600000)).padStart(2, "0");
      const minutes = String(Math.floor((milliseconds % 3600000) / 60000)).padStart(2, "0");
      const secondsPart = String(Math.floor((milliseconds % 60000) / 1000)).padStart(2, "0");
      const millis = String(milliseconds % 1000).padStart(3, "0");
      return `${hours}:${minutes}:${secondsPart}${punctuation}${millis}`;
    };
    const first = payload.words[0];
    const last = payload.words.at(-1);
    const header = payload.format === "vtt" ? "WEBVTT\n\n" : "1\n";
    const body = `${timestamp(Math.max(0, first.start - payload.syncOffset))} --> ${timestamp(Math.max(0.01, last.end - payload.syncOffset))}\n${payload.words.map((word) => word.word).join(" ")}\n`;
    return {
      status: 200,
      contentType: payload.format === "vtt" ? "text/vtt; charset=utf-8" : "application/x-subrip; charset=utf-8",
      body: `${header}${body}`,
    };
  };
  await page.route("**/api/studysnap/dispatch?path=**", async (route) => {
    const request = route.request();
    const target = new URL(request.url()).searchParams.get("path") || "";
    if (target.startsWith(`/jobs/${id}`) && request.method() === "GET") {
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ job }) });
    }
    if (target === `/jobs/${id}/captions` && request.method() === "PUT") {
      persistedDraft = request.postDataJSON();
      job.captionDraft = persistedDraft;
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true }) });
    }
    return route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ error: "Unexpected test request" }) });
  });
  await page.route(`**/api/process/status/${id}*`, (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ job }) }));
  await page.route(`**/api/process/captions/${id}`, async (route) => {
    if (route.request().method() !== "PUT") return route.fulfill({ status: 405 });
    persistedDraft = route.request().postDataJSON();
    job.captionDraft = persistedDraft;
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true }) });
  });
  await page.route("**/api/process/export/capabilities", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ burnedCaptions: false }) }));
  await page.route("**/api/process/export/subtitles", async (route) => {
    if (route.request().method() !== "POST") return route.fulfill({ status: 405 });
    const payload = route.request().postDataJSON();
    subtitleRequests.push(payload);
    return route.fulfill(subtitleResponse(payload));
  });
  await page.goto(`/reels/${id}`, { waitUntil: "domcontentloaded" });
  const alpha = page.getByRole("button", { name: "Alpha", exact: true });
  await expect(alpha).toBeVisible();
  await alpha.dblclick();
  await page.getByLabel("Word").fill("Edited");
  await page.getByRole("button", { name: "Apply word edit" }).click();
  const syncSlider = page.getByRole("slider").nth(2);
  await syncSlider.focus();
  for (let index = 0; index < 25; index += 1) await syncSlider.press("ArrowRight");
  await expect(page.getByText("+0.25s")).toBeVisible();
  await page.getByLabel("Caption hex color").fill("#12AB34");
  await page.getByRole("button", { name: "Save caption edits" }).click();
  await expect(page.getByRole("alert")).toContainText("Caption edits saved");
  expect(persistedDraft?.syncOffset).toBe(0.25);
  expect(persistedDraft?.words[0].word).toBe("Edited");
  expect(persistedDraft?.textColor).toBe("#12AB34");

  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.getByRole("button", { name: "Edited", exact: true })).toBeVisible();
  await expect(page.getByText("+0.25s")).toBeVisible();
  await expect(page.getByLabel("Caption hex color")).toHaveValue("#12AB34");

  for (const format of ["srt", "vtt"]) {
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: `Export .${format.toUpperCase()}` }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe(`${id}.${format}`);
    const outputPath = path.join(os.tmpdir(), `studysnap-${id}.${format}`);
    await download.saveAs(outputPath);
    const contents = await fs.readFile(outputPath, "utf8");
    if (format === "srt") {
      expect(contents).toContain("00:00:00,250 --> 00:00:01,250");
    } else {
      expect(contents).toContain("WEBVTT");
      expect(contents).toContain("00:00:00.250 --> 00:00:01.250");
    }
    expect(contents).toContain("Edited Gamma");
  }
  if (subtitleRequests.length) {
    expect(subtitleRequests.map((request) => request.format)).toEqual(["srt", "vtt"]);
    expect(subtitleRequests.every((request) => request.syncOffset === 0.25)).toBe(true);
  } else {
    expect(subtitleRequests).toEqual([], "Vercel generates subtitle files in the browser without a subtitle request");
  }
  expect(legacyProxyRequests).toEqual([], "current local and Vercel caption routes must not use the legacy Render proxy");
});
