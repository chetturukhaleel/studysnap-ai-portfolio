// Only the secure session handshake is retried. Never pass a job or AI request here.
export async function recoverGuestSession(startSession, { signal, windowMs = 90_000, now = Date.now, delay = wait } = {}) {
  const deadline = now() + windowMs;
  let attempt = 0;
  while (true) {
    if (signal?.aborted) throw new DOMException("Recovery canceled", "AbortError");
    try {
      return await abortable(startSession(), signal);
    } catch (error) {
      if (signal?.aborted) throw new DOMException("Recovery canceled", "AbortError");
      if (error?.name === "AbortError") throw error;
      const temporary = error?.name === "TimeoutError" || error instanceof TypeError ||
        error?.data?.code === "upstream_unavailable" || [502, 504].includes(error?.status);
      if (!temporary) throw error;
      const remaining = deadline - now();
      if (remaining <= 0) throw Object.assign(new Error("AI services are taking longer than expected. Please try again."), { code: "recovery_timeout" });
      await delay(Math.min(1000 * 2 ** Math.min(attempt++, 3), remaining), signal);
      if (now() >= deadline) throw Object.assign(new Error("AI services are taking longer than expected. Please try again."), { code: "recovery_timeout" });
    }
  }
}

function abortable(promise, signal) {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(new DOMException("Recovery canceled", "AbortError"));
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(new DOMException("Recovery canceled", "AbortError"));
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort));
  });
}

function wait(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException("Recovery canceled", "AbortError"));
    const timer = setTimeout(() => { signal?.removeEventListener("abort", onAbort); resolve(); }, ms);
    const onAbort = () => { clearTimeout(timer); reject(new DOMException("Recovery canceled", "AbortError")); };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}
