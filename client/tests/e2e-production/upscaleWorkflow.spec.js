import { test, expect } from "@playwright/test";
import { Buffer } from "node:buffer";
import { readFile } from "node:fs/promises";

async function createPngFixture(page, width = 960, height = 540) {
  const dataUrl = await page.evaluate(({ width, height }) => {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    const gradient = context.createLinearGradient(0, 0, canvas.width, canvas.height);
    gradient.addColorStop(0, "#134e4a");
    gradient.addColorStop(1, "#a855f7");
    context.fillStyle = gradient;
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = "#ffffff";
    context.font = "48px sans-serif";
    context.fillText("StudySnap", Math.min(70, width / 8), Math.min(120, height / 4));
    return canvas.toDataURL("image/png");
  }, { width, height });
  return Buffer.from(dataUrl.split(",")[1], "base64");
}

test("enhances a real browser fixture locally and downloads the actual PNG", async ({ page }, testInfo) => {
  let enhancementApiRequests = 0;
  page.on("request", (request) => {
    if (request.url().includes("/api/upscale/")) enhancementApiRequests += 1;
  });
  await page.goto("/upscale", { waitUntil: "domcontentloaded" });
  await expect(page.getByText(/not AI super-resolution/)).toBeVisible();

  const input = page.getByLabel("Select image file");
  await input.setInputFiles({ name: "controlled-gradient.png", mimeType: "image/png", buffer: await createPngFixture(page) });
  await page.getByRole("button", { name: "Resize and download PNG" }).click();

  const resultImage = page.getByAltText("Locally resized PNG result");
  await expect(resultImage).toBeVisible();
  const measuredResult = page.getByText(/960 × 540 → 3840 × 2160 px/);
  await expect(measuredResult).toBeVisible();
  console.log(`Controlled PNG Canvas stage: ${await measuredResult.textContent()}`);
  await expect.poll(() => resultImage.evaluate((image) => [image.naturalWidth, image.naturalHeight])).toEqual([3840, 2160]);

  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download PNG" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe("controlled-gradient-resized.png");
  const artifactPath = await download.path();
  const artifact = await readFile(artifactPath);
  expect(artifact.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  expect([artifact.readUInt32BE(16), artifact.readUInt32BE(20)]).toEqual([3840, 2160]);
  await testInfo.attach("actual-browser-generated-png", { path: artifactPath, contentType: "image/png" });
  expect(enhancementApiRequests).toBe(0);
});

test("keeps portrait source aspect ratio inside the vertical 4K bound", async ({ page }) => {
  await page.goto("/upscale", { waitUntil: "domcontentloaded" });
  await page.getByLabel("Select image file").setInputFiles({
    name: "controlled-portrait.png",
    mimeType: "image/png",
    buffer: await createPngFixture(page, 540, 960),
  });
  await page.getByRole("button", { name: "Resize and download PNG" }).click();
  const resultImage = page.getByAltText("Locally resized PNG result");
  await expect(resultImage).toBeVisible();
  const measuredResult = page.getByText(/540 × 960 → 2160 × 3840 px/);
  await expect(measuredResult).toBeVisible();
  await expect.poll(() => resultImage.evaluate((image) => [image.naturalWidth, image.naturalHeight])).toEqual([2160, 3840]);
});

test("rejects unsupported input without leaving it selected", async ({ page }) => {
  await page.goto("/upscale", { waitUntil: "domcontentloaded" });
  const input = page.getByLabel("Select image file");
  await input.setInputFiles({ name: "not-an-image.txt", mimeType: "text/plain", buffer: Buffer.from("not an image") });
  await expect(page.getByRole("alert")).toContainText("Please select a JPG, PNG, or WEBP image.");
  await expect(page.getByRole("button", { name: "Resize and download PNG" })).toHaveCount(0);
});

test("image workspace stays within a narrow mobile viewport", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/upscale", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { name: /4K Image Enhancer/ })).toBeVisible();
  const dimensions = await page.evaluate(() => ({ viewport: document.documentElement.clientWidth, content: document.documentElement.scrollWidth }));
  expect(dimensions.content).toBeLessThanOrEqual(dimensions.viewport);
  await expect(page.getByLabel("Select image file")).toBeAttached();
});
