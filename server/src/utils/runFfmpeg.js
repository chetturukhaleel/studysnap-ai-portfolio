import { subprocessGate } from "./subprocessGate.js";
import { trackSubprocess } from "./subprocessLifecycle.js";
import { childEnvironment } from "./childEnvironment.js";

// fluent-ffmpeg does not expose spawn env publicly. Wrap its per-command
// spawn hook so capability probes and encoding do not inherit API secrets.
export function restrictFfmpegEnvironment(command) {
  const original = command._spawnFfmpeg;
  if (typeof original !== "function") throw new Error("Unsupported FFmpeg command implementation");
  command._spawnFfmpeg = function (args, options, ...callbacks) {
    if (typeof options === "function") return original.call(this, args, { env: childEnvironment() }, options, ...callbacks);
    return original.call(this, args, { ...options, env: childEnvironment() }, ...callbacks);
  };
  return command;
}

// Hold the slot until FFmpeg actually exits, including after a timeout kill.
export function runFfmpeg(command, { timeoutMs = 10 * 60_000 } = {}) {
  restrictFfmpegEnvironment(command);
  return subprocessGate.run(() => new Promise((resolve, reject) => {
    let timedOut = false;
    let stopped = false;
    let settled = false;
    let timer;
    const untrack = trackSubprocess(() => { stopped = true; command.kill("SIGKILL"); });
    const finish = (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      untrack();
      if (timedOut) reject(new Error("Media processing timed out"));
      else if (stopped) reject(new Error("Media processing was interrupted"));
      else if (error) reject(error);
      else resolve();
    };
    command.once("end", () => finish());
    command.once("error", (error) => finish(error));
    command.once("start", () => { if (timedOut || stopped) command.kill("SIGKILL"); });
    timer = setTimeout(() => {
      timedOut = true;
      command.kill("SIGKILL");
    }, timeoutMs);
    try { command.run(); } catch (error) { finish(error); }
  }));
}
