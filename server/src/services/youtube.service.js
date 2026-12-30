import fs from "fs";
import path from "path";
import { SERVER_ROOT, getEnv } from "../config/env.js";
import { UPLOAD_DIR, ensureStorageDirs } from "../utils/storage.js";
import { validateYouTubeUrl } from "../utils/urlValidator.js";
import { runSubprocess } from "../utils/runSubprocess.js";
import { trackSubprocess } from "../utils/subprocessLifecycle.js";

/**
 * Resolves a cross-platform yt-dlp executable without relying on Windows-only paths.
 */
export function resolveYtDlpBinary() {
  const localBinary = path.join(SERVER_ROOT, "bin", process.platform === "win32" ? "yt-dlp.exe" : "yt-dlp");
  const candidates = [process.env.YTDLP_PATH, localBinary,
    ...(process.platform === "win32" ? ["yt-dlp.exe", "yt-dlp"] : ["yt-dlp"])].filter(Boolean);

  for (const candidate of candidates) {
    if (path.isAbsolute(candidate)) {
      if (fs.existsSync(candidate)) return candidate;
    } else {
      return candidate; // Let execFile resolve from PATH
    }
  }
  return "yt-dlp";
}

export function buildYtDlpArgs(url, outputFile, ffmpegPath, maxFileSizeBytes) {
  const args = ["--ignore-config", "--js-runtimes", "node", "-f", "bestvideo[ext=mp4]+bestaudio[ext=m4a]/best", "--merge-output-format", "mp4", "--no-playlist", "-o", outputFile];
  if (ffmpegPath) args.push("--ffmpeg-location", ffmpegPath);
  if (maxFileSizeBytes) args.push("--max-filesize", String(maxFileSizeBytes));
  args.push(url);
  return args;
}

export async function downloadYouTubeVideo(rawUrl, jobId) {
  const check = validateYouTubeUrl(rawUrl);
  if (!check.valid) {
    const error = new Error(check.error);
    error.status = 400;
    throw error;
  }
  ensureStorageDirs();
  const safeId = String(jobId).replace(/[^A-Za-z0-9_-]/g, "");
  if (!safeId) throw new Error("Invalid jobId for download");
  const outputFile = path.join(UPLOAD_DIR, `${safeId}.mp4`);
  const args = buildYtDlpArgs(check.url, outputFile, process.env.FFMPEG_PATH, getEnv().maxVideoSizeBytes);
  const untrack = trackSubprocess(() => {});
  try {
    await runSubprocess(resolveYtDlpBinary(), args);
    if (!fs.existsSync(outputFile)) throw new Error("Downloaded video file was not found");
    return outputFile.replace(/\\/g, "/");
  } catch (cause) {
    // Only remove files created under this job's generated ID, after the process exits.
    const files = await fs.promises.readdir(UPLOAD_DIR).catch(() => []);
    await Promise.all(files.filter((name) => name.startsWith(`${safeId}.`)).map((name) =>
      fs.promises.unlink(path.join(UPLOAD_DIR, name)).catch(() => {})
    ));
    if (cause.status === 503) throw cause;
    if (cause.code === "ENOENT") throw new Error("yt-dlp is not installed on this system.");
    if (cause.message === "External media process timed out") throw cause;
    throw new Error("Failed to download YouTube video. Verify the URL is public and try again.");
  } finally {
    untrack();
  }
}
