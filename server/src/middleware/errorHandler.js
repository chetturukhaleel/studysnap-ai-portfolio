import multer from "multer";
import { getEnv } from "../config/env.js";

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function notFoundHandler(req, res) {
  res.status(404).json({ error: `Route not found: ${req.method} ${req.path}` });
}

export function errorHandler(err, _req, res, _next) {
  const { isProduction } = getEnv();

  if (err instanceof multer.MulterError) {
    const status = err.code === "LIMIT_FILE_SIZE" ? 413 : 400;
    return res.status(status).json({ error: `Upload error: ${err.message}` });
  }

  const status = err.status || err.statusCode || 500;
  const message =
    status >= 500 && isProduction
      ? "Internal server error"
      : err.message || "Unexpected error";

  if (status >= 500) {
    console.error("[Server Error]", err);
  }

  return res.status(status).json({ error: message });
}
