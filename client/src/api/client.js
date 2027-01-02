import { API_BASE_URL, IS_VERCEL, PUBLIC_DEMO, PUBLIC_GUEST } from "../config";
import { parseJsonSafe } from "./parseResponse";
import { recoverGuestSession } from "./guestRecovery";
import { wakeGuestBackend } from "./guestWake";
import { buildSubtitleContent } from "../media/subtitles";
import { readSampleCaptionDraft, writeSampleCaptionDraft } from "./sampleCaptionDraft";
import { PUBLIC_DEMO_CARDS, PUBLIC_DEMO_ID, PUBLIC_DEMO_JOB } from "../data/publicDemo";

const SERVERLESS_API = "/api/studysnap/dispatch";
const PUBLIC_GUEST_API = "/api/public/guest";
const DEMO_JOB_ID = "demo-lecture";
export const GUEST_LOCAL_DATA_TTL_MS = 24 * 60 * 60 * 1000;
let publicGuestSessionPromise;

async function ensurePublicGuestSession(signal) {
  if (!PUBLIC_GUEST) return;
  if (!publicGuestSessionPromise) {
    wakeGuestBackend();
    const pending = recoverGuestSession(async (recoverySignal) => {
      const response = await fetch(`${PUBLIC_GUEST_API}/session`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: "{}",
        signal: AbortSignal.any([recoverySignal, AbortSignal.timeout(12_000)]),
      });
      const data = await parseJsonSafe(response);
      if (!response.ok) {
        const error = new Error(data.error || `Could not start a secure guest session (${response.status}).`);
        error.status = response.status;
        error.data = data;
        throw error;
      }
      return data;
    }, { signal, checkReady: checkPublicGuestReadiness }).catch((error) => {
      if (publicGuestSessionPromise === pending) publicGuestSessionPromise = undefined;
      throw error;
    });
    publicGuestSessionPromise = pending;
    signal?.addEventListener("abort", () => { if (publicGuestSessionPromise === pending) publicGuestSessionPromise = undefined; }, { once: true });
  }
  return await publicGuestSessionPromise;
}

export async function getPublicGuestSession(signal) {
  return PUBLIC_GUEST ? ensurePublicGuestSession(signal) : null;
}

export async function checkPublicGuestReadiness(signal) {
  const response = await fetch(`${PUBLIC_GUEST_API}/ready`, {
    credentials: "same-origin", cache: "no-store",
    signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
  });
  const data = await parseJsonSafe(response);
  if (!response.ok || data.ok !== true) {
    const error = new Error(data.error || "Guest services are not ready.");
    error.status = response.status;
    error.data = data;
    throw error;
  }
}

async function publicGuestRequest(path, options = {}) {
  await ensurePublicGuestSession();
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const response = await fetch(`${PUBLIC_GUEST_API}${normalizedPath}`, {
    credentials: "same-origin",
    ...options,
  });
  const data = await parseJsonSafe(response);
  if (!response.ok) {
    const error = new Error(data.error || `Guest request failed (${response.status}).`);
    error.status = response.status;
    error.data = data;
    error.retryAfter = response.headers.get("Retry-After");
    throw error;
  }
  return data;
}

async function serverlessRequest(path, options = {}) {
  if (PUBLIC_DEMO) throw new Error("The public demo uses bundled sample data and has no server API.");
  if (PUBLIC_GUEST) return publicGuestRequest(path, options);
  const res = await fetch(`${SERVERLESS_API}?path=${encodeURIComponent(path)}`, { credentials: "include", ...options });
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

export async function apiRequest(path, options = {}) {
  if (PUBLIC_DEMO || PUBLIC_GUEST) throw new Error("This endpoint is unavailable in the public guest application.");
  const requestPath = IS_VERCEL ? `/api/studysnap/proxy?path=${encodeURIComponent(path)}` : `${API_BASE_URL}${path}`;
  const res = await fetch(requestPath, { credentials: "include", ...options });
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

export const getHealth = () => apiRequest("/health");
export const listJobs = async () => {
  if (PUBLIC_DEMO) {
    return { dbConnected: false, jobs: [{ ...PUBLIC_DEMO_JOB, hasNotes: true, hasTranscript: true, hasSlidesPdf: false, flashcardsCount: PUBLIC_DEMO_CARDS.length }] };
  }
  if (PUBLIC_GUEST) {
    const data = await publicGuestRequest("/jobs");
    return {
      ...data,
      jobs: [{ ...PUBLIC_DEMO_JOB, hasNotes: true, hasTranscript: true, hasSlidesPdf: false, flashcardsCount: PUBLIC_DEMO_CARDS.length }, ...(data.jobs || [])],
    };
  }
  return IS_VERCEL ? serverlessRequest("/jobs") : apiRequest("/api/jobs");
};
export async function deleteJob(jobId) {
  if (jobId === DEMO_JOB_ID && (PUBLIC_DEMO || PUBLIC_GUEST)) throw new Error("The bundled sample cannot delete server data.");
  if (PUBLIC_GUEST) return publicGuestRequest(`/jobs/${encodeURIComponent(jobId)}`, { method: "DELETE" });
  if (PUBLIC_DEMO) throw new Error("The public sample cannot delete server data.");
  if (IS_VERCEL) {
    const { job } = await getJobStatus(jobId, { summary: true });
    if (job?.processingMode === "browser") return serverlessRequest(`/jobs/${encodeURIComponent(jobId)}`, { method: "DELETE" });
  }
  return apiRequest(`/api/jobs/${encodeURIComponent(jobId)}`, { method: "DELETE" });
}

export function uploadVideo(file, { signal } = {}) {
  const form = new FormData();
  form.append("video", file);
  return apiRequest("/api/process/file", { method: "POST", body: form, signal });
}

export function submitBrowserMedia(media, { signal, onProgress } = {}) {
  if (IS_VERCEL || PUBLIC_GUEST) return submitVercelBrowserMedia(media, { signal, onProgress });
  const form = new FormData();
  for (const frame of media.frames) form.append("frames", frame.blob, `frame-${String(frame.index).padStart(4, "0")}.jpg`);
  if (media.audio) form.append("audio", media.audio, "audio.mp3");
  form.append("durationSeconds", String(media.durationSeconds));
  form.append("frameTimesSeconds", JSON.stringify(media.frames.map((frame) => frame.timeSeconds)));
  form.append("originalFileName", media.originalFileName || "Browser processed video");
  form.append("clientMetrics", JSON.stringify(media.clientMetrics || {}));
  return apiRequest("/api/process/browser", { method: "POST", body: form, signal });
}

const MAX_FUNCTION_BODY_BYTES = 3_750_000;

function newIdempotencyKey() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  if (!globalThis.crypto?.getRandomValues) throw new Error("Secure browser randomness is unavailable. Reload the page and try again.");
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

async function submitVercelBrowserMedia(media, { signal, onProgress = () => {} } = {}) {
  const resumeKey = "studysnap.vercel.resume.v1";
  const sourceFingerprint = media.sourceFingerprint || media.originalFileName || "video";
  const fingerprint = [sourceFingerprint, media.durationSeconds.toFixed(2)].join("|");
  const jobInput = {
    durationSeconds: media.durationSeconds,
    sourceDurationSeconds: media.durationSeconds,
    sourceBytes: media.sourceBytes,
    inputFrameCount: media.frames.length,
    sourceFingerprint,
    originalFileName: media.originalFileName || "Browser processed video",
    clientMetrics: media.clientMetrics || {},
  };
  let jobId;
  let idempotencyKey;
  let saved = null;
  try {
    saved = JSON.parse(sessionStorage.getItem(resumeKey) || "null");
    const savedAtIsValid = !PUBLIC_GUEST || (Number.isFinite(saved?.savedAt) && saved.savedAt <= Date.now() && Date.now() - saved.savedAt <= GUEST_LOCAL_DATA_TTL_MS);
    if (!savedAtIsValid) sessionStorage.removeItem(resumeKey);
    if (savedAtIsValid && saved?.fingerprint === fingerprint && /^[0-9a-f-]{36}$/i.test(saved?.idempotencyKey || "")) {
      idempotencyKey = saved.idempotencyKey;
      if (/^[0-9a-f-]{36}$/i.test(saved?.jobId || "")) {
        const current = await serverlessRequest(`/jobs/${encodeURIComponent(saved.jobId)}`, { signal });
        if (current.job?.status === "processing") jobId = saved.jobId;
        else if (["partial", "failed"].includes(current.job?.status) && (current.job?.error || (current.job?.warnings || []).some((warning) => String(warning).startsWith("Slide classification failed:")))) {
          await serverlessRequest(`/jobs/${encodeURIComponent(saved.jobId)}/resume`, {
            method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(jobInput), signal,
          });
          jobId = saved.jobId;
        } else {
          sessionStorage.removeItem(resumeKey);
          idempotencyKey = undefined;
        }
      }
    } else {
      sessionStorage.removeItem(resumeKey);
    }
  } catch {
    // Keep the idempotency key on a transient lookup failure: the previous
    // create may have succeeded even though its response was lost.
    try {
      const retryable = JSON.parse(sessionStorage.getItem(resumeKey) || "null");
      if (retryable?.fingerprint === fingerprint && /^[0-9a-f-]{36}$/i.test(retryable?.idempotencyKey || "")) {
        saved = retryable;
        idempotencyKey = retryable.idempotencyKey;
      } else sessionStorage.removeItem(resumeKey);
    } catch { /* browser storage is optional */ }
  }
  if (!jobId) {
    idempotencyKey ||= newIdempotencyKey();
    try {
      sessionStorage.setItem(resumeKey, JSON.stringify({
        fingerprint,
        idempotencyKey,
        ...(PUBLIC_GUEST ? { savedAt: Date.now() } : {}),
      }));
    } catch { /* the server still enforces the idempotency key */ }
    const created = await serverlessRequest("/jobs", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Idempotency-Key": idempotencyKey },
      body: JSON.stringify(jobInput),
      signal,
    });
    jobId = created.jobId;
  }
  try {
    sessionStorage.setItem(resumeKey, JSON.stringify({ fingerprint, jobId, idempotencyKey, ...(PUBLIC_GUEST ? { savedAt: Date.now() } : {}) }));
  } catch { /* browser storage may be disabled */ }
  try {
    const batches = [];
    let batch = [];
    let bytes = 0;
    for (const frame of media.frames) {
      if (frame.blob.size > MAX_FUNCTION_BODY_BYTES) throw new Error("A frame is larger than the Vercel serverless request budget.");
      if (batch.length && (bytes + frame.blob.size > MAX_FUNCTION_BODY_BYTES || batch.length >= 12)) {
        batches.push(batch);
        batch = [];
        bytes = 0;
      }
      batch.push(frame);
      bytes += frame.blob.size;
    }
    if (batch.length) batches.push(batch);

    let processedFrames = 0;
    const warnings = [];
    for (const frames of batches) {
      if (signal?.aborted) throw new DOMException("Media processing canceled", "AbortError");
      const form = new FormData();
      const frameMetadata = frames.map((frame) => ({
        index: frame.index,
        timeSeconds: frame.timeSeconds,
        width: media.width,
        height: media.height,
      }));
      for (const frame of frames) form.append("frames", frame.blob, `frame-${String(frame.index).padStart(4, "0")}.jpg`);
      form.append("frameMetadata", JSON.stringify(frameMetadata));
      try {
        const classified = await serverlessRequest(`/jobs/${encodeURIComponent(jobId)}/frames`, { method: "POST", body: form, signal });
        processedFrames += classified.inputFrames;
        onProgress(`Classifying frames ${processedFrames}/${media.frames.length}`);
      } catch (error) {
        if (signal?.aborted || error?.name === "AbortError") throw error;
        const detail = String(error?.message || "Provider unavailable").replace(/[\r\n]+/g, " ").slice(0, 180);
        warnings.push(`Slide classification failed: ${detail} Speech transcription will continue. Retrying this job will submit frames to Gemini again.`);
        onProgress("Slide classification is unavailable; continuing with speech transcription…");
        break;
      }
    }

    const chunks = Array.isArray(media.audioChunks) && media.audioChunks.length
      ? media.audioChunks
      : media.audio ? [{ blob: media.audio, startSeconds: 0 }] : [];
    for (let index = 0; index < chunks.length; index += 1) {
      if (signal?.aborted) throw new DOMException("Media processing canceled", "AbortError");
      const { blob, startSeconds = 0 } = chunks[index];
      if (blob.size > MAX_FUNCTION_BODY_BYTES) throw new Error("Compressed audio segment is larger than the Vercel serverless request budget.");
      await serverlessRequest(`/jobs/${encodeURIComponent(jobId)}/transcription/${index}`, {
        method: "POST",
        headers: { "Content-Type": "audio/mpeg", "X-Start-Seconds": String(startSeconds) },
        body: blob,
        signal,
      });
      onProgress(`Transcribing audio ${index + 1}/${chunks.length}`);
    }
    const completed = await serverlessRequest(`/jobs/${encodeURIComponent(jobId)}/complete`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ warnings }), signal,
    });
    if (!warnings.length) {
      try { sessionStorage.removeItem(resumeKey); } catch { /* storage is optional */ }
    }
    return completed;
  } catch (error) {
    if (signal?.aborted) {
      void serverlessRequest(`/jobs/${encodeURIComponent(jobId)}`, { method: "DELETE" }).catch(() => {});
      try { sessionStorage.removeItem(resumeKey); } catch { /* storage is optional */ }
    } else {
      const userError = error.status === 429
        ? "An AI provider is rate-limited. Wait briefly before retrying; a timed-out provider request may have consumed quota."
        : error.status === 504
          ? "A provider or persistence request timed out. Completed stages are retained; retrying transcription may send another provider request."
        : error.status === 413
          ? "A media segment exceeded the serverless request limit. Try a shorter or lower-resolution video."
          : "Browser processing was interrupted. Retry the upload; completed stages are retained in the job record.";
      void serverlessRequest(`/jobs/${encodeURIComponent(jobId)}/fail`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ error: userError }),
      }).catch(() => {});
    }
    throw error;
  }
}

export function submitYouTubeUrl(url) {
  return apiRequest("/api/process/url", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url }),
  });
}

export function analyzeYouTubeUrl(url) {
  if (IS_VERCEL || PUBLIC_GUEST) {
    return serverlessRequest("/youtube", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url }),
    });
  }
  return apiRequest("/api/process/url/analyze", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url }),
  });
}

export async function getJobStatus(jobId, { summary = false, signal } = {}) {
  if (PUBLIC_DEMO && jobId !== PUBLIC_DEMO_ID) {
    const error = new Error("Only the bundled sample lecture is available in this public demo.");
    error.status = 404;
    throw error;
  }
  if (jobId === DEMO_JOB_ID && (PUBLIC_DEMO || PUBLIC_GUEST)) {
    if (signal?.aborted) throw new DOMException("Request canceled", "AbortError");
    const job = JSON.parse(JSON.stringify(PUBLIC_DEMO_JOB));
    if (summary) {
      return { job: {
        jobId: job.jobId,
        isDemo: true,
        type: "sample",
        processingMode: "sample",
        originalFileName: job.originalFileName,
        status: job.status,
        progress: job.progress,
        hasNotes: true,
        hasTranscript: true,
        hasSlidesPdf: false,
        flashcardsCount: PUBLIC_DEMO_CARDS.length,
        createdAt: job.createdAt,
        completedAt: job.updatedAt,
      } };
    }
    const captionDraft = readSampleCaptionDraft(undefined, PUBLIC_GUEST ? { maxAgeMs: GUEST_LOCAL_DATA_TTL_MS } : undefined);
    if (captionDraft) job.captionDraft = captionDraft;
    return { job };
  }
  const statusPath = `/jobs/${encodeURIComponent(jobId)}${summary ? "?summary=true" : ""}`;
  const data = PUBLIC_GUEST
    ? await publicGuestRequest(statusPath, { signal })
    : IS_VERCEL
      ? await serverlessRequest(statusPath, { signal })
      : await apiRequest(`/api/process/status/${encodeURIComponent(jobId)}${summary ? "?summary=true" : ""}`, { signal });
  if (!summary && jobId === DEMO_JOB_ID && data.job) {
    const captionDraft = readSampleCaptionDraft();
    if (captionDraft) data.job.captionDraft = captionDraft;
  }
  return data;
}

export const getFlashcards = (jobId, { refresh = false } = {}) => (PUBLIC_DEMO || (PUBLIC_GUEST && jobId === DEMO_JOB_ID))
  ? jobId === PUBLIC_DEMO_ID
    ? Promise.resolve({ jobId, isDemo: true, cached: true, provider: "sample", count: PUBLIC_DEMO_CARDS.length, cards: PUBLIC_DEMO_CARDS })
    : Promise.reject(Object.assign(new Error("Only sample flashcards are available in this public demo."), { status: 404 }))
  : PUBLIC_GUEST
    ? publicGuestRequest(`/jobs/${encodeURIComponent(jobId)}/flashcards${refresh ? "?refresh=true" : ""}`, { method: "POST" })
    : IS_VERCEL
    ? serverlessRequest(`/jobs/${encodeURIComponent(jobId)}/flashcards${refresh ? "?refresh=true" : ""}`, { method: "POST" })
    : apiRequest(`/api/flashcards/${encodeURIComponent(jobId)}${refresh ? "?refresh=true" : ""}`);

export const getExportCapabilities = () => PUBLIC_DEMO
  ? Promise.resolve({ burnedCaptions: false, srt: true, vtt: true, runtime: "public-browser-demo" })
  : IS_VERCEL
  ? Promise.resolve({ burnedCaptions: false, srt: true, vtt: true, runtime: "browser-first" })
  : apiRequest("/api/process/export/capabilities");

export const saveCaptionDraft = (jobId, draft) => {
  if (jobId === DEMO_JOB_ID && (PUBLIC_DEMO || PUBLIC_GUEST)) {
    const ttlOptions = PUBLIC_GUEST ? { maxAgeMs: GUEST_LOCAL_DATA_TTL_MS } : undefined;
    if (!writeSampleCaptionDraft(draft, undefined, ttlOptions)) return Promise.reject(new Error("Could not save sample caption edits in this browser."));
    return Promise.resolve({ success: true, jobId, isDemo: true, storedLocally: true });
  }
  if (PUBLIC_GUEST) return publicGuestRequest(`/jobs/${encodeURIComponent(jobId)}/captions`, {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(draft),
    });
  if (IS_VERCEL) return serverlessRequest(`/jobs/${encodeURIComponent(jobId)}/captions`, {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(draft),
    });
  return apiRequest(`/api/process/captions/${encodeURIComponent(jobId)}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(draft),
  });
};

export function startVideoExport(payload) {
  return apiRequest("/api/process/export/start", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export const getExportStatus = (exportId) =>
  apiRequest(`/api/process/export/status/${encodeURIComponent(exportId)}`);

export async function downloadSubtitleFile({ jobId, words, format = "srt", syncOffset = 0 }) {
  if (PUBLIC_DEMO || PUBLIC_GUEST || IS_VERCEL) {
    const blob = new Blob([buildSubtitleContent(words, format, syncOffset)], {
      type: format === "vtt" ? "text/vtt;charset=utf-8" : "application/x-subrip;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${jobId || "captions"}.${format}`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    return;
  }
  const subtitlePath = "/api/process/export/subtitles";
  const res = await fetch(IS_VERCEL
    ? `/api/studysnap/proxy?path=${encodeURIComponent(subtitlePath)}`
    : `${API_BASE_URL}${subtitlePath}`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jobId, words, format, syncOffset }),
  });
  if (!res.ok) {
    const data = await parseJsonSafe(res);
    throw new Error(data.error || "Failed to generate subtitle file");
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${jobId || "captions"}.${format}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function enhanceImage(file) {
  const form = new FormData();
  form.append("image", file);
  return apiRequest("/api/upscale/image", { method: "POST", body: form });
}

export const getEnhanceStatus = (id, options = {}) => apiRequest(`/api/upscale/status/${encodeURIComponent(id)}`, options);
