const RENDER_HEALTH = "https://studysnap-public-guest-api.onrender.com/health";
let started = false;

// The opaque response is intentionally ignored: only the same-origin check proves readiness.
export function wakeGuestBackend() {
  if (started) return;
  started = true;
  try {
    Promise.resolve(fetch(RENDER_HEALTH, {
      method: "GET", mode: "no-cors", credentials: "omit", cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    })).catch(() => {});
  } catch { /* The authoritative same-origin check still runs. */ }
}
