import express from "express";
import cors from "cors";
import fs from "node:fs";
import path from "node:path";
import { getEnv } from "./config/env.js";
import { UPLOAD_DIR, SLIDES_DIR } from "./utils/storage.js";
import { isDbConnected } from "./utils/db.js";
import { checkLibassSupport } from "./services/export.service.js";
import { deploymentCommit } from "./utils/deploymentVersion.js";
import { notFoundHandler, errorHandler } from "./middleware/errorHandler.js";
import { assertAccessProtectionConfigured, createBasicAuthMiddleware } from "./middleware/basicAuth.js";

import processRouter from "./routes/process.routes.js";
import slideRoutes from "./routes/slide.route.js";
import flashcardRoutes from "./routes/flashcard.route.js";
import upscaleRoutes from "./routes/upscale.routes.js";
import jobsRoutes from "./routes/jobs.routes.js";

const app = express();
const env = getEnv();
const { corsOrigins, allowedHosts, groqApiKey, geminiApiKey, clientDistDir } = env;
const apiAccessProtected = assertAccessProtectionConfigured(env);
const clientIndexPath = path.join(clientDistDir, "index.html");
if (env.isProduction && !fs.existsSync(clientIndexPath)) {
  throw new Error("Production client bundle is missing; build client/dist before starting the API");
}
if (apiAccessProtected && corsOrigins.includes("*")) {
  throw new Error("Protected production access requires explicit CORS_ORIGINS; wildcard origins are not allowed");
}

app.disable("x-powered-by");
if (env.isProduction) app.set("trust proxy", 1);

// Reject DNS-rebinding hosts and cross-site browser mutations. CORS alone
// only controls whether browser JavaScript can read the response.
app.use((req, res, next) => {
  const rawHost = req.get("host") || "";
  let parsedHost;
  try {
    if (/[\/@\\\s]/.test(rawHost)) throw new Error("invalid host");
    parsedHost = new URL(`http://${rawHost}`);
  } catch {
    return res.status(403).json({ error: "Host is not allowed" });
  }
  if (!allowedHosts.includes(parsedHost.hostname.toLowerCase())) {
    return res.status(403).json({ error: "Host is not allowed" });
  }
  const origin = req.get("origin");
  if (origin && !["GET", "HEAD", "OPTIONS"].includes(req.method) &&
      !corsOrigins.includes(origin) && origin !== `${req.protocol}://${rawHost}`) {
    return res.status(403).json({ error: "Origin is not allowed" });
  }
  return next();
});

// Minimal security headers (zero extra dependency)
app.use((_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  next();
});

// Env-driven CORS
app.use(
  cors({
    origin(origin, callback) {
      if (!origin || corsOrigins.includes(origin) || corsOrigins.includes("*")) {
        return callback(null, true);
      }
      return callback(null, false);
    },
    credentials: apiAccessProtected,
  })
);

// A non-loopback listener is never exposed without the single-user shared Basic Auth gate.
if (apiAccessProtected) {
  const requireBasicAuth = createBasicAuthMiddleware(env.appAccessUser, env.appAccessPassword);
  app.use((req, res, next) => {
    if (req.path === "/health" && ["GET", "HEAD"].includes(req.method)) return next();
    return requireBasicAuth(req, res, next);
  });
}

app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true, limit: "10mb" }));

// Keep the API root response in local Vite development; production serves React at `/`.
if (!env.isProduction) {
  app.get("/", (_req, res) => {
    res.json({
      name: "StudySnap API",
      status: "ok",
      endpoints: [
        "/health",
        "/api/jobs",
        "/api/process",
        "/api/slides",
        "/api/flashcards",
        "/api/upscale",
      ],
    });
  });
}

// Health & capabilities
app.get("/health", async (_req, res) => {
  const commit = deploymentCommit();
  if (apiAccessProtected) {
    if (!isDbConnected()) return res.status(503).json({ ok: false });
    return res.json({ ok: true, ...(commit ? { version: commit } : {}) });
  }
  const libass = await checkLibassSupport();
  res.json({
    ok: true,
    ...(commit ? { version: commit } : {}),
    now: new Date().toISOString(),
    dbConnected: isDbConnected(),
    capabilities: {
      groqKeyConfigured: Boolean(groqApiKey),
      geminiKeyConfigured: Boolean(geminiApiKey),
      burnedCaptionsExport: libass,
      subtitleExport: true,
      demoMode: true,
    },
  });
});

// Static media assets
app.use("/uploads", express.static(UPLOAD_DIR, { dotfiles: "deny", index: false }));
app.use("/slides", express.static(SLIDES_DIR, { dotfiles: "deny", index: false }));

// Optional deployment profile for a dedicated Vercel persistence bridge. It
// keeps the same API schema/auth/database code but rejects endpoints that
// launch FFmpeg, yt-dlp, CLIP, upscaling, or burned-video export. The existing
// Render service leaves this unset and retains its current feature set.
if (process.env.STUDYSNAP_PERSISTENCE_ONLY === "true") {
  const rejectHeavyMedia = (_req, res) => res.status(503).json({
    error: "This Render preview handles persistence only. Use the browser-first Vercel workflow for media processing.",
  });
  for (const route of [
    "/api/process/file",
    "/api/process/upload",
    "/api/process/url",
    "/api/process/browser",
    "/api/process/export/start",
    "/api/slides",
    "/api/upscale",
  ]) app.use(route, rejectHeavyMedia);
}

// API Routes
app.use("/api/jobs", jobsRoutes);
app.use("/api/slides", slideRoutes);
app.use("/api/process", processRouter);
app.use("/api/flashcards", flashcardRoutes);
app.use("/api/upscale", upscaleRoutes);

if (env.isProduction) {
  app.use(express.static(clientDistDir, {
    dotfiles: "deny",
    index: false,
    setHeaders(res, filePath) {
      const relative = path.relative(clientDistDir, filePath).split(path.sep).join("/");
      const filename = path.basename(relative);
      if (relative.startsWith("assets/") && /-[A-Za-z0-9_-]{8,}\.[A-Za-z0-9]+$/.test(filename)) {
        res.setHeader("Cache-Control", "private, max-age=31536000, immutable");
      } else {
        res.setHeader("Cache-Control", "no-cache");
      }
    },
  }));
  app.use((req, res, next) => {
    if (!["GET", "HEAD"].includes(req.method)) return next();
    if (["/health", "/api", "/uploads", "/slides"].some((prefix) =>
      req.path === prefix || req.path.startsWith(`${prefix}/`))) return next();
    res.set("Cache-Control", "no-cache");
    return res.sendFile(clientIndexPath, (error) => {
      if (error) next(error);
    });
  });
}

// 404 & centralized error handling
app.use(notFoundHandler);
app.use(errorHandler);

export default app;
