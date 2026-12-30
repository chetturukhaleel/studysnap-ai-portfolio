import test from "node:test";
import assert from "node:assert/strict";
import { acquireLease, updateWithPipeline } from "../src/publicGuest.js";

test("AI lease uses an explicit Mongoose update pipeline while enforcing the active-slot bound", async () => {
  const calls = [];
  const GuestCounter = {
    async updateOne(...args) {
      calls.push(args);
      return { modifiedCount: 1 };
    },
  };

  const expiresAt = new Date(Date.now() + 60_000);
  const token = await acquireLease(GuestCounter, "active-ai:global:groq", 2, "owner-hash", expiresAt);
  assert.match(token, /^[0-9a-f-]{36}$/i);
  assert.equal(calls.length, 2);
  assert.equal(calls[1][2].updatePipeline, true);
  assert.equal(calls[1][0].$expr.$lt[1], 2);
  assert.ok(Array.isArray(calls[1][1]));
});

test("AI lease returns the concurrency limit error when the atomic slot update does not match", async () => {
  let call = 0;
  const GuestCounter = {
    async updateOne() {
      call += 1;
      return { modifiedCount: call === 1 ? 1 : 0 };
    },
  };

  await assert.rejects(
    acquireLease(GuestCounter, "active-ai:global:groq", 2, "owner-hash", new Date(Date.now() + 60_000)),
    (error) => error.status === 429 && error.code === "concurrency_limit",
  );
});

test("transcription lock update explicitly enables Mongoose aggregation update pipelines", async () => {
  const calls = [];
  const Model = {
    async updateOne(...args) {
      calls.push(args);
      return { modifiedCount: 1 };
    },
  };
  const filter = { ownerHash: "owner" };
  const pipeline = [{ $set: { transcriptionLocks: [] } }];
  const result = await updateWithPipeline(Model, filter, pipeline);
  assert.equal(result.modifiedCount, 1);
  assert.deepEqual(calls, [[filter, pipeline, { updatePipeline: true }]]);
});
