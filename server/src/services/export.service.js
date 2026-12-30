import fs from "fs";
import ffmpeg from "fluent-ffmpeg";
import { runFfmpeg } from "../utils/runFfmpeg.js";
import { runSubprocess } from "../utils/runSubprocess.js";
import { trackSubprocess } from "../utils/subprocessLifecycle.js";
import {
  normalizeCaptions,
  chunkWords,
  generateASS,
  generateSRT,
  generateVTT,
} from "../utils/captions.js";

let cachedSubtitlesSupport = null;
let subtitlesCheck = null;

/**
 * Checks whether the installed ffmpeg binary supports the `subtitles` (libass) filter.
 */
export function checkLibassSupport() {
  if (cachedSubtitlesSupport !== null) return Promise.resolve(cachedSubtitlesSupport);
  if (subtitlesCheck) return subtitlesCheck;
  subtitlesCheck = runSubprocess(process.env.FFMPEG_PATH || "ffmpeg", ["-filters"], { timeoutMs: 5000, captureStdout: true })
    .then(({ stdout }) => {
      cachedSubtitlesSupport = /\bsubtitles\b/.test(stdout);
      return cachedSubtitlesSupport;
    }).catch(() => false).finally(() => { subtitlesCheck = null; });
  return subtitlesCheck;
}

export function buildSubtitleFile(words, format = "srt", syncOffset = 0) {
  const cleanWords = normalizeCaptions(words, syncOffset);
  const chunks = chunkWords(cleanWords, 3);
  return format === "vtt" ? generateVTT(chunks) : generateSRT(chunks);
}

export async function getDisplayAspectRatio(videoPath) {
  const { stdout } = await runSubprocess(process.env.FFPROBE_PATH || "ffprobe", [
    "-v", "error", "-select_streams", "v:0", "-show_entries",
    "stream=width,height,sample_aspect_ratio:stream_tags=rotate:stream_side_data=rotation", "-of", "json", videoPath,
  ], { timeoutMs: 15_000, captureStdout: true });
  const stream = JSON.parse(stdout).streams?.[0];
  return displayAspectRatio(stream);
}

export function displayAspectRatio(stream) {
  const width = Number(stream?.width);
  const height = Number(stream?.height);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error("Could not determine video dimensions for caption export");
  }
  const [sarNumerator, sarDenominator] = String(stream.sample_aspect_ratio || "1:1").split(":").map(Number);
  const pixelRatio = sarNumerator > 0 && sarDenominator > 0 ? sarNumerator / sarDenominator : 1;
  const rotation = Number(stream.side_data_list?.find((item) => item.rotation !== undefined)?.rotation ?? stream.tags?.rotate ?? 0);
  const displayRatio = (width * pixelRatio) / height;
  return Math.abs(rotation) % 180 === 90 ? 1 / displayRatio : displayRatio;
}

export async function exportWithCaptions(videoPath, exportData, outputPath, onProgress = () => {}) {
  const hasLibass = await checkLibassSupport();
  if (!hasLibass) {
    const err = new Error(
      "This system's FFmpeg build does not include libass (`subtitles` filter) for burning in captions. " +
        "Install FFmpeg with libass support, or download the synced .SRT / .VTT subtitle file instead."
    );
    err.status = 501;
    throw err;
  }

  const { words, style, fontSize, yPos, textColor, syncOffset = 0 } = exportData;
  const cleanWords = normalizeCaptions(words, syncOffset);
  if (cleanWords.length === 0) {
    const err = new Error("No valid caption words provided for export");
    err.status = 400;
    throw err;
  }

  const chunks = chunkWords(cleanWords, 3);
  const assPath = outputPath.replace(/\.mp4$/i, ".ass");
  const aspectRatio = await getDisplayAspectRatio(videoPath);
  fs.writeFileSync(assPath, generateASS(chunks, style, fontSize, yPos, textColor, aspectRatio), "utf8");

  const escaped = assPath.replace(/\\/g, "/").replace(/:/g, "\\:").replace(/'/g, "\\'");

  const untrack = trackSubprocess(() => {});
  try {
    await runFfmpeg(ffmpeg(videoPath)
      .outputOptions([
        `-vf subtitles='${escaped}'`,
        "-c:a copy",
        "-c:v libx264",
        "-preset medium",
        "-crf 20",
        "-movflags +faststart",
        "-pix_fmt yuv420p",
      ])
      .output(outputPath)
      .on("progress", (p) => {
        if (p.percent) onProgress(Math.min(100, Math.round(p.percent)));
      }));
    return outputPath;
  } catch (error) {
    await fs.promises.unlink(outputPath).catch(() => {});
    throw error;
  } finally {
    await fs.promises.unlink(assPath).catch(() => {});
    untrack();
  }
}
