import test from "node:test";
import assert from "node:assert/strict";
import { deploymentCommit } from "../src/utils/deploymentVersion.js";

test("exposes only an exact Render Git commit SHA as deployment version", () => {
  const sha = "cda6d4080123ca268e05483cd0379ba87c13ef4e";
  assert.equal(deploymentCommit(sha), sha);
  assert.equal(deploymentCommit("cda6d40"), undefined);
  assert.equal(deploymentCommit("not-a-sha"), undefined);
});
