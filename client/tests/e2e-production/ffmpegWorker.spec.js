import { test, expect } from "@playwright/test";
import { Buffer } from "node:buffer";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../");
const fixturePath = path.join(root, "qa-evidence/media/captioned-controlled-e2e.mp4");

test("production build serves bundled FFmpeg worker/core/WASM and completes browser upload", async ({ page }) => {

  const assetResponses = [];
  const requestFailures = [];
  const externalCoreRequests = [];
  page.on("request", (requestEvent) => {
    if (/cdn\.jsdelivr\.net|unpkg\.com/i.test(requestEvent.url())) externalCoreRequests.push(requestEvent.url());
  });
  page.on("response", (response) => {
    if (/\/assets\/(?:worker|ffmpeg-core)-/.test(response.url())) {
      assetResponses.push({ url: response.url(), status: response.status(), contentType: response.headers()["content-type"] || "" });
    }
  });
  page.on("requestfailed", (requestEvent) => requestFailures.push({ url: requestEvent.url(), error: requestEvent.failure()?.errorText }));

  const fixture = await fs.readFile(fixturePath);
  let uploadBody;
  await page.route("**/api/process/browser", async (route) => {
    uploadBody = route.request().postDataBuffer();
    await route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ success: true, jobId: "production-worker-e2e" }) });
  });

  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.getByLabel("Upload video file").setInputFiles({
    name: "controlled-e2e.mp4",
    mimeType: "video/mp4",
    buffer: fixture,
  });
  await page.getByRole("button", { name: /Browser-first study pack/ }).click();
  await expect(page).toHaveURL(/\/status\/production-worker-e2e$/);

  expect(uploadBody).toBeTruthy();
  expect(uploadBody.includes(fixture)).toBe(false);
  expect(uploadBody.includes(Buffer.from("audio.mp3"))).toBe(true);
  expect(assetResponses.some(({ url, status }) => /\/worker-[^/]+\.js/.test(url) && status === 200)).toBe(true);
  expect(assetResponses.some(({ url, status }) => /\/ffmpeg-core-[^/]+\.js/.test(url) && status === 200)).toBe(true);
  expect(assetResponses.some(({ url, status, contentType }) => /\.wasm(?:\?|$)/.test(url) && status === 200 && /application\/wasm/i.test(contentType))).toBe(true);
  expect(assetResponses.every(({ url }) => new URL(url).origin === new URL(page.url()).origin)).toBe(true);
  expect(externalCoreRequests).toEqual([]);
  expect(assetResponses.every(({ contentType }) => /javascript|ecmascript/i.test(contentType) || /application\/wasm/i.test(contentType))).toBe(true);
  const failedNetworkRequests = requestFailures.filter(({ url, error }) => !(url.startsWith("blob:") && error === "net::ERR_ABORTED"));
  expect(failedNetworkRequests).toEqual([]);
  console.info("production-ffmpeg-assets", JSON.stringify(assetResponses.map(({ url, status, contentType }) => ({ path: new URL(url).pathname, status, contentType }))));
});
