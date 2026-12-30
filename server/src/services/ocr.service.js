// server/src/services/ocr.service.js
// import Tesseract from "tesseract.js"; // Lazy load
import fs from "fs";
import path from "path";

let workerPromise = null;

async function getWorker() {
  if (!workerPromise) {
    workerPromise = (async () => {
      const { default: Tesseract } = await import("tesseract.js");
      const worker = await Tesseract.createWorker({ logger: () => {} });
      await worker.loadLanguage("eng");
      await worker.initialize("eng");
      return worker;
    })().catch((error) => {
      workerPromise = null;
      throw error;
    });
  }
  return workerPromise;
}

export async function analyzeOCROnImage(imagePath) {
  try {
    // ---- 1) SAFETY CHECK: FILE EXISTS ----
    if (!fs.existsSync(imagePath)) {
      console.warn("⚠ OCR skipped: image not found:", imagePath);
      return { text: "", confidence: 0, wordCount: 0 };
    }

    // ---- 2) SAFETY CHECK: FILE NOT EMPTY ----
    const { size } = fs.statSync(imagePath);
    if (size < 1000) {
      console.warn("⚠ OCR skipped: corrupted/empty frame:", imagePath);
      return { text: "", confidence: 0, wordCount: 0 };
    }

    // ---- 3) ABS PATH (Windows safe) ----
    const absolute = path.resolve(imagePath).replace(/\\/g, "/");

    // Reuse one initialized worker for sequential frames instead of spawning and
    // loading language data once per image.
    const worker = await getWorker();
    const result = await worker.recognize(absolute);

    const text = result.data?.text?.trim() || "";
    const lines = (result.data?.lines || []).filter((line) => String(line.text || "").trim());
    const confidence = lines.length
      ? lines.reduce((total, line) => total + Math.max(0, Math.min(100, Number(line.confidence) || 0)), 0) / lines.length
      : Number(result.data?.confidence) || 0;
    const wordCount = text.match(/[\p{L}\p{N}]+/gu)?.length || 0;
    return { text, confidence, wordCount };

  } catch (err) {
    console.error("❌ OCR error:", err);
    return { text: "", confidence: 0, wordCount: 0 };
  }
}

export async function runOCROnImage(imagePath) {
  return (await analyzeOCROnImage(imagePath)).text;
}

export async function terminateOcrWorker() {
  if (!workerPromise) return;
  const pending = workerPromise;
  workerPromise = null;
  try {
    const worker = await pending;
    await worker.terminate();
  } catch {
    // A failed initialization is already reported by the caller.
  }
}
