import fs from "fs";
import path from "path";
import ffmpeg from "fluent-ffmpeg";
import Groq from "groq-sdk";
import { getEnv } from "../config/env.js";
import { runFfmpeg } from "../utils/runFfmpeg.js";
import { trackSubprocess } from "../utils/subprocessLifecycle.js";

const DIRECT_GROQ_TYPES = new Set([".flac", ".mp3", ".mp4", ".mpeg", ".mpga", ".m4a", ".ogg", ".wav", ".webm"]);

export function canSendDirectlyToGroq(filePath, sizeBytes, maxBytes = 24 * 1024 * 1024) {
  return sizeBytes > 0 && sizeBytes <= maxBytes && DIRECT_GROQ_TYPES.has(path.extname(filePath).toLowerCase());
}

async function transcribeFile(filePath, signal, groqApiKey) {
  const groq = new Groq({ apiKey: groqApiKey, timeout: 120_000, maxRetries: 1 });
  const stream = fs.createReadStream(filePath);
  try {
    const result = await groq.audio.transcriptions.create({
      file: stream,
      model: "whisper-large-v3",
      response_format: "verbose_json",
      timestamp_granularities: ["word"],
      temperature: 0,
    }, { signal });
    return {
      text: result.text || "",
      words: Array.isArray(result.words) ? result.words : [],
      segments: Array.isArray(result.segments) ? result.segments : [],
    };
  } finally {
    stream.destroy();
  }
}

export async function runWhisper(videoPath) {
  const { groqApiKey, groqDirectMediaMaxBytes } = getEnv();
  if (!groqApiKey) {
    console.warn("Skipping Whisper: GROQ_API_KEY is not configured");
    return null;
  }

  const abs = path.resolve(videoPath);
  if (!fs.existsSync(abs)) {
    throw new Error(`Video file does not exist: ${abs}`);
  }

  const videoDir = path.dirname(abs);
  const videoName = path.basename(abs, path.extname(abs));
  const audioPath = path.join(videoDir, `${videoName}_audio.mp3`);
  const fileSize = fs.statSync(abs).size;
  const useDirectMedia = canSendDirectlyToGroq(abs, fileSize, groqDirectMediaMaxBytes);

  const controller = new AbortController();
  const untrack = trackSubprocess(() => controller.abort());
  try {
    if (useDirectMedia) {
      console.info("Whisper input mode: direct media upload", JSON.stringify({ sizeBytes: fileSize, extension: path.extname(abs).toLowerCase() }));
      return await transcribeFile(abs, controller.signal, groqApiKey);
    }

    await runFfmpeg(ffmpeg(abs)
      .noVideo()
      .audioCodec("libmp3lame")
      .audioBitrate("64k")
      .audioFrequency(16000)
      .audioChannels(1)
      .format("mp3")
      .output(audioPath));

    return await transcribeFile(audioPath, controller.signal, groqApiKey);
  } finally {
    await fs.promises.unlink(audioPath).catch(() => {});
    untrack();
  }
}
