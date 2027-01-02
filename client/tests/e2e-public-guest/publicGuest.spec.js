import { test, expect } from "@playwright/test";
import { Buffer } from "node:buffer";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const fixturePath = path.join(root, "qa-evidence/media/captioned-controlled-e2e.mp4");
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => sessionStorage.setItem("studysnap-welcomed", "1"));
  await page.route("https://studysnap-public-guest-api.onrender.com/health", route => route.abort());
});

const jobId = "623e4567-e89b-12d3-a456-426614174000";

function watchRequests(page) {
  const requests = [];
  page.on("request", (request) => requests.push({ url: request.url(), method: request.method(), body: request.postDataBuffer() }));
  return requests;
}

function expectPublicBoundary(requests) {
  expect(requests.some(({ url }) => /\/api\/studysnap\/(?:dispatch|proxy)/i.test(url))).toBe(false);
  expect(requests.some(({ url }) => /api\.groq\.com|generativelanguage\.googleapis\.com/i.test(url))).toBe(false);
}

async function mockSession(page) {
  await page.route("**/api/public/guest/ready", (route) => route.fulfill({ json: { ok: true } }));
  await page.route("**/api/public/guest/session", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    headers: { "set-cookie": "studysnap_guest=test-session; Path=/; HttpOnly; SameSite=Lax" },
    body: JSON.stringify({ success: true, limits: { maxVideoBytes: 80 * 1024 * 1024, maxDurationSeconds: 600, dailyJobsPerGuest: 3, dailyAiRequestsGlobal: 100 } }),
  }));
}

test("guest homepage exposes real upload mode while bundled sample stays offline and interactive", async ({ page }) => {
  const requests = watchRequests(page);
  await mockSession(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.getByText(/Public guest workspace/)).toBeVisible();
  await expect(page.getByText(/Illustrative workflow animation/)).toBeVisible();
  await expect(page.getByLabel("Upload video file")).toHaveCount(1);
  await expect(page.getByText(/80 MB per source, 600 seconds per video, 3 jobs per day/)).toBeVisible();
  await expect(page.getByRole("link", { name: /Open the bundled sample lecture/ })).toBeVisible();
  await page.goto("/flashcards/demo-lecture");
  const card = page.locator(".flashcard-container-pro").first();
  await card.click();
  await expect(card).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText(/Overlapping chunks preserve semantic context/)).toBeVisible();
  await expect(card.getByText("Hints", { exact: true })).toBeVisible();
  expect(requests.filter(({ url }) => url.includes("/api/public/guest/")).map(({ url }) => new URL(url).pathname)).toEqual([
    "/api/public/guest/ready",
    "/api/public/guest/session",
  ]);
  expectPublicBoundary(requests);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("browser-first guest upload sends derived frames and compressed audio only", async ({ page }) => {
  const source = await fs.readFile(fixturePath);
  const requests = watchRequests(page);
  const idempotencyKeys = [];
  let createAttempts = 0;
  await page.addInitScript(() => {
    const nativeFetch = window.fetch.bind(window);
    window.__guestPreparedBodies = [];
    window.fetch = (input, init = {}) => {
      const url = typeof input === "string" ? input : input?.url || "";
      const body = init.body;
      if (url.includes("/api/public/guest/jobs/") && body instanceof Blob) {
        window.__guestPreparedBodies.push({ url, type: body.type, size: body.size });
      } else if (url.includes("/api/public/guest/jobs/") && body instanceof FormData) {
        window.__guestPreparedBodies.push({
          url,
          entries: [...body.entries()].map(([name, value]) => ({ name, size: value instanceof Blob ? value.size : String(value).length })),
        });
      }
      return nativeFetch(input, init);
    };
  });
  await mockSession(page);
  await page.route("**/api/public/guest/jobs**", async (route) => {
    const url = new URL(route.request().url());
    const pathname = url.pathname;
    const body = route.request().postDataBuffer() || Buffer.alloc(0);
    requests.push({ url: route.request().url(), method: route.request().method(), body });

    if (pathname === "/api/public/guest/jobs" && route.request().method() === "POST") {
      const payload = route.request().postDataJSON();
      expect(payload.sourceBytes).toBe(source.byteLength);
      expect(payload.sourceDurationSeconds).toBeGreaterThan(0);
      idempotencyKeys.push(route.request().headers()["idempotency-key"]);
      createAttempts += 1;
      if (createAttempts === 1) {
        await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "The create request may have been accepted. Retry safely." }) });
        return;
      }
      await route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ success: true, jobId }) });
      return;
    }
    if (pathname === `/api/public/guest/jobs/${jobId}/frames`) {
      expect(body.includes(source)).toBe(false);
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, inputFrames: 1, slideFrames: 0 }) });
      return;
    }
    if (pathname === `/api/public/guest/jobs/${jobId}/transcription/0`) {
      expect(route.request().headers()["content-type"]).toMatch(/audio\/mpeg/i);
      // Playwright's WebKit transport does not expose binary request bytes
      // through postDataBuffer(), so inspect the Blob at the fetch boundary too.
      if (body.byteLength) {
        expect(body.byteLength).toBeLessThan(3_750_000);
        expect(body.includes(source)).toBe(false);
      }
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, chunkIndex: 0, words: 3 }) });
      return;
    }
    if (pathname === `/api/public/guest/jobs/${jobId}/complete`) {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, jobId, status: "partial" }) });
      return;
    }
    if (pathname === `/api/public/guest/jobs/${jobId}` && route.request().method() === "GET") {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ job: {
        jobId,
        type: "file",
        processingMode: "browser",
        status: "partial",
        sourceDurationSeconds: 7.7,
        transcript: "Hello from StudySnap",
        finalNotes: "## Notes\n\n- A real server response supplied this test text.",
        transcriptionData: { words: [
          { word: "Hello", start: 0.2, end: 0.6 },
          { word: "from", start: 0.65, end: 0.9 },
          { word: "StudySnap", start: 1, end: 1.6 },
        ] },
      } }) });
      return;
    }
    if (pathname === `/api/public/guest/jobs/${jobId}/flashcards`) {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({
        provider: "groq",
        cards: [{ front: "What is StudySnap?", back: "A lecture study-material application.", evidence: "StudySnap creates study material from lectures." }],
      }) });
      return;
    }
    await route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ error: "Unexpected guest request in test." }) });
  });

  await page.goto("/");
  await page.getByLabel("Upload video file").setInputFiles({ name: "controlled-e2e.mp4", mimeType: "video/mp4", buffer: source });
  await page.getByRole("button", { name: /Browser-first study pack/ }).click();
  await expect(page.getByRole("alert")).toContainText(/create request may have been accepted/);
  await page.getByRole("button", { name: /Browser-first study pack/ }).click();
  await expect(page).toHaveURL(new RegExp(`/status/${jobId}$`), { timeout: 45_000 });
  await expect(page.getByRole("heading", { name: "Processing Status" })).toBeVisible();
  await expect(page.getByText("Hello from StudySnap")).toBeVisible();
  await expect(page.getByRole("link", { name: /Study Full Deck/ })).toBeVisible();

  const bodyRequests = requests.filter(({ url }) => url.includes("/api/public/guest/jobs/") && !url.endsWith("/complete") && !url.endsWith("/flashcards"));
  expect(bodyRequests.every(({ body }) => !body?.includes(source))).toBe(true);
  expect(idempotencyKeys).toHaveLength(2);
  expect(idempotencyKeys[0]).toMatch(/^[0-9a-f-]{36}$/i);
  expect(idempotencyKeys[1]).toBe(idempotencyKeys[0]);
  const preparedBodies = await page.evaluate(() => window.__guestPreparedBodies);
  const audioRequest = preparedBodies.find(({ url, type }) => url.endsWith("/transcription/0") && type === "audio/mpeg");
  expect(audioRequest?.size).toBeGreaterThan(0);
  expect(audioRequest?.size).toBeLessThan(3_750_000);
  expect(preparedBodies.some(({ url, entries }) => url.endsWith("/frames") && entries?.some(({ name, size }) => name === "frames" && size > 0))).toBe(true);
  expectPublicBoundary(requests);
});

test("guest limits show a handled error and the sample remains available after quota rejection", async ({ page }) => {
  const requests = watchRequests(page);
  const source = await fs.readFile(fixturePath);
  await mockSession(page);
  await page.route("**/api/public/guest/jobs", async (route) => {
    requests.push({ url: route.request().url(), method: route.request().method(), body: route.request().postDataBuffer() });
    await route.fulfill({
      status: 429,
      contentType: "application/json",
      headers: { "Retry-After": "86400" },
      body: JSON.stringify({ error: "Daily guest processing limit reached. Try again tomorrow or explore the sample lecture." }),
    });
  });
  await page.goto("/");
  await page.getByLabel("Upload video file").setInputFiles({ name: "limited.mp4", mimeType: "video/mp4", buffer: source });
  await page.getByRole("button", { name: /Browser-first study pack/ }).click();
  await expect(page.getByRole("alert")).toContainText(/Daily guest processing limit reached/);
  await page.goto("/status/demo-lecture");
  await expect(page.getByRole("heading", { name: "Structured Notes" })).toBeVisible();
  expectPublicBoundary(requests);
});

test("unowned job requests fail without falling through to private routes", async ({ page }) => {
  const requests = watchRequests(page);
  await mockSession(page);
  await page.route("**/api/public/guest/jobs/00000000-0000-4000-8000-000000000000**", (route) => route.fulfill({
    status: 404,
    contentType: "application/json",
    body: JSON.stringify({ error: "Guest job was not found in this session." }),
  }));
  await page.goto("/status/00000000-0000-4000-8000-000000000000");
  await expect(page.getByRole("heading", { name: "Could not load job" })).toBeVisible();
  await expect(page.getByText(/Guest job was not found/)).toBeVisible();
  expectPublicBoundary(requests);
});

test("browser-local sample captions and card mastery expire after one day", async ({ page }) => {
  const requests = watchRequests(page);
  await page.goto("/flashcards/demo-lecture");
  await page.getByRole("button", { name: "Got It" }).click();
  const mastery = await page.evaluate(() => JSON.parse(localStorage.getItem("studysnap:mastered:demo-lecture")));
  expect(mastery.value).toEqual([0]);
  expect(mastery.savedAt).toBeGreaterThan(0);

  await page.goto("/reels/demo-lecture");
  await page.getByText("Welcome", { exact: true }).first().click();
  await page.getByRole("button", { name: "Edit selected word" }).click();
  await page.getByLabel("Word", { exact: true }).fill("Hello");
  await page.getByRole("button", { name: "Apply word edit" }).click();
  await page.getByRole("button", { name: "Save sample edits in this browser" }).click();
  const caption = await page.evaluate(() => JSON.parse(localStorage.getItem("studysnap.sample-caption-draft.v1")));
  expect(caption.draft.words[0].word).toBe("Hello");
  expect(caption.savedAt).toBeGreaterThan(0);

  await page.evaluate(() => {
    const expiredAt = Date.now() - 24 * 60 * 60 * 1000 - 1;
    const masteryKey = "studysnap:mastered:demo-lecture";
    const captionKey = "studysnap.sample-caption-draft.v1";
    const masteryRecord = JSON.parse(localStorage.getItem(masteryKey));
    const captionRecord = JSON.parse(localStorage.getItem(captionKey));
    localStorage.setItem(masteryKey, JSON.stringify({ ...masteryRecord, savedAt: expiredAt }));
    localStorage.setItem(captionKey, JSON.stringify({ ...captionRecord, savedAt: expiredAt }));
  });

  await page.goto("/flashcards/demo-lecture");
  await expect(page.getByText(/0 \/ 5 \(0%\)/)).toBeVisible();
  await page.goto("/reels/demo-lecture");
  await expect(page.getByText("Welcome", { exact: true }).first()).toBeVisible();
  expectPublicBoundary(requests);
});
