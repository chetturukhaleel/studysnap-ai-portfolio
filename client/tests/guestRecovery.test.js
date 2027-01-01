import test from "node:test";
import assert from "node:assert/strict";
import { recoverGuestSession } from "../src/api/guestRecovery.js";

test("cold start retries transient failures with backoff and restores the session", async () => {
  let calls = 0;
  const delays = [];
  const result = await recoverGuestSession(async () => {
    calls++;
    if (calls < 3) throw Object.assign(new Error("waking"), { status: 503, data: { code: "upstream_unavailable" } });
    return { limits: { dailyJobsPerGuest: 3 } };
  }, { delay: async (ms) => delays.push(ms) });
  assert.equal(result.limits.dailyJobsPerGuest, 3);
  assert.deepEqual(delays, [1000, 2000]);
});

test("recovery stops at its deadline", async () => {
  let time = 0;
  let calls = 0;
  await assert.rejects(recoverGuestSession(async () => { calls++; throw new TypeError("network"); }, {
    windowMs: 2500, now: () => time, delay: async (ms) => { time += ms; },
  }), { code: "recovery_timeout" });
  assert.equal(calls, 2);
});

test("authentication, configuration and rate limits are not retried", async () => {
  for (const status of [401, 403, 429, 503]) {
    let calls = 0;
    const error = Object.assign(new Error("failed"), { status, data: { code: "configuration_error" } });
    await assert.rejects(recoverGuestSession(async () => { calls++; throw error; }), (actual) => actual === error);
    assert.equal(calls, 1);
  }
});

test("cancellation stops an in-flight recovery and pending backoff", async () => {
  const controller = new AbortController();
  const pending = recoverGuestSession(() => new Promise(() => {}), { signal: controller.signal });
  controller.abort();
  await assert.rejects(pending, { name: "AbortError" });
  const duringDelay = new AbortController();
  const waiting = recoverGuestSession(async () => { throw new TypeError("network"); }, { signal: duringDelay.signal });
  await Promise.resolve();
  duringDelay.abort();
  await assert.rejects(waiting, { name: "AbortError" });
});

test("readiness failures precede session creation and recover automatically", async () => {
  let checks = 0; let sessions = 0;
  const result = await recoverGuestSession(async () => { sessions++; return "ready"; }, {
    checkReady: async () => { if (++checks < 3) throw Object.assign(new Error("waking"), { status: 503, data: { code: "upstream_unavailable" } }); },
    delay: async () => {},
  });
  assert.equal(result, "ready");
  assert.equal(checks, 3);
  assert.equal(sessions, 1);
});

test("overall deadline aborts a hung readiness request", async () => {
  let aborted = false;
  await assert.rejects(recoverGuestSession(() => assert.fail("session must not start"), {
    windowMs: 30,
    checkReady: (signal) => new Promise(() => signal.addEventListener("abort", () => { aborted = true; })),
  }), { code: "recovery_timeout" });
  assert.equal(aborted, true);
});
