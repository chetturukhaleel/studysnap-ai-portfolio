import { runSubprocess } from "../utils/runSubprocess.js";

export async function validateVideoFile(filePath) {
  let result;
  try {
    result = await runSubprocess(process.env.FFPROBE_PATH || "ffprobe", [
      "-v", "error", "-show_entries", "stream=codec_type", "-of", "json", filePath,
    ], { timeoutMs: 15_000, captureStdout: true });
  } catch (cause) {
    if (cause.status === 503) throw cause;
    const unavailable = cause.code === "ENOENT";
    const error = new Error(unavailable ? "ffprobe is unavailable on the server" : "The uploaded file is not a readable video");
    error.status = unavailable ? 503 : 400;
    throw error;
  }
  let media;
  try { media = JSON.parse(result.stdout); } catch { media = null; }
  if (!media?.streams?.some((stream) => stream.codec_type === "video")) {
    const error = new Error("The uploaded file does not contain a video stream");
    error.status = 400;
    throw error;
  }
}
