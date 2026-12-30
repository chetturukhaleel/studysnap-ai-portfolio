import fs from "fs";
import path from "path";
import { getEnv } from "../config/env.js";

const { uploadDir } = getEnv();

export const UPLOAD_DIR = uploadDir;
export const FRAMES_DIR = path.join(UPLOAD_DIR, "frames");
export const SLIDES_DIR = path.join(UPLOAD_DIR, "slides");
export const PROCESSED_DIR = path.join(UPLOAD_DIR, "processed");

export function ensureStorageDirs() {
  for (const dir of [UPLOAD_DIR, FRAMES_DIR, SLIDES_DIR, PROCESSED_DIR]) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }
  return UPLOAD_DIR;
}

// Backwards-compatible alias
export const ensureUploadDir = ensureStorageDirs;

/**
 * Resolves a user/DB supplied path and verifies it stays strictly inside baseDir.
 * Throws an error with status 400 if path traversal is attempted.
 */
export function resolveWithinDir(baseDir, candidatePath) {
  if (typeof candidatePath !== "string" || !candidatePath.trim()) {
    const err = new Error("Invalid file path");
    err.status = 400;
    throw err;
  }

  const normalizedBase = path.resolve(baseDir);
  let resolved;

  if (path.isAbsolute(candidatePath)) {
    resolved = path.resolve(candidatePath);
  } else {
    const cleaned = candidatePath.replace(/\\/g, "/").replace(/^(src\/)?uploads\/?/, "");
    resolved = path.resolve(normalizedBase, cleaned);
  }

  const baseWithSep = normalizedBase.endsWith(path.sep)
    ? normalizedBase
    : normalizedBase + path.sep;

  if (resolved !== normalizedBase && !resolved.startsWith(baseWithSep)) {
    const err = new Error("Access denied: path outside allowed storage directory");
    err.status = 403;
    throw err;
  }

  return resolved;
}

/**
 * Converts an absolute path inside UPLOAD_DIR to a public /uploads/... URL path.
 */
export function toPublicUploadUrl(fsPath) {
  if (!fsPath) return null;
  const rel = path.relative(UPLOAD_DIR, path.resolve(fsPath));
  if (rel.startsWith("..") || path.isAbsolute(rel)) {
    // Fallback for legacy stored paths
    const normalized = String(fsPath).replace(/\\/g, "/");
    const idx = normalized.indexOf("/uploads/");
    return idx !== -1 ? normalized.slice(idx) : null;
  }
  return "/uploads/" + rel.split(path.sep).join("/");
}
