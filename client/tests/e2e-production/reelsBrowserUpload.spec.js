import { test, expect } from "@playwright/test";
import { Buffer } from "node:buffer";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../");
const fixturePath = path.join(root, "qa-evidence/media/captioned-controlled-e2e.mp4");
const dispatchMatcher = /\/api\/studysnap\/dispatch(?:\?|$)/;


test("Vercel Reels upload keeps source local and posts only bounded compressed audio", async ({ page }) => {
  const fixture = await fs.readFile(fixturePath);
  // Add a valid ISO-BMFF `free` box to the playable fixture so this test covers
  // a 19.92 MiB source without checking any private media into the repository.
  const largeSource = Buffer.alloc(Math.round(19.92 * 1024 * 1024));
  fixture.copy(largeSource);
  const paddingLength = largeSource.length - fixture.length;
  largeSource.writeUInt32BE(paddingLength, fixture.length);
  largeSource.write("free", fixture.length + 4, "ascii");
  const jobId = "623e4567-e89b-12d3-a456-426614174000";
  const requests = [];
  await page.route(dispatchMatcher, async (route) => {
    const target = new URL(route.request().url()).searchParams.get("path") || "";
    const body = route.request().postDataBuffer() || Buffer.alloc(0);
    requests.push({ method: route.request().method(), target, body, contentType: route.request().headers()["content-type"] });
    if (target === "/jobs") {
      const payload = JSON.parse(route.request().postData() || "{}");
      expect(payload.inputFrameCount).toBe(0);
      expect(payload.clientMetrics?.frameBytes).toBe(0);
      await route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ success: true, jobId }) });
      return;
    }
    if (target === `/jobs/${jobId}/transcription/0`) {
      expect(body.byteLength).toBeGreaterThan(0);
      expect(body.byteLength).toBeLessThan(3_750_000);
      expect(body.includes(largeSource)).toBe(false);
      expect(route.request().headers()["content-type"]).toBe("audio/mpeg");
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, chunkIndex: 0, words: 3 }) });
      return;
    }
    if (target === `/jobs/${jobId}/complete`) {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, jobId, status: "partial" }) });
      return;
    }
    if (target === `/jobs/${jobId}?summary=true` || target === `/jobs/${jobId}`) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ job: {
          jobId,
          type: "file",
          processingMode: "browser",
          status: "partial",
          sourceDurationSeconds: 4,
          transcript: "Hello from StudySnap",
          transcriptionData: { words: [
            { word: "Hello", start: 0.2, end: 0.6 },
            { word: "from", start: 0.65, end: 0.9 },
            { word: "StudySnap", start: 1, end: 1.6 },
          ] },
          captionDraft: null,
        } }),
      });
      return;
    }
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({}) });
  });

  await page.goto("/reels-creator", { waitUntil: "domcontentloaded" });
  await page.getByLabel("Upload video file").setInputFiles({ name: "controlled-19.92mb.mp4", mimeType: "video/mp4", buffer: largeSource });
  await page.getByRole("button", { name: "Open in Reels Studio" }).click();
  await expect(page).toHaveURL(new RegExp(`/reels/${jobId}$`));
  await expect(page.getByText("Hello", { exact: true })).toBeVisible();

  const create = requests.find(({ target }) => target === "/jobs");
  const audio = requests.find(({ target }) => target === `/jobs/${jobId}/transcription/0`);
  expect(create).toBeTruthy();
  expect(audio).toBeTruthy();
  expect(requests.some(({ target }) => target === `/jobs/${jobId}/frames`)).toBe(false);
  expect(requests.every(({ body }) => !body.includes(largeSource))).toBe(true);
});

test("Vercel Reels YouTube input explains that authentic captions require local source audio", async ({ page }) => {
  await page.goto("/reels-creator", { waitUntil: "domcontentloaded" });
  await page.getByLabel("YouTube video URL").fill("https://www.youtube.com/watch?v=eRsGyueVLvQ");
  await page.getByRole("button", { name: "Open in Reels Studio" }).click();
  await expect(page.getByRole("alert")).toContainText("upload an authorized local video file");
  await expect(page).toHaveURL(/\/reels-creator$/);
});
