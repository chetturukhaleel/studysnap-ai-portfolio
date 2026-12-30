import { createCaptionChunks } from "../utils/captionTiming";

const MAX_SOURCE_BYTES = 120 * 1024 * 1024;
const MAX_DURATION_SECONDS = 5 * 60;
const MAX_RECORDING_BYTES = 180 * 1024 * 1024;
const EXPORT_TIMEOUT_MS = 8 * 60 * 1000;
const RECORDER_STOP_TIMEOUT_MS = 5_000;

async function waitForRecorderStopped(stopEvent, recorder) {
  let timer;
  try {
    await Promise.race([
      stopEvent,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(
          `The browser recorder did not finish within ${RECORDER_STOP_TIMEOUT_MS / 1000} seconds (state: ${recorder.state}). No partial MP4 was saved; retry or use SRT/VTT export.`,
        )), RECORDER_STOP_TIMEOUT_MS);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

function abortIfNeeded(signal) {
  if (signal?.aborted) throw new DOMException("Video export canceled", "AbortError");
}

async function seekToBeginning(video, signal) {
  if (!video.ended && video.currentTime < 0.01) return;
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => cleanup(new Error("The selected source could not seek to its first frame.")), 5000);
    const cleanup = (error) => {
      clearTimeout(timer);
      video.removeEventListener("seeked", onSeeked);
      signal?.removeEventListener("abort", onAbort);
      if (error) reject(error);
      else resolve();
    };
    const onSeeked = () => cleanup();
    const onAbort = () => cleanup(new DOMException("Video export canceled", "AbortError"));
    video.addEventListener("seeked", onSeeked, { once: true });
    signal?.addEventListener("abort", onAbort, { once: true });
    video.currentTime = 0;
  });
}

function safeCaptionText(value) {
  return [...String(value || "")].filter((character) => {
    const code = character.charCodeAt(0);
    return code >= 32 && code !== 127;
  }).join("").replace(/[\r\n]/g, " ").trim();
}

function drawCaptionFrame(context, video, width, height, chunks, settings, cursor) {
  context.drawImage(video, 0, 0, width, height);
  const time = video.currentTime;
  while (cursor.index < chunks.length && chunks[cursor.index].end < time) cursor.index += 1;
  const chunk = chunks[cursor.index];
  if (!chunk || time < chunk.start || time > chunk.end) return;
  const active = chunk.words.filter((word) => word.start <= time).slice(0, 8);
  if (!active.length) return;

  const scale = Math.min(width, height) / 360;
  const fontSize = Math.max(20, Math.min(144, Number(settings.fontSize) * scale));
  const fontFamily = settings.style === "neon" || settings.style === "glitch" ? "monospace" : "Arial, sans-serif";
  const bold = !["minimal", "devin"].includes(settings.style);
  const italic = settings.style === "hormozi";
  context.font = `${italic ? "italic " : ""}${bold ? "900" : "600"} ${fontSize}px ${fontFamily}`;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.lineJoin = "round";
  context.lineWidth = Math.max(3, fontSize * 0.13);
  const maxWidth = width * 0.9;
  const uppercaseStyles = new Set(["hormozi", "beast", "glitch", "gradient", "fire", "gold"]);
  const allWords = active.map((item) => {
    const clean = safeCaptionText(item.word);
    return { ...item, text: uppercaseStyles.has(settings.style) ? clean.toLocaleUpperCase() : clean };
  }).filter((item) => item.text);
  const lines = [];
  let line = [];
  for (const word of allWords) {
    const candidate = [...line.map((item) => item.text), word.text].join(" ");
    if (line.length && context.measureText(candidate).width > maxWidth) {
      lines.push(line);
      line = [word];
    } else line.push(word);
  }
  if (line.length) lines.push(line);

  const lineHeight = fontSize * 1.16;
  const centerY = height * Math.max(0.15, Math.min(0.85, Number(settings.yPos) / 100));
  const top = centerY - ((lines.length - 1) * lineHeight) / 2;
  lines.forEach((lineWords, lineIndex) => {
    const lineText = lineWords.map((word) => word.text).join(" ");
    const lineWidth = context.measureText(lineText).width;
    let x = (width - lineWidth) / 2;
    const y = top + lineIndex * lineHeight;
    for (const word of lineWords) {
      const wordWidth = context.measureText(word.text).width;
      const centerX = x + wordWidth / 2;
      const isActive = active.some((item) => item.sourceIndex === word.sourceIndex);
      const textColor = /^#[\da-f]{6}$/i.test(settings.textColor) ? settings.textColor : "#facc15";
      const inactiveColor = settings.style === "hormozi" || settings.style === "beast" ? "#ffffff" : textColor;
      const color = isActive ? textColor : inactiveColor;
      if (settings.style === "glitch") {
        context.fillStyle = "rgba(255,35,90,0.8)";
        context.fillText(word.text, centerX - fontSize * 0.04, y);
        context.fillStyle = "rgba(0,220,255,0.8)";
        context.fillText(word.text, centerX + fontSize * 0.04, y);
      }
      if (settings.style === "minimal") {
        context.fillStyle = "rgba(0,0,0,0.72)";
        const left = centerX - wordWidth / 2 - fontSize * 0.14;
        const top = y - lineHeight * 0.48;
        const boxWidth = wordWidth + fontSize * 0.28;
        const boxHeight = lineHeight * 0.96;
        if (typeof context.roundRect === "function") {
          context.beginPath();
          context.roundRect(left, top, boxWidth, boxHeight, fontSize * 0.12);
          context.fill();
        } else context.fillRect(left, top, boxWidth, boxHeight);
      }
      let fill = color;
      if (["gradient", "fire", "ice", "gold"].includes(settings.style)) {
        fill = context.createLinearGradient(centerX - wordWidth / 2, y - lineHeight / 2, centerX + wordWidth / 2, y + lineHeight / 2);
        const palettes = {
          gradient: ["#a855f7", "#ec4899", "#8b5cf6"],
          fire: ["#ff3d00", "#ff6b00", "#ffe066"],
          ice: ["#00d9ff", "#f8fdff", "#00a8ff"],
          gold: ["#fff0a6", "#ffd700", "#bd7d00"],
        };
        const colors = palettes[settings.style];
        fill.addColorStop(0, colors[0]);
        fill.addColorStop(0.52, colors[1]);
        fill.addColorStop(1, colors[2]);
      }
      const needsOutline = settings.style !== "minimal";
      context.strokeStyle = settings.style === "neon" ? color : "rgba(0,0,0,0.92)";
      context.fillStyle = fill;
      context.shadowColor = settings.style === "neon" ? color : settings.style === "retro" ? "#ff1493" : "transparent";
      context.shadowBlur = settings.style === "neon" ? fontSize * 0.45 : settings.style === "retro" ? fontSize * 0.16 : 0;
      if (needsOutline) context.strokeText(word.text, centerX, y);
      context.fillText(word.text, centerX, y);
      context.shadowBlur = 0;
      x += wordWidth + context.measureText(" ").width;
    }
  });
}

function supportedRecorderType() {
  if (typeof MediaRecorder === "undefined") throw new Error("This browser does not support local video recording. Export SRT/VTT or use the existing server export.");
  const candidates = [
    // Prefer Chromium's broadly available VP8/WebM recorder path. The final
    // artifact is normalized to H.264/AAC once with the bundled FFmpeg core.
    "video/webm;codecs=vp8,opus",
    "video/webm;codecs=vp9,opus",
    "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
    "video/mp4",
    "video/webm",
  ];
  return candidates.find((type) => MediaRecorder.isTypeSupported(type)) || "";
}

async function blobVideoDuration(blob, signal) {
  const video = document.createElement("video");
  const url = URL.createObjectURL(blob);
  video.preload = "metadata";
  try {
    const metadata = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Recorded video metadata check timed out.")), 15_000);
      const cleanup = () => {
        clearTimeout(timer);
        video.removeEventListener("loadedmetadata", onMetadata);
        video.removeEventListener("error", onError);
        signal?.removeEventListener("abort", onAbort);
      };
      const onMetadata = () => { cleanup(); resolve(video.duration); };
      const onError = () => { cleanup(); reject(new Error("The browser could not inspect the recorded video.")); };
      const onAbort = () => { cleanup(); reject(new DOMException("Video export canceled", "AbortError")); };
      video.addEventListener("loadedmetadata", onMetadata, { once: true });
      video.addEventListener("error", onError, { once: true });
      signal?.addEventListener("abort", onAbort, { once: true });
    });
    video.src = url;
    video.load();
    return await metadata;
  } finally {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  }
}

async function normalizeRecordingToMp4(blob, durationSeconds, signal, onProgress) {
  const [{ FFmpeg }, coreURL, wasmURL] = await Promise.all([
    import("@ffmpeg/ffmpeg"),
    import("@ffmpeg/core?url").then((module) => module.default),
    import("@ffmpeg/core/wasm?url").then((module) => module.default),
  ]);
  const workerCore = new URL(coreURL, window.location.href);
  const workerWasm = new URL(wasmURL, window.location.href);
  if (workerCore.origin !== window.location.origin || workerWasm.origin !== window.location.origin) {
    throw new Error("Video export assets must load from StudySnap's own origin.");
  }
  class BundledFFmpeg extends FFmpeg {
    createWorker() {
      return new Worker(new URL("../../node_modules/@ffmpeg/ffmpeg/dist/esm/worker.js", import.meta.url), { type: "module" });
    }
  }
  const ffmpeg = new BundledFFmpeg();
  const logs = [];
  const onLog = ({ message }) => { logs.push(String(message || "").slice(0, 240)); if (logs.length > 32) logs.shift(); };
  const onFfmpegProgress = ({ progress }) => onProgress?.(Math.min(98, 72 + Math.round((Number(progress) || 0) * 25)));
  const onAbort = () => ffmpeg.terminate();
  const timeout = setTimeout(() => ffmpeg.terminate(), EXPORT_TIMEOUT_MS);
  signal?.addEventListener("abort", onAbort, { once: true });
  ffmpeg.on("log", onLog);
  ffmpeg.on("progress", onFfmpegProgress);
  try {
    abortIfNeeded(signal);
    await ffmpeg.load({ coreURL: workerCore.href, wasmURL: workerWasm.href });
    const inputName = blob.type.includes("mp4") ? "recording.mp4" : "recording.webm";
    await ffmpeg.writeFile(inputName, new Uint8Array(await blob.arrayBuffer()));
    abortIfNeeded(signal);
    let code;
    try {
      code = await ffmpeg.exec([
        "-i", inputName, "-t", durationSeconds.toFixed(3), "-map", "0:v:0", "-map", "0:a:0?", "-c:v", "libx264",
        "-preset", "ultrafast", "-crf", "22", "-pix_fmt", "yuv420p", "-c:a", "aac",
        "-b:a", "128k", "-movflags", "+faststart", "captioned.mp4",
      ]);
    } catch {
      throw new Error("This browser's FFmpeg module could not encode H.264/AAC. Try Safari or use the existing server export.");
    }
    if (code !== 0) throw new Error("MP4 encoding failed in the browser. Your source file remains unchanged; try the existing server export.");
    abortIfNeeded(signal);
    const output = await ffmpeg.readFile("captioned.mp4");
    if (!output?.length) throw new Error("The browser encoder returned an empty MP4.");
    onProgress?.(100);
    return new Blob([output], { type: "video/mp4" });
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener("abort", onAbort);
    ffmpeg.off("log", onLog);
    ffmpeg.off("progress", onFfmpegProgress);
    ffmpeg.terminate();
  }
}

export async function exportCaptionedVideo({ file, videoElement, expectedDurationSeconds, words, settings, signal, onProgress = () => {} }) {
  if (!(file instanceof File) || file.size <= 0 || file.size > MAX_SOURCE_BYTES) {
    throw new Error("Choose a source video up to 120 MB for local caption export.");
  }
  if (!file.type.startsWith("video/")) throw new Error("Choose a supported video file for caption export.");
  const mimeType = supportedRecorderType();
  if (!mimeType) throw new Error("This browser has no compatible MP4/WebM recorder. Export SRT/VTT or use the existing server export.");
  abortIfNeeded(signal);

  const video = videoElement;
  if (!(video instanceof HTMLVideoElement) || video.readyState < HTMLMediaElement.HAVE_METADATA) {
    throw new Error("Wait for the selected source video to finish loading before exporting.");
  }
  let canvas;
  let audioContext;
  let animationId;
  let recorder;
  let recorderStopped = Promise.resolve();
  let aborted = false;
  let rejectEnded;
  const chunks = [];
  const captionChunks = createCaptionChunks(words);
  const cursor = { index: 0 };
  let recordedBytes = 0;
  const originalLoop = video.loop;
  try {
    abortIfNeeded(signal);
    if (!Number.isFinite(video.duration) || video.duration <= 0 || video.duration > MAX_DURATION_SECONDS) {
      throw new Error("Local caption export is limited to videos up to five minutes to protect browser memory and encoding time.");
    }
    if (Number.isFinite(Number(expectedDurationSeconds)) && Number(expectedDurationSeconds) > 0 &&
        Math.abs(video.duration - Number(expectedDurationSeconds)) > 2) {
      throw new Error("The reselected video duration does not match this caption job. Choose the original source video.");
    }
    if (!video.videoWidth || !video.videoHeight) throw new Error("The selected source has no video track.");
    const scale = Math.min(1, 1280 / video.videoWidth, 720 / video.videoHeight);
    const width = Math.max(2, Math.floor(video.videoWidth * scale / 2) * 2);
    const height = Math.max(2, Math.floor(video.videoHeight * scale / 2) * 2);
    canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d", { alpha: false });
    if (!context || typeof canvas.captureStream !== "function") throw new Error("Canvas video capture is unavailable in this browser.");

    const videoStream = canvas.captureStream(30);
    let audioStream = null;
    const captureVideo = video.captureStream || video.mozCaptureStream;
    if (typeof captureVideo === "function") {
      audioStream = captureVideo.call(video);
    } else if (typeof (window.AudioContext || window.webkitAudioContext) === "function") {
      const AudioContextCtor = window.AudioContext || window.webkitAudioContext;
      audioContext = new AudioContextCtor();
      const source = audioContext.createMediaElementSource(video);
      const destination = audioContext.createMediaStreamDestination();
      source.connect(destination);
      audioStream = destination.stream;
      void audioContext.resume();
    }
    const audioTracks = audioStream?.getAudioTracks?.() || [];
    const stream = new MediaStream([...videoStream.getVideoTracks(), ...audioTracks]);
    if (!stream.getVideoTracks().length) throw new Error("The browser could not start a canvas video stream.");
    const recorderOptions = mimeType ? { mimeType, videoBitsPerSecond: 2_500_000, audioBitsPerSecond: 128_000 } : undefined;
    recorder = new MediaRecorder(stream, recorderOptions);
    recorderStopped = new Promise((resolve, reject) => {
      recorder.addEventListener("dataavailable", (event) => {
        if (!event.data?.size) return;
        recordedBytes += event.data.size;
        if (recordedBytes > MAX_RECORDING_BYTES) {
          video.pause();
          recorder.stop();
          const error = new Error("Browser recording exceeded its 180 MB safety limit. Use a shorter or lower-resolution source.");
          rejectEnded?.(error);
          reject(error);
          return;
        }
        chunks.push(event.data);
      });
      recorder.addEventListener("error", (event) => {
        const errorName = event.error?.name || "unknown browser media error";
        const errorDetail = String(event.error?.message || "").trim().slice(0, 180);
        const error = new Error(`Browser video recording failed (${errorName}${errorDetail ? `: ${errorDetail}` : ""}).`);
        rejectEnded?.(error);
        reject(error);
      }, { once: true });
      recorder.addEventListener("stop", () => resolve(), { once: true });
    });
    const draw = () => {
      if (aborted || video.paused || video.ended) return;
      drawCaptionFrame(context, video, width, height, captionChunks, settings, cursor);
      onProgress?.(Math.min(70, Math.round((video.currentTime / video.duration) * 70)));
      animationId = requestAnimationFrame(draw);
    };
    const onAbort = () => {
      aborted = true;
      if (recorder?.state !== "inactive") recorder.stop();
      rejectEnded?.(new DOMException("Video export canceled", "AbortError"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    try {
      video.pause();
      await seekToBeginning(video, signal);
      drawCaptionFrame(context, video, width, height, captionChunks, settings, cursor);
      video.loop = false;
      recorder.start(1000);
      const playPromise = video.play();
      await playPromise;
      abortIfNeeded(signal);
      const ended = new Promise((resolve, reject) => {
        rejectEnded = reject;
        const timer = setTimeout(() => {
          cleanup();
          reject(new Error("Browser recording exceeded its time limit."));
        }, (video.duration + 10) * 1000);
        const onEnded = () => { cleanup(); resolve(); };
        const onError = () => { cleanup(); reject(new Error("The source video stopped before browser export completed.")); };
        const onAbortEvent = () => { cleanup(); reject(new DOMException("Video export canceled", "AbortError")); };
        const cleanup = () => {
          clearTimeout(timer);
          video.removeEventListener("ended", onEnded);
          video.removeEventListener("error", onError);
          signal?.removeEventListener("abort", onAbortEvent);
          rejectEnded = null;
        };
        video.addEventListener("ended", onEnded, { once: true });
        video.addEventListener("error", onError, { once: true });
        signal?.addEventListener("abort", onAbortEvent, { once: true });
      });
      animationId = requestAnimationFrame(draw);
      await ended;
      if (recorder.state !== "inactive") recorder.stop();
      await waitForRecorderStopped(recorderStopped, recorder);
    } finally {
      signal?.removeEventListener("abort", onAbort);
      if (animationId) cancelAnimationFrame(animationId);
      if (recorder) {
        if (recorder.state !== "inactive") recorder.stop();
        await Promise.race([
          recorderStopped.catch(() => {}),
          new Promise((resolve) => setTimeout(resolve, 2000)),
        ]);
      }
      video.pause();
      video.loop = originalLoop;
      for (const track of stream.getTracks()) track.stop();
      if (audioContext) await audioContext.close().catch(() => {});
    }

    abortIfNeeded(signal);
    onProgress?.(71);
    const recorded = new Blob(chunks, { type: recorder.mimeType || mimeType || "video/webm" });
    if (!recorded.size) throw new Error("Browser recording produced no media data.");
    if (recorded.type.includes("mp4")) {
      const recordedDuration = await blobVideoDuration(recorded, signal);
      if (Number.isFinite(recordedDuration) && Math.abs(recordedDuration - video.duration) <= 0.15) {
        onProgress?.(100);
        return recorded;
      }
    }
    return await normalizeRecordingToMp4(recorded, video.duration, signal, onProgress);
  } finally {
    aborted = true;
    if (animationId) cancelAnimationFrame(animationId);
    if (recorder?.state !== "inactive") recorder.stop();
    video.pause();
    video.loop = originalLoop;
    if (canvas) { canvas.width = 0; canvas.height = 0; }
  }
}

export const BROWSER_CAPTION_EXPORT_LIMITS = Object.freeze({
  maxSourceBytes: MAX_SOURCE_BYTES,
  maxDurationSeconds: MAX_DURATION_SECONDS,
  maxRecordingBytes: MAX_RECORDING_BYTES,
});
