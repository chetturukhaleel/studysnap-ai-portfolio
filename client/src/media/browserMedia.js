const MAX_SOURCE_BYTES = 120 * 1024 * 1024;
const MAX_DURATION_SECONDS = 20 * 60;
const MAX_FRAME_COUNT = 120;
const MAX_FRAME_BYTES = 1_250_000;
const MAX_FRAMES_BYTES = 18 * 1024 * 1024;
const MAX_AUDIO_BYTES = 24 * 1024 * 1024;
const MEDIA_TIMEOUT_MS = 10 * 60 * 1000;
let extractionActive = false;

export const BROWSER_MEDIA_LIMITS = Object.freeze({
  maxSourceBytes: MAX_SOURCE_BYTES,
  maxDurationSeconds: MAX_DURATION_SECONDS,
  maxFrames: MAX_FRAME_COUNT,
  maxFrameBytes: MAX_FRAME_BYTES,
  maxFramesBytes: MAX_FRAMES_BYTES,
  maxAudioBytes: MAX_AUDIO_BYTES,
});

export function browserFrameTimes(durationSeconds, fps = 0.5, maxFrames = MAX_FRAME_COUNT) {
  const duration = Number(durationSeconds);
  const requestedFps = Number(fps);
  const frameLimit = Number(maxFrames);
  if (!Number.isFinite(duration) || duration <= 0 || !Number.isFinite(requestedFps) || requestedFps <= 0 ||
      !Number.isInteger(frameLimit) || frameLimit < 1) {
    throw new Error("A valid video duration and frame limit are required.");
  }
  const effectiveFps = Math.min(requestedFps, frameLimit / duration);
  // Ignore tiny container duration overhangs (e.g. 60.000272s) so the browser
  // candidate count matches FFmpeg's cadence instead of adding a duplicate tail.
  const count = Math.max(1, Math.min(frameLimit, Math.ceil(duration * effectiveFps - 0.001)));
  // A tiny positive first seek avoids browsers presenting a black poster frame
  // at currentTime=0 before the demuxer has decoded the first video sample.
  return Array.from({ length: count }, (_, index) => Math.min(duration - 0.05, Math.max(index / effectiveFps, index === 0 ? Math.min(0.1, duration / 10) : 0)));
}

function abortIfNeeded(signal) {
  if (signal?.aborted) throw new DOMException("Media processing canceled", "AbortError");
}

function validateSameOriginAsset(value, label) {
  const url = new URL(value, window.location.href);
  if (!new Set(["http:", "https:"]).has(url.protocol) || url.origin !== window.location.origin) {
    throw new Error(`${label} must be loaded from StudySnap's own origin.`);
  }
  return url.href;
}

function waitForMedia(video, eventName, signal, timeoutMs = 15_000) {
  return new Promise((resolve, reject) => {
    let timer;
    const cleanup = () => {
      clearTimeout(timer);
      video.removeEventListener(eventName, onEvent);
      video.removeEventListener("error", onError);
      signal?.removeEventListener("abort", onAbort);
    };
    const onEvent = () => { cleanup(); resolve(); };
    const onError = () => { cleanup(); reject(new Error("This browser could not decode the selected video.")); };
    const onAbort = () => { cleanup(); reject(new DOMException("Media processing canceled", "AbortError")); };
    timer = setTimeout(() => { cleanup(); reject(new Error("Video decoding timed out. Use full server processing instead.")); }, timeoutMs);
    video.addEventListener(eventName, onEvent, { once: true });
    video.addEventListener("error", onError, { once: true });
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

async function seek(video, time, signal) {
  abortIfNeeded(signal);
  if (Math.abs(video.currentTime - time) < 0.025 && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) return;
  const settled = waitForMedia(video, "seeked", signal, 20_000);
  video.currentTime = time;
  await settled;
}

function canvasBlob(canvas, quality) {
  return new Promise((resolve, reject) => canvas.toBlob((blob) => {
    if (blob) resolve(blob);
    else reject(new Error("The browser could not encode an extracted frame."));
  }, "image/jpeg", quality));
}

async function readBrowserVideoMetadata(file, signal) {
  const objectUrl = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.preload = "metadata";
  video.muted = true;
  video.playsInline = true;
  try {
    const metadata = waitForMedia(video, "loadedmetadata", signal);
    video.src = objectUrl;
    video.load();
    await metadata;
    const durationSeconds = Number(video.duration);
    if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) throw new Error("Video duration is unavailable.");
    if (durationSeconds > MAX_DURATION_SECONDS) throw new Error("Browser caption processing supports videos up to 20 minutes.");
    if (!video.videoWidth || !video.videoHeight) throw new Error("The selected video has no decodable picture stream.");
    return { durationSeconds, width: video.videoWidth, height: video.videoHeight };
  } finally {
    video.pause();
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(objectUrl);
  }
}

async function extractFrames(file, { signal, onProgress }) {
  const startedAt = performance.now();
  const objectUrl = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.preload = "metadata";
  video.muted = true;
  video.playsInline = true;
  let canvas;
  try {
    const metadata = waitForMedia(video, "loadedmetadata", signal);
    video.src = objectUrl;
    video.load();
    await metadata;
    if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
      await waitForMedia(video, "loadeddata", signal);
    }
    const durationSeconds = Number(video.duration);
    if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) throw new Error("Video duration is unavailable.");
    if (durationSeconds > MAX_DURATION_SECONDS) throw new Error("Browser processing supports videos up to 20 minutes. Use full server processing instead.");
    if (!video.videoWidth || !video.videoHeight) throw new Error("The selected video has no decodable picture stream.");

    const times = browserFrameTimes(durationSeconds);
    const scale = Math.min(1, 1280 / video.videoWidth, 720 / video.videoHeight);
    const width = Math.max(1, Math.round(video.videoWidth * scale));
    const height = Math.max(1, Math.round(video.videoHeight * scale));
    canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) throw new Error("Canvas video processing is unavailable in this browser.");

    const frames = [];
    let totalBytes = 0;
    for (let index = 0; index < times.length; index += 1) {
      await seek(video, times[index], signal);
      context.drawImage(video, 0, 0, width, height);
      let blob = await canvasBlob(canvas, 0.78);
      if (blob.size > MAX_FRAME_BYTES) blob = await canvasBlob(canvas, 0.64);
      if (blob.size > MAX_FRAME_BYTES) throw new Error("A slide frame exceeded the browser payload limit. Use full server processing instead.");
      totalBytes += blob.size;
      if (totalBytes > MAX_FRAMES_BYTES) throw new Error("Extracted frames exceed the 18 MB browser budget. Use full server processing instead.");
      frames.push({ index, timeSeconds: times[index], blob });
      onProgress?.({ stage: "frames", completed: index + 1, total: times.length });
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    return { frames, durationSeconds, width, height, bytes: totalBytes, frameExtractionMs: Math.round(performance.now() - startedAt) };
  } finally {
    video.pause();
    video.removeAttribute("src");
    video.load();
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
    URL.revokeObjectURL(objectUrl);
  }
}

async function extractCompressedAudio(file, { signal, onProgress, splitForServerless = false }) {
  const startedAt = performance.now();
  abortIfNeeded(signal);
  onProgress?.({ stage: "audio", completed: 0, total: 1 });
  const [{ FFmpeg }, coreURL, wasmURL] = await Promise.all([
    import("@ffmpeg/ffmpeg"),
    import("@ffmpeg/core?url").then((module) => module.default),
    import("@ffmpeg/core/wasm?url").then((module) => module.default),
  ]);
  const localCoreURL = validateSameOriginAsset(coreURL, "FFmpeg core");
  const localWasmURL = validateSameOriginAsset(wasmURL, "FFmpeg WebAssembly");
  // The package worker has relative ESM imports. Passing it through `?url`
  // copies only the entry file and leaves those imports unresolved in `dist`.
  // This static new-URL Worker form lets Vite bundle the complete module graph
  // into same-origin, self-hosted production assets.
  class BundledFFmpeg extends FFmpeg {
    createWorker() {
      return new Worker(
        new URL("../../node_modules/@ffmpeg/ffmpeg/dist/esm/worker.js", import.meta.url),
        { type: "module" },
      );
    }
  }
  const ffmpeg = new BundledFFmpeg();
  const recentLogs = [];
  const onLog = ({ message }) => {
    recentLogs.push(String(message || "").slice(0, 240));
    if (recentLogs.length > 40) recentLogs.shift();
  };
  const onFfmpegProgress = ({ progress }) => onProgress?.({ stage: "audio", completed: Math.max(0, Math.min(1, Number(progress) || 0)), total: 1 });
  ffmpeg.on("log", onLog);
  ffmpeg.on("progress", onFfmpegProgress);
  const onAbort = () => ffmpeg.terminate();
  signal?.addEventListener("abort", onAbort, { once: true });
  const timeout = setTimeout(() => ffmpeg.terminate(), MEDIA_TIMEOUT_MS);
  try {
    await ffmpeg.load({ coreURL: localCoreURL, wasmURL: localWasmURL });
    abortIfNeeded(signal);
    const inputName = `source.${(file.name.split(".").pop() || "mp4").toLowerCase().replace(/[^a-z0-9]/g, "") || "mp4"}`;
    await ffmpeg.writeFile(inputName, new Uint8Array(await file.arrayBuffer()));
    abortIfNeeded(signal);
    let exitCode;
    const outputArgs = splitForServerless
      ? ["-c:a", "libmp3lame", "-b:a", "48k", "-f", "segment", "-segment_time", "180", "-segment_start_number", "0", "-segment_format", "mp3", "-reset_timestamps", "1", "-segment_list", "audio-segments.csv", "-segment_list_type", "csv", "audio-segment-%03d.mp3"]
      : ["-b:a", "48k", "-f", "mp3", "audio.mp3"];
    try {
      exitCode = await ffmpeg.exec(["-i", inputName, "-map", "0:a:0", "-vn", "-ac", "1", "-ar", "16000", ...outputArgs]);
    } catch (error) {
      const text = `${String(error?.message || error)} ${recentLogs.join(" ")}`.toLowerCase();
      if (text.includes("matches no streams") || text.includes("does not contain any stream") || text.includes("stream map '0:a:0' matches no streams")) {
        onProgress?.({ stage: "audio", completed: 1, total: 1 });
        return { audio: null, audioChunks: [], bytes: 0, audioExtractionMs: Math.round(performance.now() - startedAt) };
      }
      throw new Error("Browser audio extraction failed. Use full server processing instead.");
    }
    if (exitCode !== 0) {
      const text = recentLogs.join(" ").toLowerCase();
      if (text.includes("matches no streams") || text.includes("does not contain any stream") || text.includes("stream map '0:a:0' matches no streams")) {
        onProgress?.({ stage: "audio", completed: 1, total: 1 });
        return { audio: null, audioChunks: [], bytes: 0, audioExtractionMs: Math.round(performance.now() - startedAt) };
      }
      throw new Error("Browser audio extraction failed. Use full server processing instead.");
    }
    abortIfNeeded(signal);
    let audio;
    let audioChunks = [];
    let byteLength = 0;
    if (splitForServerless) {
      const entries = await ffmpeg.listDir("/");
      const names = entries.map((entry) => entry.name).filter((name) => /^audio-segment-\d{3}\.mp3$/.test(name)).sort();
      let segmentStarts = new Map();
      try {
        const csvBytes = await ffmpeg.readFile("audio-segments.csv");
        const csv = new TextDecoder().decode(csvBytes);
        segmentStarts = new Map(csv.split(/\r?\n/).filter(Boolean).map((line) => {
          const [name, start] = line.split(",");
          return [name, Number(start)];
        }).filter(([, start]) => Number.isFinite(start)));
      } catch { /* segment duration remains a safe fallback for older FFmpeg builds */ }
      audioChunks = [];
      for (let index = 0; index < names.length; index += 1) {
        const chunkBytes = await ffmpeg.readFile(names[index]);
        if (!chunkBytes?.length) continue;
        if (chunkBytes.byteLength > 3_750_000) throw new Error("Compressed audio segment exceeds the Vercel serverless request budget.");
        byteLength += chunkBytes.byteLength;
        audioChunks.push({ blob: new Blob([chunkBytes], { type: "audio/mpeg" }), startSeconds: segmentStarts.get(names[index]) ?? index * 180 });
      }
    } else {
      const audioBytes = await ffmpeg.readFile("audio.mp3");
      if (audioBytes?.length) {
        byteLength = audioBytes.byteLength;
        audio = new Blob([audioBytes], { type: "audio/mpeg" });
      }
    }
    if (!byteLength) return { audio: null, audioChunks: [], bytes: 0, audioExtractionMs: Math.round(performance.now() - startedAt) };
    if (byteLength > MAX_AUDIO_BYTES) throw new Error("Compressed audio exceeds the 24 MB total upload budget.");
    onProgress?.({ stage: "audio", completed: 1, total: 1 });
    return { audio, audioChunks, bytes: byteLength, audioExtractionMs: Math.round(performance.now() - startedAt) };
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener("abort", onAbort);
    ffmpeg.off("log", onLog);
    ffmpeg.off("progress", onFfmpegProgress);
    ffmpeg.terminate();
  }
}

export async function extractBrowserMedia(file, { signal, onProgress = () => {}, splitAudio = false } = {}) {
  if (extractionActive) throw new Error("Another browser media extraction is already running.");
  if (!(file instanceof File)) throw new Error("Choose a video file to process.");
  if (file.size <= 0 || file.size > MAX_SOURCE_BYTES) throw new Error("Browser processing supports source files up to 120 MB. Use full server processing instead.");
  if (!file.type.startsWith("video/")) throw new Error("The selected file is not a supported video.");
  extractionActive = true;
  const startedAt = performance.now();
  try {
    abortIfNeeded(signal);
    const frames = await extractFrames(file, { signal, onProgress });
    const audio = await extractCompressedAudio(file, { signal, onProgress, splitForServerless: splitAudio });
    return {
      ...frames,
      audio: audio.audio,
      audioChunks: audio.audioChunks,
      audioBytes: audio.bytes,
      clientMetrics: {
        extractionMs: Math.round(performance.now() - startedAt),
        frameExtractionMs: frames.frameExtractionMs,
        audioExtractionMs: audio.audioExtractionMs,
        frameBytes: frames.bytes,
        audioBytes: audio.bytes,
      },
    };
  } finally {
    extractionActive = false;
  }
}

/**
 * Prepare audio for Reels without extracting study frames. The original video
 * remains local; only bounded, 48 kbps mono MP3 chunks are sent for Whisper.
 */
export async function extractBrowserAudio(file, { signal, onProgress = () => {} } = {}) {
  if (extractionActive) throw new Error("Another browser media extraction is already running.");
  if (!(file instanceof File)) throw new Error("Choose a video file to process.");
  if (file.size <= 0 || file.size > MAX_SOURCE_BYTES) throw new Error("Browser caption processing supports source files up to 120 MB.");
  if (!file.type.startsWith("video/")) throw new Error("The selected file is not a supported video.");
  extractionActive = true;
  const startedAt = performance.now();
  try {
    abortIfNeeded(signal);
    const metadata = await readBrowserVideoMetadata(file, signal);
    const audio = await extractCompressedAudio(file, { signal, onProgress, splitForServerless: true });
    const audioChunks = audio.audioChunks?.length
      ? audio.audioChunks
      : audio.audio ? [{ blob: audio.audio, startSeconds: 0 }] : [];
    return {
      frames: [],
      ...metadata,
      audio: null,
      audioChunks,
      audioBytes: audio.bytes,
      originalFileName: file.name,
      clientMetrics: {
        extractionMs: Math.round(performance.now() - startedAt),
        frameExtractionMs: 0,
        audioExtractionMs: audio.audioExtractionMs,
        frameBytes: 0,
        audioBytes: audio.bytes,
        sourceBytes: file.size,
      },
    };
  } finally {
    extractionActive = false;
  }
}
