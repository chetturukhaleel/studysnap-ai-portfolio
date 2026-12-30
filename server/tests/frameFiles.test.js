import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { removeExactFrameDuplicates, sortBySourceOrder } from "../src/utils/frameFiles.js";

test("exact duplicate frames are removed while the first source frame is retained", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "studysnap-frame-dedup-"));
  try {
    const files = ["a.jpg", "b.jpg", "c.jpg"].map((name) => path.join(dir, name));
    await fs.writeFile(files[0], "same frame");
    await fs.writeFile(files[1], "same frame");
    await fs.writeFile(files[2], "different frame");
    assert.deepEqual(await removeExactFrameDuplicates(files), [files[0], files[2]]);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("slide selection can restore chronological source order after score selection", () => {
  const selected = sortBySourceOrder([
    { sourceOrder: 2, path: "third" },
    { sourceOrder: 0, path: "first" },
    { sourceOrder: 1, path: "second" },
  ]);
  assert.deepEqual(selected.map((item) => item.path), ["first", "second", "third"]);
});
