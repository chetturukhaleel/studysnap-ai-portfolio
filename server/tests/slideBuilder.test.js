import test from "node:test";
import assert from "node:assert/strict";
import { slidePageSize } from "../src/services/slideBuilder.service.js";

test("slide PDF page orientation follows source frame orientation", () => {
  assert.deepEqual(slidePageSize(1920, 1080), [842, 595]);
  assert.deepEqual(slidePageSize(720, 1280), [595, 842]);
  assert.deepEqual(slidePageSize(800, 800), [842, 595]);
});
