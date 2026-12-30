import crypto from "node:crypto";
import { Readable } from "node:stream";
import express from "express";
import multer from "multer";
import { getEnv } from "../server/src/config/env.js";
import { analyzePublicYouTubeVideo, canonicalizeYouTubeUrl } from "../server/src/services/youtubeAnalysis.service.js";
import { generateExtractiveNotes } from "../server/src/services/notes.service.js";
import { generateFlashcards } from "../server/src/services/flashcard.service.js";
import { DEMO_FLASHCARDS, DEMO_JOB, DEMO_JOB_ID } from "../server/src/data/demoJob.js";
import { assertAccessProtectionConfigured, createBasicAuthMiddleware } from "../server/src/middleware/basicAuth.js";

// Keep every invocation stateless. Durable metadata and artifacts are written
// by the already Atlas-connected Render API over its protected HTTPS endpoint.
export const maxDuration = 300;
const DEFAULT_RENDER_ORIGIN = "https://studysnap-ai-mpiz.onrender.com";
const MAX_FUNCTION_BODY_BYTES = 3_750_000;
const app = express();
const asyncRoute = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);

app.disable("x-powered-by");
app.use((req, _res, next) => {
  if (req.url === "/api/studysnap" || req.url.startsWith("/api/studysnap/")) {
    req.url = req.url.slice("/api/studysnap".length) || "/";
  }
  next();
});

app.use((req, res, next) => {
  // The project must enable Vercel Authentication for All Deployments. This
  // protects both static pages and functions without asking browser fetch to
  // carry a separate Basic password to two origins. Local adapter tests still
  // exercise the shared Basic Auth validator when not running on Vercel.
  if (process.env.VERCEL === "1") {
    if (process.env.STUDYSNAP_VERCEL_AUTH_PROTECTED !== "true") {
      return res.status(503).json({ error: "Enable Vercel Authentication for All Deployments before using StudySnap." });
    }
    return next();
  }
  const { appAccessUser, appAccessPassword } = getEnv();
  try {
    assertAccessProtectionConfigured({ host: "0.0.0.0", appAccessUser, appAccessPassword });
  } catch {
    return res.status(503).json({ error: "Vercel API access protection is not configured." });
  }
  return createBasicAuthMiddleware(appAccessUser, appAccessPassword)(req, res, next);
});

// The Vercel Hobby file router may not dispatch multi-segment paths to a
// catch-all function consistently. The static /dispatch function carries the
// intended internal API path as one bounded query parameter instead.
app.use((req, res, next) => {
  if (req.path !== "/dispatch") return next();
  const requestedPath = new URL(req.url, "https://studysnap.internal").searchParams.get("path") || "";
  if (requestedPath.length > 2048 || !requestedPath.startsWith("/") || requestedPath.startsWith("//") ||
      requestedPath.includes("\\") || /[\r\n\0]/.test(requestedPath)) {
    return res.status(400).json({ error: "The requested StudySnap API path is invalid." });
  }
  let target;
  try { target = new URL(requestedPath, "https://studysnap.internal"); }
  catch { return res.status(400).json({ error: "The requested StudySnap API path is invalid." }); }
  if (target.origin !== "https://studysnap.internal") {
    return res.status(400).json({ error: "The requested StudySnap API path is invalid." });
  }
  req.url = `${target.pathname}${target.search}`;
  next();
});

app.use(express.json({ limit: "1mb" }));
const frameUpload = multer({
  storage: multer.memoryStorage(),
  limits: { files: 12, fileSize: 1_250_000, fieldSize: 16_000, fields: 4 },
});
const audioUpload = express.raw({ type: ["audio/mpeg", "application/octet-stream"], limit: "3.75mb" });

function fail(res, status, message) {
  return res.status(status).json({ error: message });
}

function renderAuthorization() {
  const { appAccessUser, appAccessPassword } = getEnv();
  try { assertAccessProtectionConfigured({ host: "0.0.0.0", appAccessUser, appAccessPassword }); }
  catch { throw Object.assign(new Error("Shared Render access is not configured."), { status: 503 }); }
  return `Basic ${Buffer.from(`${appAccessUser}:${appAccessPassword}`).toString("base64")}`;
}

function validateRenderOrigin(candidate) {
  let parsed;
  try { parsed = new URL(candidate); } catch { throw Object.assign(new Error("Render API origin is invalid."), { status: 503 }); }
  if (parsed.protocol !== "https:" || !parsed.hostname.endsWith(".onrender.com") || parsed.username || parsed.password || parsed.pathname !== "/" || parsed.search || parsed.hash) {
    throw Object.assign(new Error("Render API origin must be an HTTPS Render service origin."), { status: 503 });
  }
  return parsed.origin;
}

function renderOrigin() {
  return validateRenderOrigin(process.env.STUDYSNAP_RENDER_API_ORIGIN || DEFAULT_RENDER_ORIGIN);
}

function persistenceOrigin() {
  return validateRenderOrigin(process.env.STUDYSNAP_PERSISTENCE_API_ORIGIN || renderOrigin());
}

async function renderRequest(pathname, { method = "GET", headers = {}, body, signal, timeoutMs = 45_000 } = {}) {
  return renderTargetRequest(`/api/process/serverless/jobs${pathname}`, { method, headers, body, signal, timeoutMs, origin: persistenceOrigin() });
}

async function renderTargetRequest(pathname, { method = "GET", headers = {}, body, signal, timeoutMs = 240_000, origin = renderOrigin() } = {}) {
  const safeRead = method === "GET" || method === "HEAD";
  const attempts = safeRead ? 2 : 1;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    let response;
    try {
      response = await fetch(`${origin}${pathname}`, {
        method,
        headers: { authorization: renderAuthorization(), ...headers },
        ...(body === undefined ? {} : { body }),
        signal: signal || AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      if (!safeRead || attempt + 1 >= attempts || signal?.aborted) throw error;
      console.warn("StudySnap retrying an idempotent persistence read", JSON.stringify({ method, route: new URL(pathname, origin).pathname, attempt: attempt + 1, errorName: error?.name || "Error" }));
      continue;
    }
    if (!safeRead || attempt + 1 >= attempts || ![502, 503, 504].includes(response.status)) return response;
    await response.body?.cancel().catch(() => {});
    console.warn("StudySnap retrying an idempotent persistence read", JSON.stringify({ method, route: new URL(pathname, origin).pathname, attempt: attempt + 1, upstreamStatus: response.status }));
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error("Persistence read retry limit reached.");
}

async function renderJson(pathname, options) {
  const response = await renderRequest(pathname, options);
  let data;
  try { data = await response.json(); }
  catch { data = { error: "The persistence service returned an invalid response." }; }
  return { response, data };
}

async function persistenceJson(pathname, options = {}) {
  const response = await renderTargetRequest(pathname, { ...options, origin: persistenceOrigin() });
  let data;
  try { data = await response.json(); }
  catch { data = { error: "The persistence service returned an invalid response." }; }
  return { response, data };
}

async function measureStage(stage, work) {
  let peakRssBytes = process.memoryUsage().rss;
  const sample = setInterval(() => { peakRssBytes = Math.max(peakRssBytes, process.memoryUsage().rss); }, 250);
  sample.unref?.();
  const startedAt = Date.now();
  try {
    const value = await work();
    return { value, metrics: { stage, durationMs: Date.now() - startedAt, sampledPeakRssMB: Math.round(peakRssBytes / 1024 / 1024), outcome: "success", at: new Date() } };
  } catch (error) {
    error.stageMetrics = { stage, durationMs: Date.now() - startedAt, sampledPeakRssMB: Math.round(peakRssBytes / 1024 / 1024), outcome: "failed", at: new Date() };
    throw error;
  } finally { clearInterval(sample); }
}

async function readBoundedBody(req) {
  if (req.body && typeof req.body === "object" && !Buffer.isBuffer(req.body)) {
    return Buffer.from(JSON.stringify(req.body));
  }
  if (Buffer.isBuffer(req.body)) return req.body;
  const declaredLength = Number(req.headers["content-length"] || 0);
  if (declaredLength > MAX_FUNCTION_BODY_BYTES) throw Object.assign(new Error("This request exceeds the 3.75 MB Vercel proxy budget."), { status: 413 });
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > MAX_FUNCTION_BODY_BYTES) throw Object.assign(new Error("This request exceeds the 3.75 MB Vercel proxy budget."), { status: 413 });
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, total);
}

app.all("/proxy", asyncRoute(async (req, res) => {
  if (!["GET", "HEAD", "POST", "PUT", "DELETE"].includes(req.method)) return fail(res, 405, "This API method is not supported by the Vercel proxy.");
  const requestedPath = String(req.query.path || "");
  if (!requestedPath.startsWith("/") || requestedPath.startsWith("//") || requestedPath.includes("\\") || /[\r\n\0]/.test(requestedPath)) {
    return fail(res, 400, "The requested API path is invalid.");
  }
  const target = new URL(requestedPath, "https://studysnap-ai-mpiz.onrender.com");
  if (target.origin !== "https://studysnap-ai-mpiz.onrender.com") return fail(res, 400, "The requested API host is not allowed.");
  const body = ["GET", "HEAD"].includes(req.method) ? undefined : await readBoundedBody(req);
  const requestHeaders = {};
  for (const name of ["content-type", "accept", "range"]) {
    const value = req.headers[name];
    if (typeof value === "string") requestHeaders[name] = value;
  }
  if (requestHeaders["content-type"] === "application/json" && body) requestHeaders["content-type"] = "application/json; charset=utf-8";
  const response = await renderTargetRequest(`${target.pathname}${target.search}`, { method: req.method, headers: requestHeaders, body });
  const contentType = response.headers.get("content-type") || "";
  if (response.status >= 500 && !contentType.toLowerCase().includes("application/json")) {
    console.error("StudySnap legacy upstream returned a non-JSON server error", JSON.stringify({ method: req.method, status: response.status, route: target.pathname }));
    return fail(res, response.status, "The legacy Render service is unavailable. Browser-first jobs and their history use the persistence service; retry this legacy operation later.");
  }
  res.status(response.status);
  for (const name of ["content-type", "content-disposition", "cache-control", "accept-ranges", "content-range"]) {
    const value = response.headers.get(name);
    if (value) res.setHeader(name, value);
  }
  if (req.method === "HEAD" || !response.body) return res.end();
  Readable.fromWeb(response.body).pipe(res);
}));

function renderError(res, response, data, fallback) {
  const status = response.status >= 400 && response.status < 600 ? response.status : 502;
  return fail(res, status, typeof data?.error === "string" ? data.error : fallback);
}

function getFrameClassifier() {
  const { geminiApiKey, geminiSlideModel } = getEnv();
  if (!geminiApiKey) throw Object.assign(new Error("Gemini slide classification is not configured."), { status: 503 });
  return { apiKey: geminiApiKey, model: geminiSlideModel };
}

app.get("/health", (_req, res) => res.json({ ok: true, runtime: "vercel-functions" }));

app.get("/diagnostics/upstreams", asyncRoute(async (_req, res) => {
  async function probe(name, originResolver) {
    const startedAt = Date.now();
    try {
      const origin = originResolver();
      const response = await renderTargetRequest("/health", { origin, timeoutMs: 8_000 });
      const contentType = response.headers.get("content-type") || "";
      await response.body?.cancel().catch(() => {});
      return { name, ok: response.ok, status: response.status, json: contentType.toLowerCase().includes("application/json"), durationMs: Date.now() - startedAt };
    } catch (error) {
      return { name, ok: false, status: Number(error?.status) || null, errorName: error?.name || "Error", durationMs: Date.now() - startedAt };
    }
  }
  const upstreams = await Promise.all([
    probe("persistence", persistenceOrigin),
    probe("legacy-render", renderOrigin),
  ]);
  return res.json({ ok: upstreams.find((item) => item.name === "persistence")?.ok || false, runtime: "vercel-functions", upstreams });
}));

app.get("/jobs", asyncRoute(async (_req, res) => {
  const { response, data } = await persistenceJson("/api/process/serverless/jobs", { timeoutMs: 20_000 });
  if (!response.ok) return renderError(res, response, data, "Could not load the study library.");
  return res.json(data);
}));

app.post("/jobs", asyncRoute(async (req, res) => {
  const durationSeconds = Number(req.body?.durationSeconds);
  if (!Number.isFinite(durationSeconds) || durationSeconds < 0 || durationSeconds > 1200) {
    return fail(res, 400, "Browser processing supports video durations up to 20 minutes.");
  }
  const { response, data } = await renderJson("", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...req.body, jobId: crypto.randomUUID() }),
  });
  if (!response.ok) return renderError(res, response, data, "Could not create a durable study job.");
  return res.status(response.status).json({ ...data, processingMode: "browser", runtime: "vercel-functions" });
}));

app.get("/jobs/:jobId", asyncRoute(async (req, res) => {
  if (req.params.jobId === DEMO_JOB_ID) {
    const job = req.query.summary === "true"
      ? {
          jobId: DEMO_JOB.jobId,
          isDemo: true,
          type: "sample",
          processingMode: "sample",
          originalFileName: DEMO_JOB.originalFileName,
          status: DEMO_JOB.status,
          progress: DEMO_JOB.progress,
          error: null,
          warnings: [],
          createdAt: DEMO_JOB.createdAt,
          completedAt: DEMO_JOB.updatedAt,
        }
      : DEMO_JOB;
    return res.json({ job });
  }
  if (!/^[0-9a-f-]{36}$/i.test(req.params.jobId)) return fail(res, 400, "Invalid study job id.");
  const { response, data } = await renderJson(`/${encodeURIComponent(req.params.jobId)}${req.query.summary === "true" ? "?summary=true" : ""}`, { timeoutMs: 20_000 });
  if (!response.ok) return renderError(res, response, data, "Could not load the study job.");
  return res.json(data);
}));

app.post("/jobs/:jobId/resume", asyncRoute(async (req, res) => {
  const jobId = req.params.jobId;
  if (!/^[0-9a-f-]{36}$/i.test(jobId)) return fail(res, 400, "Invalid study job id.");
  const { response, data } = await renderJson(`/${encodeURIComponent(jobId)}/resume`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(req.body || {}),
  });
  if (!response.ok) return renderError(res, response, data, "The interrupted study job could not be resumed.");
  return res.json(data);
}));

app.post("/jobs/:jobId/frames", frameUpload.array("frames", 12), asyncRoute(async (req, res) => {
  const jobId = req.params.jobId;
  if (!/^[0-9a-f-]{36}$/i.test(jobId)) return fail(res, 400, "Invalid study job id.");
  const files = req.files || [];
  if (!files.length) return fail(res, 400, "At least one JPEG frame is required.");
  const payloadBytes = files.reduce((n, frame) => n + frame.size, 0);
  if (payloadBytes > MAX_FUNCTION_BODY_BYTES) return fail(res, 413, "Frame batch exceeds the 3.75 MB serverless limit. Send a smaller batch.");
  let metadata;
  try { metadata = JSON.parse(req.body?.frameMetadata || "[]"); }
  catch { return fail(res, 400, "Frame timestamp metadata is invalid."); }
  if (!Array.isArray(metadata) || metadata.length !== files.length) return fail(res, 400, "Frame metadata must match the uploaded images.");

  const { response: jobResponse, data: current } = await renderJson(`/${encodeURIComponent(jobId)}`);
  if (!jobResponse.ok) return renderError(res, jobResponse, current, "Could not resume the study job.");
  const processed = new Set(current.job?.processedFrameIndexes || []);
  const pending = [];
  for (let index = 0; index < files.length; index += 1) {
    const frame = files[index];
    const details = metadata[index];
    if (frame.mimetype !== "image/jpeg" || !Number.isInteger(details?.index) || !Number.isFinite(details?.timeSeconds) ||
        details.timeSeconds < 0 || details.timeSeconds >= Number(current.job?.sourceDurationSeconds || 1200)) {
      return fail(res, 400, "Frame encoding or timestamp is invalid.");
    }
    if (!processed.has(details.index)) pending.push({ file: frame, details });
  }
  if (!pending.length) return res.json({ success: true, cached: true, selected: [], inputFrames: 0 });

  const { apiKey, model } = getFrameClassifier();
  const prompt = `Classify each attached video frame as a genuine presentation slide, whiteboard, document page, or diagram intended for study. Reject people speaking, scenery, transitions, lower-thirds and subtitles. Return exactly JSON with one row per image: {"frames":[{"index":0,"isSlide":true,"confidence":0.95}]}. Indices are zero-based within this request.`;
  let responseText;
  let metrics;
  try {
    ({ value: responseText, metrics } = await measureStage("serverless_slide_classification", async () => {
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }, ...pending.map(({ file }) => ({ inlineData: { mimeType: "image/jpeg", data: file.buffer.toString("base64") } }))] }],
        generationConfig: { responseMimeType: "application/json", temperature: 0 },
      }),
      signal: AbortSignal.timeout(Math.min(getEnv().geminiSlideTimeoutMs || 30_000, 60_000)),
    });
    if (!response.ok) throw Object.assign(new Error(`Gemini returned HTTP ${response.status}`), { status: response.status, providerStatus: response.status });
    const result = await response.json();
    return result?.candidates?.[0]?.content?.parts?.map((part) => part.text || "").join("\n") || "";
    }));
  } catch (error) {
    const providerStatus = Number(error?.providerStatus || error?.status) || null;
    const timedOut = error?.name === "TimeoutError" || error?.name === "AbortError";
    const status = timedOut ? 504 : providerStatus === 429 ? 429 : providerStatus === 503 ? 503 : 502;
    console.warn("StudySnap upstream stage failed", JSON.stringify({ stage: "serverless_slide_classification", provider: "gemini", errorName: error?.name || "Error", providerStatus, durationMs: error?.stageMetrics?.durationMs || null }));
    const message = timedOut
      ? "Gemini slide classification timed out. StudySnap will continue with speech transcription and notes; retrying slides later will submit this frame batch again."
      : status === 429
        ? "Gemini slide classification is rate-limited or out of quota. StudySnap will continue with speech transcription and notes."
        : "Gemini slide classification is temporarily unavailable. StudySnap will continue with speech transcription and notes.";
    return fail(res, status, message);
  }

  let classified;
  try { classified = JSON.parse(String(responseText).replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim()); }
  catch { return fail(res, 502, "Gemini returned invalid slide-classification data. Retry this frame batch."); }
  if (!Array.isArray(classified?.frames) || classified.frames.length !== pending.length) {
    return fail(res, 502, "Gemini omitted slide-classification results. Retry this frame batch.");
  }
  const selected = [];
  for (const row of classified.frames) {
    if (!Number.isInteger(row?.index) || row.index < 0 || row.index >= pending.length || row.isSlide !== true || !Number.isFinite(row.confidence) || row.confidence < 0.65) continue;
    const { file, details } = pending[row.index];
    selected.push({ file, details });
  }
  const form = new FormData();
  for (const { file, details } of selected) form.append("frames", new Blob([file.buffer], { type: "image/jpeg" }), `frame-${details.index}.jpg`);
  form.set("frameMetadata", JSON.stringify(selected.map(({ details }) => details)));
  form.set("processedIndexes", JSON.stringify(pending.map(({ details }) => details.index)));
  form.set("stageMetric", JSON.stringify(metrics));
  const persist = await renderJson(`/${encodeURIComponent(jobId)}/frames`, { method: "POST", body: form });
  if (!persist.response.ok) return renderError(res, persist.response, persist.data, "The selected slides could not be saved.");
  return res.json({ ...persist.data, inputFrames: pending.length, model, durationMs: metrics.durationMs, sampledPeakRssMB: metrics.sampledPeakRssMB });
}));

app.post("/jobs/:jobId/transcription/:chunkIndex", express.raw({ type: ["audio/mpeg", "application/octet-stream"], limit: "3.75mb" }), asyncRoute(async (req, res) => {
  const jobId = req.params.jobId;
  const index = Number(req.params.chunkIndex);
  const offsetSeconds = Number(req.get("x-start-seconds"));
  if (!/^[0-9a-f-]{36}$/i.test(jobId) || !Number.isInteger(index) || index < 0 || index > 12 ||
      !Number.isFinite(offsetSeconds) || offsetSeconds < 0 || !Buffer.isBuffer(req.body) || !req.body.length) {
    return fail(res, 400, "Audio chunk metadata or data is invalid.");
  }
  if (req.body.length > MAX_FUNCTION_BODY_BYTES) return fail(res, 413, "Audio chunk exceeds the 3.75 MB serverless limit.");
  const { response: jobResponse, data: current } = await renderJson(`/${encodeURIComponent(jobId)}`);
  if (!jobResponse.ok) return renderError(res, jobResponse, current, "Could not resume transcription.");
  if ((current.job?.transcribedChunkIds || []).includes(index)) return res.json({ success: true, cached: true, chunkIndex: index });

  const { groqApiKey } = getEnv();
  if (!groqApiKey) return fail(res, 503, "Groq transcription is not configured.");
  const { value: result, metrics } = await measureStage("serverless_transcription", async () => {
    const form = new FormData();
    form.set("file", new Blob([req.body], { type: "audio/mpeg" }), `audio-${index}.mp3`);
    form.set("model", "whisper-large-v3");
    form.set("response_format", "verbose_json");
    form.append("timestamp_granularities[]", "word");
    form.set("temperature", "0");
    const response = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
      method: "POST",
      headers: { authorization: `Bearer ${groqApiKey}` },
      body: form,
      signal: AbortSignal.timeout(130_000),
    });
    if (!response.ok) throw Object.assign(new Error(`Groq transcription returned HTTP ${response.status}`), { status: response.status });
    return response.json();
  });
  const words = Array.isArray(result.words) ? result.words.map((word) => ({
    word: String(word.word || ""), start: Number(word.start || 0) + offsetSeconds, end: Number(word.end || 0) + offsetSeconds,
  })).filter((word) => word.word && word.end >= word.start) : [];
  const persisted = await renderJson(`/${encodeURIComponent(jobId)}/transcription/${index}`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ text: result.text || "", words, stageMetric: metrics }),
  });
  if (!persisted.response.ok) return renderError(res, persisted.response, persisted.data, "Transcription was received but could not be saved.");
  return res.json({ ...persisted.data, durationMs: metrics.durationMs, sampledPeakRssMB: metrics.sampledPeakRssMB });
}));

app.post("/jobs/:jobId/complete", asyncRoute(async (req, res) => {
  const jobId = req.params.jobId;
  if (!/^[0-9a-f-]{36}$/i.test(jobId)) return fail(res, 400, "Invalid study job id.");
  const { response: jobResponse, data: current } = await renderJson(`/${encodeURIComponent(jobId)}`);
  if (!jobResponse.ok) return renderError(res, jobResponse, current, "Could not finalize the study job.");
  const job = current.job;
  if (!job?.browserSlides?.length && !job?.transcript?.trim()) return fail(res, 422, "No slides or speech were found. Choose a video with presentation content or narration.");
  const warnings = [];
  const stageMetrics = [];
  if (!job.browserSlides?.length) warnings.push("No presentation slides were classified; the PDF is unavailable.");
  let finalNotes = "";
  if (job.transcript?.trim()) {
    try {
      const { value, metrics } = await measureStage("serverless_ai_notes", () => generateExtractiveNotes(job.transcript));
      finalNotes = value;
      stageMetrics.push(metrics);
    }
    catch { warnings.push("Study notes could not be generated. The transcript remains available."); }
  } else warnings.push("No speech was detected; notes are unavailable.");
  const finished = await renderJson(`/${encodeURIComponent(jobId)}/complete`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ finalNotes, warnings, stageMetrics }),
  });
  if (!finished.response.ok) return renderError(res, finished.response, finished.data, "Could not persist the completed study job.");
  return res.json(finished.data);
}));

app.post("/jobs/:jobId/fail", asyncRoute(async (req, res) => {
  const jobId = req.params.jobId;
  if (!/^[0-9a-f-]{36}$/i.test(jobId)) return fail(res, 400, "Invalid study job id.");
  const { response, data } = await renderJson(`/${encodeURIComponent(jobId)}/fail`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(req.body || {}),
  });
  if (!response.ok) return renderError(res, response, data, "Could not record the interrupted job.");
  return res.json(data);
}));

app.post("/youtube", asyncRoute(async (req, res) => {
  const { geminiApiKey } = getEnv();
  if (!geminiApiKey) return fail(res, 503, "Direct YouTube analysis is unavailable because Gemini is not configured.");
  let sourceUrl;
  try { sourceUrl = canonicalizeYouTubeUrl(req.body?.url); }
  catch { return fail(res, 400, "Enter a valid public YouTube video URL."); }
  const startedAt = Date.now();
  const created = await renderJson("", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ jobId: crypto.randomUUID(), durationSeconds: 0, sourceUrl, notesMode: "gemini_youtube", originalFileName: "YouTube video — Gemini analysis" }),
  });
  if (!created.response.ok) return renderError(res, created.response, created.data, "Could not create the YouTube analysis record.");
  if (created.data.cached) return res.json({ success: true, jobId: created.data.jobId, mode: "gemini_youtube", cached: true });
  try {
    const notes = await analyzePublicYouTubeVideo(sourceUrl);
    const completed = await renderJson(`/${encodeURIComponent(created.data.jobId)}/complete`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ finalNotes: notes, notesMode: "gemini_youtube", stageMetrics: [{ stage: "gemini_youtube_analysis", provider: "gemini", durationMs: Date.now() - startedAt, outcome: "success", at: new Date() }] }),
    });
    if (!completed.response.ok) return renderError(res, completed.response, completed.data, "Could not save Gemini's YouTube analysis.");
    return res.json({ success: true, jobId: created.data.jobId, mode: "gemini_youtube", cached: false });
  } catch (error) {
    const message = error?.status === 429 ? "Gemini's free video-analysis quota is busy or exhausted. Retry later." : "Gemini could not analyze this public video. Check that it is available and retry.";
    await renderJson(`/${encodeURIComponent(created.data.jobId)}/fail`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ error: message }) }).catch(() => {});
    const providerStatus = Number(error?.providerStatus || error?.status) || null;
    const timedOut = error?.name === "TimeoutError" || error?.name === "AbortError";
    const status = error?.status === 400 ? 400 : timedOut ? 504 : providerStatus === 429 ? 429 : providerStatus === 503 ? 503 : 502;
    console.warn("StudySnap upstream stage failed", JSON.stringify({ stage: "gemini_youtube_analysis", provider: "gemini", errorName: error?.name || "Error", providerStatus, durationMs: Date.now() - startedAt }));
    const publicMessage = timedOut
      ? "Gemini did not finish analyzing this YouTube video before the request deadline. No duplicate request was started; you can retry after checking provider availability."
      : providerStatus === 503
        ? "Gemini is temporarily unavailable. The source URL was not downloaded; retry after the provider recovers."
        : message;
    return fail(res, status, publicMessage);
  }
}));

app.post("/jobs/:jobId/flashcards", asyncRoute(async (req, res) => {
  const jobId = req.params.jobId;
  if (jobId === DEMO_JOB_ID) {
    return res.json({ jobId, isDemo: true, cached: true, provider: "sample", count: DEMO_FLASHCARDS.length, cards: DEMO_FLASHCARDS });
  }
  if (!/^[0-9a-f-]{36}$/i.test(jobId)) return fail(res, 400, "Invalid study job id.");
  const { response, data } = await renderJson(`/${encodeURIComponent(jobId)}`);
  if (!response.ok) return renderError(res, response, data, "Could not load study material for flashcards.");
  if (data.job?.flashcards?.length && req.query.refresh !== "true") {
    return res.json({ jobId, cached: true, provider: data.job.flashcardProvider, count: data.job.flashcards.length, cards: data.job.flashcards });
  }
  try {
    const { value: generated, metrics } = await measureStage("serverless_flashcards", () => generateFlashcards({ notes: data.job?.finalNotes || data.job?.notes || "", transcript: data.job?.transcript || "" }));
    const saved = await renderJson(`/${encodeURIComponent(jobId)}/flashcards`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ cards: generated.cards, provider: generated.provider, stageMetric: metrics }),
    });
    if (!saved.response.ok) return renderError(res, saved.response, saved.data, "Flashcards were generated but could not be saved.");
    return res.json({ jobId, cached: false, provider: generated.provider, count: generated.cards.length, cards: generated.cards, durationMs: metrics.durationMs, sampledPeakRssMB: metrics.sampledPeakRssMB });
  } catch (error) {
    return fail(res, error?.status === 429 ? 429 : 502, "Flashcards could not be generated right now. Your notes and transcript are still available.");
  }
}));

app.post("/jobs/:jobId/notes", asyncRoute(async (req, res) => {
  const jobId = req.params.jobId;
  if (!/^[0-9a-f-]{36}$/i.test(jobId)) return fail(res, 400, "Invalid study job id.");
  const { response: jobResponse, data } = await renderJson(`/${encodeURIComponent(jobId)}`);
  if (!jobResponse.ok) return renderError(res, jobResponse, data, "Could not load the saved transcript.");
  const job = data.job;
  const priorNotes = String(job?.finalNotes || job?.notes || "").trim();
  if (priorNotes && req.query.refresh !== "true") {
    return res.json({ jobId, cached: true, notesMode: job.notesMode || "extractive", warnings: job.warnings || [], notes: priorNotes });
  }
  if (!String(job?.transcript || "").trim()) return fail(res, 422, "This study job has no saved transcript to use for notes.");
  try {
    const { value: notes, metrics } = await measureStage("serverless_notes_regeneration", () => generateExtractiveNotes(job.transcript));
    if (!String(notes || "").trim()) return fail(res, 502, "Notes generation returned no usable source excerpts. Your saved transcript is still available.");
    const localFallback = notes.startsWith("## Verbatim Source Excerpts (local fallback)");
    const warnings = localFallback ? ["AI notes generation was unavailable; the displayed notes are verbatim transcript excerpts, not an AI-generated summary."] : [];
    const saved = await renderJson(`/${encodeURIComponent(jobId)}/notes`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ finalNotes: notes, notesMode: localFallback ? "verbatim_fallback" : "extractive", warnings, stageMetric: metrics }),
    });
    if (!saved.response.ok) return renderError(res, saved.response, saved.data, "Notes were generated but could not be saved. Your saved transcript is still available.");
    return res.json({ jobId, cached: false, notesMode: localFallback ? "verbatim_fallback" : "extractive", warnings, notes, durationMs: metrics.durationMs, sampledPeakRssMB: metrics.sampledPeakRssMB });
  } catch (error) {
    return fail(res, error?.status === 429 ? 429 : 502, "Notes could not be generated right now. Your saved transcript and existing study results are still available.");
  }
}));

app.put("/jobs/:jobId/captions", asyncRoute(async (req, res) => {
  if (!/^[0-9a-f-]{36}$/i.test(req.params.jobId)) return fail(res, 400, "Invalid study job id.");
  const { response, data } = await renderJson(`/${encodeURIComponent(req.params.jobId)}/captions`, {
    method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(req.body || {}), timeoutMs: 20_000,
  });
  if (!response.ok) return renderError(res, response, data, "Could not save caption edits.");
  return res.json(data);
}));

app.get("/jobs/:jobId/pdf", asyncRoute(async (req, res) => {
  if (!/^[0-9a-f-]{36}$/i.test(req.params.jobId)) return fail(res, 400, "Invalid study job id.");
  const response = await renderRequest(`/${encodeURIComponent(req.params.jobId)}/pdf`);
  if (!response.ok) {
    let data = {};
    try { data = await response.json(); } catch {}
    return renderError(res, response, data, "Slide PDF is unavailable.");
  }
  res.status(response.status);
  res.setHeader("content-type", response.headers.get("content-type") || "application/pdf");
  const disposition = response.headers.get("content-disposition");
  if (disposition) res.setHeader("content-disposition", disposition);
  res.setHeader("cache-control", "private, no-store");
  if (response.body) Readable.fromWeb(response.body).pipe(res);
  else res.end();
}));

app.delete("/jobs/:jobId", asyncRoute(async (req, res) => {
  if (!/^[0-9a-f-]{36}$/i.test(req.params.jobId)) return fail(res, 400, "Invalid study job id.");
  const { response, data } = await renderJson(`/${encodeURIComponent(req.params.jobId)}`, { method: "DELETE" });
  if (!response.ok) return renderError(res, response, data, "Could not delete the study job.");
  return res.json(data);
}));

app.use((error, req, res, _next) => {
  const timedOut = error?.name === "TimeoutError" || error?.name === "AbortError";
  const status = error?.code === "LIMIT_FILE_SIZE" ? 413 : timedOut ? 504 : Number.isInteger(error?.status) ? error.status : 500;
  if (error?.code === "LIMIT_FILE_SIZE") return res.status(413).json({ error: "A JPEG frame exceeded the 1.25 MB per-frame serverless limit." });
  if (status >= 500) console.error("Vercel StudySnap function failed", JSON.stringify({ route: req.path, method: req.method, stage: error?.stageMetrics?.stage || null, name: error?.name || "Error", code: error?.code || null, status, durationMs: error?.stageMetrics?.durationMs || null }));
  const message = timedOut
    ? "A downstream service timed out. Completed stages are retained; retrying this stage may call the provider again."
    : status >= 500
      ? "StudySnap could not finish this stage. Completed stages are retained; retry when the service is available."
      : String(error.message || "Invalid request").slice(0, 240);
  return res.status(status).json({ error: message, ...(status === 504 ? { retryable: true } : {}) });
});

export default app;
