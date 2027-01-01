import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

const PREFIX = "/api/public/guest";
const MAX_FUNCTION_BODY_BYTES = 4_300_000;

export const config = { api: { bodyParser: false } };
export const maxDuration = 300;

function guestBridgeOrigin(raw) {
  try {
    const parsed = new URL(String(raw || ""));
    if (parsed.protocol !== "https:" || !parsed.hostname.endsWith(".onrender.com") || parsed.username || parsed.password || parsed.pathname !== "/" || parsed.search || parsed.hash) return null;
    return parsed.origin;
  } catch { return null; }
}

function sendJson(res, status, message, code = "request_error") {
  res.statusCode = status;
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.setHeader("cache-control", "private, no-store");
  res.setHeader("x-content-type-options", "nosniff");
  res.end(JSON.stringify({ error: message, code, retryable: code === "upstream_unavailable" }));
}

export default async function publicGuestGateway(req, res) {
  const origin = guestBridgeOrigin(process.env.GUEST_BRIDGE_ORIGIN);
  const token = String(process.env.GUEST_BRIDGE_TOKEN || "");
  if (!origin || token.length < 32) return sendJson(res, 503, "Public guest processing is not configured. The bundled sample remains available.", "configuration_error");

  let incoming;
  try { incoming = new URL(String(req.url || ""), "https://studysnap.invalid"); }
  catch { return sendJson(res, 400, "The public guest request path is invalid."); }
  // Vercel's plain /api filesystem routes do not reliably route nested dynamic
  // segments. Production rewrites /api/public/guest/* to /api/public-guest and
  // provides the captured suffix in ?path=. Keep the direct path form for local
  // unit tests and compatible runtimes.
  let guestPath = incoming.pathname;
  if (guestPath === "/api/public-guest") {
    const capturedPath = String(req.query?.path || "");
    if (!capturedPath || capturedPath.includes("\\") || /[\r\n\0]/.test(capturedPath)) return sendJson(res, 400, "The public guest request path is invalid.");
    const suffix = capturedPath.startsWith("/") ? capturedPath : `/${capturedPath}`;
    try { guestPath = new URL(`${PREFIX}${suffix}`, "https://studysnap.invalid").pathname; }
    catch { return sendJson(res, 400, "The public guest request path is invalid."); }
    if (!(guestPath.startsWith(`${PREFIX}/`))) return sendJson(res, 400, "The public guest request path is invalid.");
  }
  if (!(guestPath === PREFIX || guestPath.startsWith(`${PREFIX}/`))) return sendJson(res, 404, "Public guest route not found.");
  const forwardedQuery = new URLSearchParams(incoming.searchParams);
  forwardedQuery.delete("path");
  const suffixQuery = forwardedQuery.size ? `?${forwardedQuery.toString()}` : "";

  const declaredLength = Number(req.headers?.["content-length"] || 0);
  if (Number.isFinite(declaredLength) && declaredLength > MAX_FUNCTION_BODY_BYTES) return sendJson(res, 413, "This public request exceeds the bounded gateway size.");

  const headers = new Headers({ "x-studysnap-guest-bridge": token });
  for (const name of ["accept", "content-type", "content-length", "cookie", "origin", "sec-fetch-site", "idempotency-key", "x-start-seconds"]) {
    const value = req.headers?.[name];
    if (typeof value === "string" && value.length <= 4096) headers.set(name, value);
  }
  const method = String(req.method || "GET").toUpperCase();
  const readiness = guestPath === `${PREFIX}/ready`;
  if (readiness && method !== "GET") return sendJson(res, 405, "Method not allowed.");
  const hasBody = !["GET", "HEAD"].includes(method);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(new Error("Guest bridge deadline exceeded")), 290_000);
  timeout.unref?.();
  res.on("close", () => { if (!res.writableEnded) controller.abort(new Error("Guest request disconnected")); });

  try {
    const upstream = await fetch(`${origin}${readiness ? "/health" : guestPath}${readiness ? "" : suffixQuery}`, {
      method,
      headers,
      ...(hasBody ? { body: Readable.toWeb(req), duplex: "half" } : {}),
      signal: controller.signal,
      redirect: "manual",
    });
    if (readiness) {
      let health;
      try { health = await upstream.json(); } catch { /* Invalid health response is not ready. */ }
      if (!upstream.ok || health?.ok !== true) return sendJson(res, 503, "Public guest service is temporarily unavailable.", "upstream_unavailable");
      res.statusCode = 200;
      res.setHeader("content-type", "application/json; charset=utf-8");
      res.setHeader("cache-control", "private, no-store");
      res.setHeader("x-content-type-options", "nosniff");
      return res.end(JSON.stringify({ ok: true }));
    }
    const upstreamContentType = upstream.headers.get("content-type") || "";
    // Render may return an infrastructure-branded HTML page during a free-tier
    // wake or restart. Never forward that page to the guest UI; keep failures
    // actionable and avoid exposing upstream markup or diagnostics.
    if (upstream.status >= 500 && !upstreamContentType.toLowerCase().includes("application/json")) {
      await upstream.body?.cancel().catch(() => {});
      return sendJson(res, 503, "Public guest service is temporarily unavailable. The sample remains available; retry later.", "upstream_unavailable");
    }
    res.statusCode = upstream.status;
    for (const name of ["content-type", "cache-control", "retry-after", "vary", "content-disposition"]) {
      const value = upstream.headers.get(name);
      if (value) res.setHeader(name, value);
    }
    const cookies = typeof upstream.headers.getSetCookie === "function" ? upstream.headers.getSetCookie() : [];
    if (cookies.length) res.setHeader("set-cookie", cookies);
    res.setHeader("x-content-type-options", "nosniff");
    if (!upstream.body) return res.end();
    await pipeline(Readable.fromWeb(upstream.body), res);
  } catch (error) {
    if (!res.headersSent) sendJson(res, 503, "Public guest service is temporarily unavailable. The sample remains available; retry later.", "upstream_unavailable");
    else if (!res.writableEnded) res.destroy(error);
  } finally {
    clearTimeout(timeout);
  }
}
