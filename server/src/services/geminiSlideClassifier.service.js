import sharp from "sharp";
import { GoogleGenAI } from "@google/genai";
import { getEnv } from "../config/env.js";

function parseClassification(text, batchLength) {
  let parsed;
  try {
    parsed = JSON.parse(String(text || "").replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim());
  } catch {
    throw new Error("Gemini Vision returned invalid slide-classification JSON");
  }
  if (!Array.isArray(parsed?.frames)) throw new Error("Gemini Vision omitted its slide-classification array");

  const result = Array.from({ length: batchLength }, () => ({ keep: false, score: 0, reason: "unclassified" }));
  for (const row of parsed.frames) {
    if (!Number.isInteger(row?.index) || row.index < 0 || row.index >= batchLength ||
        typeof row.isSlide !== "boolean" || !Number.isFinite(row.confidence)) continue;
    const score = Math.max(0, Math.min(1, row.confidence));
    result[row.index] = {
      keep: row.isSlide && score >= 0.65,
      score,
      reason: row.isSlide && score >= 0.65 ? "gemini_slide" : "gemini_reject",
    };
  }
  return result;
}

export async function classifyFrameBatches(files, {
  client,
  model = getEnv().geminiSlideModel,
  batchSize = getEnv().geminiSlideBatchSize,
  timeoutMs = getEnv().geminiSlideTimeoutMs,
  onProgress = () => {},
} = {}) {
  const { geminiApiKey } = getEnv();
  if (!client && !geminiApiKey) throw new Error("Gemini Vision is not configured");
  const ai = client || new GoogleGenAI({ apiKey: geminiApiKey });
  const results = [];
  const startedAt = performance.now();

  for (let start = 0; start < files.length; start += batchSize) {
    const batch = files.slice(start, start + batchSize);
    const images = await Promise.all(batch.map(async (file) => ({
      inlineData: {
        mimeType: "image/jpeg",
        data: (await sharp(file).resize({ width: 512, height: 512, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 65 }).toBuffer()).toString("base64"),
      },
    })));
    const prompt = `Classify each attached lecture video frame as a genuine presentation slide, whiteboard, document page, or diagram intended for study. Reject talking-head/interview footage, scenery, transitions, speaker lower-thirds, and ordinary subtitles even when they contain text. For each image, return its zero-based index within this batch, isSlide boolean, and confidence number from 0 to 1. Return exactly JSON: {"frames":[{"index":0,"isSlide":false,"confidence":0.0}]}. Include one result for every image in order.`;
    const response = await ai.models.generateContent({
      model,
      contents: [{ role: "user", parts: [{ text: prompt }, ...images] }],
      config: {
        responseMimeType: "application/json",
        temperature: 0,
        abortSignal: AbortSignal.timeout(timeoutMs),
      },
    });
    results.push(...parseClassification(response.text, batch.length));
    onProgress({ completedBatches: Math.ceil((start + batch.length) / batchSize), totalBatches: Math.ceil(files.length / batchSize) });
  }

  return {
    results,
    stats: {
      provider: "gemini",
      model,
      batches: Math.ceil(files.length / batchSize),
      inputFrames: files.length,
      classificationMs: Math.round(performance.now() - startedAt),
      sampledPeakRssMB: Math.round(process.memoryUsage().rss / 1024 / 1024),
    },
  };
}
