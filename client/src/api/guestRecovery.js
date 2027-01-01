// Retry readiness and the secure handshake only; never retry jobs or AI calls.
export async function recoverGuestSession(startSession, { signal, checkReady = async () => {}, windowMs = 180_000, now = Date.now, delay = wait } = {}) {
  const deadline = now() + windowMs;
  const controller = new AbortController();
  const timeoutError = () => Object.assign(new Error("AI services are taking longer than expected. Please try again."), { code: "recovery_timeout" });
  const timer = setTimeout(() => controller.abort(timeoutError()), windowMs);
  const onAbort = () => controller.abort(new DOMException("Recovery canceled", "AbortError"));
  if (signal?.aborted) onAbort();
  else signal?.addEventListener("abort", onAbort, { once: true });
  let attempt = 0;
  try {
    while (attempt < 40) {
      if (controller.signal.aborted) throw controller.signal.reason;
      if (now() >= deadline) throw timeoutError();
      try {
        await abortable(checkReady(controller.signal), controller.signal);
        if (controller.signal.aborted) throw controller.signal.reason;
        const result = await abortable(startSession(controller.signal), controller.signal);
        if (now() >= deadline) throw timeoutError();
        return result;
      } catch (error) {
        if (controller.signal.aborted) throw controller.signal.reason;
        if (error?.code === "recovery_timeout" || error?.name === "AbortError") throw error;
        const temporary = error?.name === "TimeoutError" || error instanceof TypeError ||
          error?.data?.code === "upstream_unavailable" || [502, 504].includes(error?.status);
        if (!temporary) throw error;
        const remaining = deadline - now();
        if (remaining <= 0) throw timeoutError();
        await abortable(delay(Math.min(1000 * 2 ** Math.min(attempt++, 3), remaining), controller.signal), controller.signal);
      }
    }
    throw timeoutError();
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}

function abortable(promise, signal) {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(signal.reason || new DOMException("Recovery canceled", "AbortError"));
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(signal.reason || new DOMException("Recovery canceled", "AbortError"));
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort));
  });
}

function wait(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason || new DOMException("Recovery canceled", "AbortError"));
    const timer = setTimeout(() => { signal?.removeEventListener("abort", onAbort); resolve(); }, ms);
    const onAbort = () => { clearTimeout(timer); reject(signal.reason || new DOMException("Recovery canceled", "AbortError")); };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}
