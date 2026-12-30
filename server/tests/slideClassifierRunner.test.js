import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { classifySlides } from "../src/services/slideClassifierRunner.js";

test("classifier process reports an invalid frames directory", async () => {
  await assert.rejects(classifySlides("/path-that-does-not-exist-studysnap", {}, 10_000));
});

test("classifier process stops after its deadline", async () => {
  await assert.rejects(classifySlides("/path-that-does-not-exist-studysnap", {}, 1), /timed out/);
});

test("classifier does not inherit inline evaluation arguments", async () => {
  const runner = new URL("../src/services/slideClassifierRunner.js", import.meta.url).href;
  const code = `import { classifySlides } from ${JSON.stringify(runner)}; try { await classifySlides('/path-that-does-not-exist-studysnap', {}, 5000); } catch { console.log('handled'); }`;
  const { stdout } = await promisify(execFile)(process.execPath, ["--input-type=module", "-e", code], {
    cwd: fileURLToPath(new URL("..", import.meta.url)), timeout: 10_000,
  });
  assert.match(stdout, /handled/);
});
