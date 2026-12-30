import { test, expect } from "@playwright/test";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

function watchForPrivateRequests(page) {
  const requests = [];
  page.on("request", (request) => requests.push(request.url()));
  return requests;
}

function expectNoPrivateRequests(requests) {
  const blocked = requests.filter((url) => /\/api(?:\/|\?)|onrender\.com|generativelanguage\.googleapis\.com|api\.groq\.com/i.test(url));
  expect(blocked).toEqual([]);
}

test("desktop sample notes and library use bundled content without private API requests", async ({ page }) => {
  const requests = watchForPrivateRequests(page);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  await expect(page.getByText(/Public interactive sample/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Open Sample Lecture" })).toBeVisible();
  await expect(page.getByLabel("Upload video file")).toHaveCount(0);
  await page.getByRole("link", { name: "Open Sample Lecture" }).click();
  await expect(page.getByText("Interactive Sample Mode — No API keys required")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Structured Notes" })).toBeVisible();
  await expect(page.getByText(/Retrieval-Augmented Generation \(RAG\)/)).toBeVisible();
  await page.screenshot({ path: path.join(root, "qa-evidence/browser/public-demo-desktop.png"), fullPage: true });
  await page.getByRole("link", { name: "Library", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Job Library" })).toBeVisible();
  await expect(page.getByText(/only the bundled sample lecture/i)).toBeVisible();
  await expect(page.getByText("Sample Lecture: Introduction to Retrieval-Augmented Generation")).toBeVisible();
  await expectNoPrivateRequests(requests);
});

test("mobile flashcards and caption edits remain browser-local across refresh", async ({ page }) => {
  const requests = watchForPrivateRequests(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/flashcards/demo-lecture");
  await expect(page.getByText("Sample Study Mode")).toBeVisible();
  const flashcard = page.locator(".flashcard-container-pro").first();
  await expect(flashcard).toBeVisible();
  await flashcard.click();
  await expect(flashcard).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText(/Overlapping chunks preserve semantic context/)).toBeVisible();
  await expect(flashcard.getByText("Hints", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Got It" })).toBeVisible();
  await page.screenshot({ path: path.join(root, "qa-evidence/browser/public-demo-mobile.png"), fullPage: true });

  await page.goto("/reels/demo-lecture");
  await expect(page.getByText("SAMPLE TIMELINE")).toBeVisible();
  await expect(page.getByLabel("Local source for MP4 export")).toBeVisible();
  await expect(page.getByText("Save sample edits in this browser")).toBeVisible();
  await page.getByText("Welcome", { exact: true }).first().click();
  await page.getByRole("button", { name: "Edit selected word" }).click();
  const wordInput = page.getByLabel("Word", { exact: true });
  await expect(wordInput).toBeVisible();
  await wordInput.fill("Hello");
  await page.getByRole("button", { name: "Apply word edit" }).click();
  await page.getByRole("button", { name: "Save sample edits in this browser" }).click();
  await expect(page.getByRole("alert")).toContainText("saved in this browser");
  await page.reload();
  await expect(page.getByText("Hello", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await expectNoPrivateRequests(requests);
});

test("unknown sample IDs fail locally and no AI or production API request is made", async ({ page }) => {
  const requests = watchForPrivateRequests(page);
  await page.goto("/status/00000000-0000-4000-8000-000000000000");
  await expect(page.getByRole("heading", { name: "Could not load job" })).toBeVisible();
  await expect(page.getByText(/Only the bundled sample lecture/)).toBeVisible();
  expectNoPrivateRequests(requests);
});
