import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Stable server root independent of process.cwd()
export const SERVER_ROOT = path.resolve(__dirname, "../..");

function parsePositiveInt(value, fallback) {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export function getEnv() {
  const nodeEnv = process.env.NODE_ENV || "development";
  const isProduction = nodeEnv === "production" || Boolean(process.env.RENDER);
  const isVercel = process.env.VERCEL === "1";

  const rawOrigins =
    process.env.CORS_ORIGINS ||
    "http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173,http://127.0.0.1:4173";

  const corsOrigins = rawOrigins
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);
  const allowedHosts = (process.env.ALLOWED_HOSTS || "localhost,127.0.0.1,[::1]")
    .split(",").map((host) => host.trim().toLowerCase()).filter(Boolean);
  if (process.env.RENDER_EXTERNAL_HOSTNAME) {
    allowedHosts.push(process.env.RENDER_EXTERNAL_HOSTNAME.trim().toLowerCase());
  }

  const rawUploadDir = isVercel
    ? "/tmp/studysnap-uploads"
    : process.env.UPLOAD_DIR || "src/uploads";
  const requestedSlideProvider = process.env.SLIDE_CLASSIFIER_PROVIDER || (isProduction ? "gemini" : "clip");
  // The q8 local CLIP worker measured 825 MB RSS on the real 60-second fixture,
  // above Render Free's 512 MB cap. Production requires an explicit opt-in for
  // that known-heavy provider; Gemini remains the safe production default.
  const slideClassifierProvider = isProduction && requestedSlideProvider === "clip" &&
    process.env.ALLOW_HIGH_MEMORY_CLIP !== "true" ? "gemini" : requestedSlideProvider;

  const uploadDir = path.isAbsolute(rawUploadDir)
    ? path.resolve(rawUploadDir)
    : path.resolve(SERVER_ROOT, rawUploadDir);

  return {
    nodeEnv,
    isProduction,
    isVercel,
    host: isProduction ? "0.0.0.0" : (process.env.HOST || "127.0.0.1"),
    port: parsePositiveInt(process.env.PORT, 3001),
    appAccessUser: process.env.APP_ACCESS_USER || "",
    appAccessPassword: process.env.APP_ACCESS_PASSWORD || "",
    clientDistDir: path.resolve(process.env.CLIENT_DIST_DIR || path.join(SERVER_ROOT, "../client/dist")),
    mongoUri: process.env.MONGODB_URI || "",
    groqApiKey: process.env.GROQ_API_KEY || "",
    geminiApiKey: process.env.GEMINI_API_KEY || "",
    groqNotesModel: process.env.GROQ_NOTES_MODEL || "openai/gpt-oss-20b",
    groqFlashcardsFallbackModel: process.env.GROQ_FLASHCARDS_FALLBACK_MODEL || "openai/gpt-oss-120b",
    geminiFlashcardsModel: process.env.GEMINI_FLASHCARDS_MODEL || "gemini-flash-latest",
    geminiSlideModel: process.env.GEMINI_SLIDE_MODEL || "gemini-3.8-flash",
    geminiYouTubeModel: process.env.GEMINI_YOUTUBE_MODEL || "gemini-helium",
    geminiYouTubeTimeoutMs: Math.min(parsePositiveInt(process.env.GEMINI_YOUTUBE_TIMEOUT_MS, 90_000), 180_000),
    slideClassifierProvider,
    geminiSlideBatchSize: Math.min(parsePositiveInt(process.env.GEMINI_SLIDE_BATCH_SIZE, 12), 12),
    geminiSlideTimeoutMs: Math.min(parsePositiveInt(process.env.GEMINI_SLIDE_TIMEOUT_MS, 30_000), 60_000),
    corsOrigins,
    allowedHosts,
    uploadDir,
    maxVideoSizeBytes: parsePositiveInt(process.env.MAX_VIDEO_SIZE_MB, 500) * 1024 * 1024,
    groqDirectMediaMaxBytes: process.env.GROQ_DIRECT_MEDIA_MAX_MB === undefined
      ? 0
      : Math.min(Math.max(Number.parseInt(process.env.GROQ_DIRECT_MEDIA_MAX_MB, 10) || 0, 0), 24) * 1024 * 1024,
    maxImageSizeBytes: parsePositiveInt(process.env.MAX_IMAGE_SIZE_MB, 20) * 1024 * 1024,
    maxSlideCandidates: Math.min(parsePositiveInt(process.env.MAX_SLIDE_CANDIDATES, 150), 300),
    clipClassificationTimeoutMs: Math.min(parsePositiveInt(process.env.CLIP_CLASSIFICATION_TIMEOUT_MS, 300_000), 600_000),
  };
}
