import { fork } from "node:child_process";
import { subprocessGate } from "../utils/subprocessGate.js";
import { trackSubprocess } from "../utils/subprocessLifecycle.js";
import { childEnvironment } from "../utils/childEnvironment.js";
import { getEnv } from "../config/env.js";

// Separate process keeps ML initialization and its native libraries out of the API.
export function classifySlides(framesDir, options, timeoutMs = getEnv().clipClassificationTimeoutMs, onProgress = () => {}) {
  return subprocessGate.run(() => new Promise((resolve, reject) => {
    const worker = fork(new URL("../workers/slideClassifierWorker.js", import.meta.url), [], {
      stdio: ["ignore", "ignore", "ignore", "ipc"],
      // Do not inherit -e/--eval, --test, or loader flags from the parent.
      execArgv: [],
      env: childEnvironment(),
    });
    let outcome;
    const stop = (error, frames) => {
      if (outcome) return;
      outcome = { error, frames };
      worker.kill("SIGKILL");
    };
    const untrack = trackSubprocess(() => stop(new Error("Slide classification was interrupted")));
    const timer = setTimeout(() => stop(new Error("Slide classification timed out")), timeoutMs);
    worker.once("message", (message) => {
      if (message.type === "progress") {
        onProgress(message.progress);
        return;
      }
      if (message.error) stop(new Error(message.error));
      else {
        if (message.stats) {
          console.info("Slide classifier completed", JSON.stringify(message.stats));
        }
        stop(null, message.frames);
      }
    });
    worker.once("error", (error) => { outcome ||= { error }; });
    worker.once("close", (code) => {
      clearTimeout(timer);
      untrack();
      if (!outcome) outcome = { error: new Error(`Slide classifier stopped unexpectedly (${code})`) };
      if (outcome.error) reject(outcome.error);
      else resolve(outcome.frames);
    });
    worker.send({ framesDir, options });
  }));
}
