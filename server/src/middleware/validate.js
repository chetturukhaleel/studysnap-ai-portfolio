const SAFE_ID_RE = /^[A-Za-z0-9_-]{6,64}$/;

export function isValidJobId(id) {
  return typeof id === "string" && SAFE_ID_RE.test(id);
}

export function requireValidJobId(paramName = "jobId") {
  return (req, res, next) => {
    const value = req.params[paramName] ?? req.body?.[paramName];
    if (!isValidJobId(value)) {
      return res.status(400).json({ error: `Invalid ${paramName} format` });
    }
    return next();
  };
}

/**
 * Simple in-memory fixed-window rate limiter (per IP + bucket) with zero extra dependencies.
 */
export function createRateLimiter({ windowMs = 60_000, max = 20, message = "Too many requests, please try again shortly." } = {}) {
  const hits = new Map();

  // Periodic cleanup to avoid unbounded memory growth
  const timer = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of hits) {
      if (now >= entry.resetAt) hits.delete(key);
    }
  }, windowMs);
  if (typeof timer.unref === "function") timer.unref();

  return (req, res, next) => {
    const key = req.ip || req.socket?.remoteAddress || "unknown";
    const now = Date.now();
    let entry = hits.get(key);
    if (!entry || now >= entry.resetAt) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(key, entry);
    }
    entry.count += 1;
    if (entry.count > max) {
      const retryAfter = Math.ceil((entry.resetAt - now) / 1000);
      res.set("Retry-After", String(retryAfter));
      return res.status(429).json({ error: message });
    }
    return next();
  };
}
