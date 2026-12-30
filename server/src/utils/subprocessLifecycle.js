import { subprocessGate } from "./subprocessGate.js";

const active = new Set();
let stopping = false;

export function trackSubprocess(stop) {
  let resolve;
  const done = new Promise((finish) => { resolve = finish; });
  const operation = { stop, done };
  active.add(operation);
  if (stopping) queueMicrotask(() => {
    if (active.has(operation)) {
      try { operation.stop(); } catch { /* Already exited. */ }
    }
  });
  return () => { active.delete(operation); resolve(); };
}

export async function stopSubprocesses() {
  stopping = true;
  subprocessGate.close();
  while (active.size) {
    const operations = [...active];
    for (const operation of operations) {
      try { operation.stop(); } catch { /* Already exited. */ }
    }
    await Promise.allSettled(operations.map((operation) => operation.done));
  }
}
