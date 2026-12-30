import test from "node:test";
import assert from "node:assert/strict";
import { parseJsonSafe } from "../src/api/parseResponse.js";

test("keeps structured API errors intact", async () => {
  const data = await parseJsonSafe(new Response(JSON.stringify({ error: "Upload rejected" }), {
    status: 413,
    headers: { "content-type": "application/json" },
  }));
  assert.deepEqual(data, { error: "Upload rejected" });
});

test("never surfaces a raw HTML reverse-proxy error page", async () => {
  const html = "<!doctype html><html><body>private proxy diagnostics</body></html>";
  const data = await parseJsonSafe(new Response(html, { status: 502, headers: { "content-type": "text/html" } }));
  assert.match(data.error, /HTTP 502/);
  assert.doesNotMatch(data.error, /private proxy diagnostics|<html/i);
});

test("returns a bounded message for other non-JSON responses", async () => {
  const data = await parseJsonSafe(new Response("upstream closed", { status: 502 }));
  assert.equal(data.error, "The server returned a non-JSON response (HTTP 502).");
});
