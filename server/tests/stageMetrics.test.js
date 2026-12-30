import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { measureStage, readContainerMemoryBytes, readProcessTreeSnapshot } from "../src/utils/stageMetrics.js";

function writeProcess(root, pid, ppid, rssKb, userTicks, systemTicks) {
  const dir = path.join(root, String(pid));
  const fields = ["S", ppid, 0, 0, 0, 0, 0, 0, 0, 0, 0, userTicks, systemTicks, ...Array(10).fill(0)];
  return fs.mkdir(dir).then(async () => {
    await fs.writeFile(path.join(dir, "stat"), `${pid} (test worker) ${fields.join(" ")}\n`);
    await fs.writeFile(path.join(dir, "status"), `Name:\ttest\nVmRSS:\t${rssKb} kB\n`);
  });
}

test("sums only root descendants for sampled process-tree memory and CPU", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "studysnap-proc-test-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  await writeProcess(root, 100, 1, 1000, 10, 3);
  await writeProcess(root, 101, 100, 2000, 20, 5);
  await writeProcess(root, 102, 101, 3000, 7, 2);
  await writeProcess(root, 200, 1, 9000, 100, 100);
  const snapshot = readProcessTreeSnapshot(100, root);
  assert.equal(snapshot.processCount, 3);
  assert.equal(snapshot.childProcessCount, 2);
  assert.equal(snapshot.rssBytes, 6_144_000);
  assert.equal(snapshot.cpuTicks, 47);
});

test("reads cgroup v2 container memory", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "studysnap-cgroup-test-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  await fs.writeFile(path.join(root, "memory.current"), "134217728\n");
  assert.equal(readContainerMemoryBytes(root), 134_217_728);
});

test("records duration and current-process RSS without changing stage results", async () => {
  const events = [];
  const logger = { info: (_prefix, json) => events.push(JSON.parse(json)) };
  assert.equal(await measureStage("job-test", "frame_extraction", async () => "frames", { logger }), "frames");
  assert.equal(events.length, 1);
  assert.equal(events[0].status, "succeeded");
  assert.equal(events[0].stage, "frame_extraction");
  assert.ok(events[0].durationMs >= 0);
  assert.ok(events[0].processPeakRssBytes > 0);
  assert.ok(events[0].processTreePeakRssBytes > 0);
  assert.ok(events[0].containerPeakMemoryBytes > 0);
});

test("logs only bounded error metadata and rethrows stage failures", async () => {
  const events = [];
  const logger = { info: (_prefix, json) => events.push(JSON.parse(json)) };
  const error = Object.assign(new Error("private media path and prompt"), { code: "ETIMEDOUT" });
  await assert.rejects(measureStage("job-test", "transcription", async () => { throw error; }, { logger }), error);
  assert.equal(events[0].status, "failed");
  assert.equal(events[0].errorCode, "ETIMEDOUT");
  assert.equal("errorMessage" in events[0], false);
  assert.equal(JSON.stringify(events[0]).includes("private media path"), false);
});
