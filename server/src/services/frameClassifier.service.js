import fs from "fs";
import path from "path";
import { removeExactFrameDuplicates, sortBySourceOrder } from "../utils/frameFiles.js";
import sharp from "sharp";
import { analyzeOCROnImage, runOCROnImage, terminateOcrWorker } from "./ocr.service.js";
import { averageHashHex, hammingDistanceHex } from "../utils/imageHash.js";
import { isDuplicateSlide, tokenizeSlideText } from "../utils/slideSimilarity.js";
import { getEnv } from "../config/env.js";

let clipModel = null;
let clipModelPromise = null;
async function loadClip() {
  if (clipModel) return clipModel;
  if (!clipModelPromise) {
    clipModelPromise = (async () => {
      console.log("Loading CLIP zero-shot model (Xenova)...");
      const { pipeline } = await import("@huggingface/transformers");
      clipModel = await pipeline("zero-shot-image-classification", "Xenova/clip-vit-base-patch32", { dtype: "q8" });
      console.log("CLIP zero-shot model ready");
      return clipModel;
    })().catch((error) => {
      clipModelPromise = null;
      throw error;
    });
  }
  await clipModelPromise;
  return clipModel;
}

const POSITIVE_LABELS = [
  "presentation slide",
  "powerpoint slide",
  "digital text document",
  "screen capture",
  "diagram and text",
  "whiteboard with writing",
  "handwritten lecture notes",
  "paper with handwriting",
  "text on paper",
];

const NEGATIVE_LABELS = [
  "person speaking",
  "human face",
  "blurry image",
  "motion blur",
  "transition effect",
  "out of focus",
  "audience",
  "wall",
  "natural scenery",
  "hand blocking text",
  "hand covering text",
  "arm obscuring view",
  "close up of hand",
  "person blocking screen",
  "person standing in front of whiteboard",
  "person obscuring presentation",
  "body blocking text",
  "teacher blocking board",
];

// Gemini occasionally mistakes interview lower-thirds for study slides. OCR is
// used as a bounded quality gate for only the strongest candidates: real slides
// commonly have readable text, while video overlays tend to have a few noisy,
// low-confidence words. Diagram-only frames remain eligible.
export function rejectLowConfidenceTextFrame({ confidence = 0, wordCount = 0 } = {}) {
  return wordCount >= 5 && confidence < 58;
}

export async function classifyFrame(imagePath) {
  try {
    const meta = await sharp(imagePath).metadata();
    if (!meta.width || !meta.height || meta.width < 50 || meta.height < 50) {
      return { keep: false, score: 0, reason: "too_small" };
    }

    const clip = await loadClip();
    const { RawImage } = await import("@huggingface/transformers");
    const image = await RawImage.read(imagePath);
    const results = await clip(image, [...POSITIVE_LABELS, ...NEGATIVE_LABELS]);

    const best = results.sort((a, b) => b.score - a.score)[0];
    const isPositive = POSITIVE_LABELS.includes(best.label);
    const clipScore = best.score || 0;

    if (!isPositive && clipScore > 0.3) {
      return { keep: false, score: 0, reason: "clip_reject", label: best.label };
    }

    let ocrText = "";
    try {
      ocrText = await runOCROnImage(imagePath);
    } catch (e) {
      console.warn("OCR failed:", e.message);
    }

    const textLen = (ocrText || "").replace(/\s+/g, " ").trim().length;
    let finalScore = isPositive ? clipScore : 0.1;

    if (textLen > 30) finalScore += 0.15;
    if (textLen > 50) finalScore += 0.2;
    if (textLen > 150) finalScore += 0.3;
    if (!isPositive) finalScore -= 0.1;

    if (finalScore >= 0.28) {
      return { keep: true, score: finalScore, reason: "composite", label: best.label, textLen, textTokens: tokenizeSlideText(ocrText) };
    }

    return { keep: false, score: finalScore, reason: "low_score" };
  } catch (err) {
    console.error("Classify error:", err.message || err);
    return { keep: false, score: 0, reason: "error" };
  }
}

async function mapLimit(items, limit, fn) {
  const results = [];
  const executing = [];
  for (const [index, item] of items.entries()) {
    const p = Promise.resolve().then(() => fn(item, index));
    results.push(p);
    const e = p.then(() => executing.splice(executing.indexOf(e), 1));
    executing.push(e);
    if (executing.length >= limit) {
      await Promise.race(executing);
    }
  }
  return Promise.all(results);
}

export async function classifyFrames(framesDirOrList, options = {}, onProgress = () => {}) {
  const dedupeDistance = options.dedupeDistance ?? 5;
  const maxKeep = options.maxKeep ?? 30;

  const files = Array.isArray(framesDirOrList)
    ? framesDirOrList
    : fs
        .readdirSync(framesDirOrList)
        .filter((f) => /\.(jpg|jpeg|png)$/i.test(f))
        .sort()
        .map((f) => path.join(framesDirOrList, f));

  // CLIP and OCR are memory-intensive; process frames one at a time on local Macs.
  const uniqueFiles = await removeExactFrameDuplicates(files);
  let peakRssBytes = process.memoryUsage().rss;
  const classificationStartedAt = performance.now();
  let candidateInfo;
  const provider = options.provider || getEnv().slideClassifierProvider;
  if (provider === "gemini") {
    const { classifyFrameBatches } = await import("./geminiSlideClassifier.service.js");
    const result = await classifyFrameBatches(uniqueFiles, { onProgress });
    candidateInfo = uniqueFiles.map((file, sourceOrder) => ({ path: file, sourceOrder, ...result.results[sourceOrder] }));
    // Bound extra OCR work to the top 12 positive frames and keep it sequential
    // so the native Tesseract worker cannot spike process-tree memory.
    const verifyCandidates = candidateInfo.filter((candidate) => candidate.keep)
      .sort((a, b) => b.score - a.score).slice(0, 12);
    try {
      for (const candidate of verifyCandidates) {
        const ocr = await analyzeOCROnImage(candidate.path);
        candidate.textTokens = tokenizeSlideText(ocr.text);
        candidate.ocrConfidence = ocr.confidence;
        candidate.ocrWordCount = ocr.wordCount;
        if (rejectLowConfidenceTextFrame(ocr)) {
          candidate.keep = false;
          candidate.reason = "low_confidence_overlay_text";
        }
      }
    } finally {
      await terminateOcrWorker();
    }
    console.info("Slide classifier completed", JSON.stringify(result.stats));
  } else if (provider === "clip") {
    try {
      candidateInfo = await mapLimit(uniqueFiles, 1, async (file, sourceOrder) => ({
        path: file,
        sourceOrder,
        ...(await classifyFrame(file)),
        peakRssBytes: (peakRssBytes = Math.max(peakRssBytes, process.memoryUsage().rss)),
      }));
    } finally {
      await terminateOcrWorker();
    }
  } else {
    throw new Error(`Unsupported slide classifier provider: ${provider}`);
  }

  if (candidateInfo.length && candidateInfo.every((candidate) => candidate.reason === "error")) {
    throw new Error("Slide classification failed for all frames");
  }

  let keeps = candidateInfo.filter((c) => c.keep);
  if (keeps.length === 0) {
    throw new Error("No reliable slide frames were identified");
  }
  if (keeps.length > maxKeep) {
    keeps = [...keeps].sort((a, b) => b.score - a.score).slice(0, maxKeep);
  }
  keeps = sortBySourceOrder(keeps);

  const final = [];
  const retained = [];

  for (const item of keeps) {
    if (!fs.existsSync(item.path)) continue;
    const hex = await averageHashHex(item.path, sharp);
    const isDup = retained.some((existing) => isDuplicateSlide({
      hashDistance: hammingDistanceHex(hex, existing.hash),
      textTokens: item.textTokens,
    }, existing, dedupeDistance));
    if (!isDup) {
      retained.push({ hash: hex, textTokens: item.textTokens || [] });
      final.push(item.path);
    }
    if (final.length >= maxKeep) break;
  }

  return {
    frames: final,
    stats: {
      inputFrames: files.length,
      uniqueFrames: uniqueFiles.length,
      classifiedFrames: candidateInfo.length,
      classificationMs: Math.round(performance.now() - classificationStartedAt),
      sampledPeakRssMB: Math.round(peakRssBytes / 1024 / 1024),
    },
  };
}
