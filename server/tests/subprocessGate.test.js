import test from "node:test";
import assert from "node:assert/strict";
import { SubprocessGate, subprocessGate } from "../src/utils/subprocessGate.js";
import { runSubprocess } from "../src/utils/runSubprocess.js";
import { stopSubprocesses } from "../src/utils/subprocessLifecycle.js";

test("gate serializes work and rejects beyond its bounded queue", async () => {
  const gate = new SubprocessGate({ maxActive: 1, maxWaiting: 1, waitMs: 5000 });
  const release = await gate.acquire();
  let entered = false;
  const waiting = gate.run(async () => { entered = true; return "second"; });
  await assert.rejects(gate.acquire(), (error) => error.status === 503);
  assert.equal(entered, false);
  release();
  release();
  assert.equal(await waiting, "second");
  assert.equal(gate.active, 0);
});

test("gate expires waiting work without consuming capacity", async () => {
  const gate = new SubprocessGate({ maxActive: 1, maxWaiting: 1, waitMs: 10 });
  const release = await gate.acquire();
  await assert.rejects(gate.acquire(), /Timed out/);
  release();
  assert.equal(gate.active, 0);
  assert.equal(gate.waiting.length, 0);
});

test("subprocess timeout kills a real long-running process", async () => {
  await assert.rejects(runSubprocess(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { timeoutMs: 100 }), /timed out/);
  await runSubprocess(process.execPath, ["-e", "process.exit(0)"], { timeoutMs: 5000 });
});

test("shutdown cancels active subprocesses and rejects queued work", async () => {
  const running = runSubprocess(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { timeoutMs: 5000 });
  const handledRunning = assert.rejects(running, /interrupted/);
  await new Promise((resolve) => setTimeout(resolve, 50));
  const waiting = subprocessGate.acquire();
  const handledWaiting = assert.rejects(waiting, /shutting down/);
  await stopSubprocesses();
  await Promise.all([handledRunning, handledWaiting]);
  assert.equal(subprocessGate.active, 0);
});
