import { spawn } from "node:child_process";
import { subprocessGate } from "./subprocessGate.js";
import { trackSubprocess } from "./subprocessLifecycle.js";
import { childEnvironment } from "./childEnvironment.js";

export function runSubprocess(binary, args, { timeoutMs = 10 * 60_000, captureStdout = false } = {}) {
  return subprocessGate.run(() => new Promise((resolve, reject) => {
    const grouped = process.platform !== "win32";
    const child = spawn(binary, args, { detached: grouped, stdio: ["ignore", captureStdout ? "pipe" : "ignore", "pipe"], env: childEnvironment() });
    let stderr = "";
    let stdout = "";
    let failure;
    child.stderr.on("data", (chunk) => { stderr = (stderr + chunk.toString()).slice(-16_384); });
    const kill = (error) => {
      failure ||= error;
      try {
        if (grouped && child.pid) process.kill(-child.pid, "SIGKILL");
        else child.kill("SIGKILL");
      } catch { child.kill("SIGKILL"); }
    };
    if (child.stdout) child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
      if (stdout.length > 5 * 1024 * 1024) kill(new Error("External media process output limit exceeded"));
    });
    const untrack = trackSubprocess(() => kill(new Error("External media process was interrupted")));
    const timer = setTimeout(() => kill(new Error("External media process timed out")), timeoutMs);
    child.once("error", (error) => { failure ||= error; });
    child.once("close", (code) => {
      clearTimeout(timer);
      untrack();
      if (failure) reject(failure);
      else if (code !== 0) {
        const error = new Error("External media process failed");
        error.stderr = stderr;
        reject(error);
      } else resolve({ stdout, stderr });
    });
  }));
}
