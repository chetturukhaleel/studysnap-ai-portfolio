import multer from "multer";
import path from "path";
import crypto from "crypto";
import { getEnv } from "../config/env.js";
import { UPLOAD_DIR, ensureStorageDirs } from "../utils/storage.js";

const VIDEO_EXTS = new Set([".mp4", ".mov", ".mkv", ".webm", ".m4v", ".avi"]);
const IMAGE_EXTS = new Set([".jpg", ".jpeg", ".png", ".webp"]);

function makeStorage(allowedExts) {
  return multer.diskStorage({
    destination: (_req, _file, cb) => {
      ensureStorageDirs();
      cb(null, UPLOAD_DIR);
    },
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname || "").toLowerCase();
      const safeExt = allowedExts.has(ext) ? ext : "";
      cb(null, `${Date.now()}-${crypto.randomUUID()}${safeExt}`);
    },
  });
}

function makeFileFilter(mimePrefix, allowedExts, label) {
  return (_req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    const mimeOk = typeof file.mimetype === "string" && file.mimetype.startsWith(mimePrefix);
    const extOk = allowedExts.has(ext);
    if (mimeOk && extOk) {
      cb(null, true);
    } else {
      const err = new Error(`Invalid ${label} file type. Allowed extensions: ${[...allowedExts].join(", ")}`);
      err.status = 400;
      cb(err);
    }
  };
}

const { maxVideoSizeBytes, maxImageSizeBytes } = getEnv();

export const videoUpload = multer({
  storage: makeStorage(VIDEO_EXTS),
  limits: { fileSize: maxVideoSizeBytes },
  fileFilter: makeFileFilter("video/", VIDEO_EXTS, "video"),
});

export const imageUpload = multer({
  storage: makeStorage(IMAGE_EXTS),
  limits: { fileSize: maxImageSizeBytes },
  fileFilter: makeFileFilter("image/", IMAGE_EXTS, "image"),
});

const browserMediaStorage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    ensureStorageDirs();
    cb(null, UPLOAD_DIR);
  },
  filename: (_req, file, cb) => {
    cb(null, `${Date.now()}-${crypto.randomUUID()}${file.fieldname === "frames" ? ".jpg" : ".mp3"}`);
  },
});

export const browserMediaUpload = multer({
  storage: browserMediaStorage,
  limits: { files: 121, fileSize: 24 * 1024 * 1024, fields: 4, fieldSize: 64 * 1024 },
  fileFilter: (_req, file, cb) => {
    const validFrame = file.fieldname === "frames" && file.mimetype === "image/jpeg";
    const validAudio = file.fieldname === "audio" && file.mimetype === "audio/mpeg";
    if (validFrame || validAudio) return cb(null, true);
    const error = new Error("Browser processing accepts JPEG frames and MP3 audio only.");
    error.status = 400;
    return cb(error);
  },
});
