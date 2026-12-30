import test from "node:test";
import assert from "node:assert/strict";
import { childEnvironment } from "../src/utils/childEnvironment.js";
import { runSubprocess } from "../src/utils/runSubprocess.js";
import { restrictFfmpegEnvironment } from "../src/utils/runFfmpeg.js";

test("media children receive essential paths but not provider or database secrets", async () => {
  const env = childEnvironment({ PATH: "/bin", HOME: "/tmp", GROQ_API_KEY: "secret", MONGODB_URI: "secret" });
  assert.deepEqual(env, { PATH: "/bin", HOME: "/tmp" });
  const old = process.env.GROQ_API_KEY;
  process.env.GROQ_API_KEY = "test-secret";
  try {
    const result = await runSubprocess(process.execPath, ["-e", "process.stdout.write(String(Boolean(process.env.GROQ_API_KEY)))"], { captureStdout: true, timeoutMs: 5000 });
    assert.equal(result.stdout, "false");
  } finally {
    if (old === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = old;
  }
});

test("FFmpeg command capability and encoding spawns exclude provider secrets", () => {
  const old = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = "test-secret";
  try {
    let captured;
    const command = { _spawnFfmpeg(_args, options) { captured = options; } };
    restrictFfmpegEnvironment(command);
    command._spawnFfmpeg(["-filters"], () => {});
    assert.equal(captured.env.GEMINI_API_KEY, undefined);
    command._spawnFfmpeg(["-i", "input"], { cwd: "/tmp" }, () => {});
    assert.equal(captured.env.GEMINI_API_KEY, undefined);
    assert.equal(captured.cwd, "/tmp");
  } finally {
    if (old === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = old;
  }
});
