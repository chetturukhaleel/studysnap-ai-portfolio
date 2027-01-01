import test from "node:test";
import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import gateway from "../../api/public-guest.mjs";
import { createPublicGuestBridgeServer, hasValidGuestBridgeToken } from "../src/publicGuestBridgeServer.js";
import { isAllowedSameOriginMutation, redactGuestDiagnosticText } from "../src/publicGuest.js";

class CaptureResponse extends PassThrough {
  constructor() {
    super();
    this.headers = {};
    this.statusCode = 200;
    this.chunks = [];
    this.on("data", (chunk) => this.chunks.push(chunk));
  }
  setHeader(name, value) { this.headers[String(name).toLowerCase()] = value; }
  get text() { return Buffer.concat(this.chunks).toString("utf8"); }
}

function request(url, method = "GET", headers = {}) {
  return Object.assign(new PassThrough(), { url, method, headers });
}

test("public Vercel guest gateway fails closed and forwards only to the fixed Render origin", async () => {
  const oldOrigin = process.env.GUEST_BRIDGE_ORIGIN;
  const oldToken = process.env.GUEST_BRIDGE_TOKEN;
  const oldFetch = globalThis.fetch;
  const restore = () => {
    if (oldOrigin === undefined) delete process.env.GUEST_BRIDGE_ORIGIN; else process.env.GUEST_BRIDGE_ORIGIN = oldOrigin;
    if (oldToken === undefined) delete process.env.GUEST_BRIDGE_TOKEN; else process.env.GUEST_BRIDGE_TOKEN = oldToken;
    globalThis.fetch = oldFetch;
  };

  try {
    delete process.env.GUEST_BRIDGE_ORIGIN;
    delete process.env.GUEST_BRIDGE_TOKEN;
    const unavailable = new CaptureResponse();
    await gateway(request("/api/public/guest/session"), unavailable);
    assert.equal(unavailable.statusCode, 503);
    assert.match(unavailable.text, /sample remains available/i);

    process.env.GUEST_BRIDGE_ORIGIN = "https://guest-api.onrender.com";
    process.env.GUEST_BRIDGE_TOKEN = "x".repeat(48);
    let outbound;
    globalThis.fetch = async (url, options) => {
      outbound = { url: String(url), options };
      return new Response("{\"jobs\":[]}", { status: 200, headers: { "content-type": "application/json", "set-cookie": "__Host-studysnap_guest=opaque; Secure; HttpOnly; SameSite=Strict; Path=/" } });
    };
    const incoming = request("/api/public/guest/jobs?limit=25", "GET", {
      cookie: "__Host-studysnap_guest=opaque",
      origin: "https://studysnap-recruiter-demo.vercel.app",
      "sec-fetch-site": "same-origin",
      authorization: "Browser supplied value must not be forwarded",
    });
    const response = new CaptureResponse();
    await gateway(incoming, response);
    assert.equal(response.statusCode, 200);
    assert.equal(response.text, "{\"jobs\":[]}");
    assert.deepEqual(outbound.url, "https://guest-api.onrender.com/api/public/guest/jobs?limit=25");
    assert.equal(outbound.options.headers.get("x-studysnap-guest-bridge"), "x".repeat(48));
    assert.equal(outbound.options.headers.get("cookie"), "__Host-studysnap_guest=opaque");
    assert.equal(outbound.options.headers.has("authorization"), false);
    assert.equal(response.headers["set-cookie"] instanceof Array, true);

    let calls = 0;
    globalThis.fetch = async () => { calls += 1; return new Response("unexpected"); };
    process.env.GUEST_BRIDGE_ORIGIN = "http://127.0.0.1:3001";
    const invalidOrigin = new CaptureResponse();
    await gateway(request("/api/public/guest/jobs"), invalidOrigin);
    assert.equal(invalidOrigin.statusCode, 503);
    assert.equal(calls, 0);
  } finally { restore(); }
});

test("public guest gateway replaces Render HTML 5xx pages with safe JSON", async () => {
  const oldOrigin = process.env.GUEST_BRIDGE_ORIGIN;
  const oldToken = process.env.GUEST_BRIDGE_TOKEN;
  const oldFetch = globalThis.fetch;
  try {
    process.env.GUEST_BRIDGE_ORIGIN = "https://guest-api.onrender.com";
    process.env.GUEST_BRIDGE_TOKEN = "x".repeat(48);
    globalThis.fetch = async () => new Response("<html>private infrastructure detail</html>", {
      status: 502,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
    const response = new CaptureResponse();
    await gateway(request("/api/public/guest/session"), response);
    assert.equal(response.statusCode, 503);
    assert.match(response.headers["content-type"], /application\/json/);
    assert.match(response.text, /temporarily unavailable/i);
    assert.doesNotMatch(response.text, /private infrastructure detail|<html>/i);
  } finally {
    if (oldOrigin === undefined) delete process.env.GUEST_BRIDGE_ORIGIN; else process.env.GUEST_BRIDGE_ORIGIN = oldOrigin;
    if (oldToken === undefined) delete process.env.GUEST_BRIDGE_TOKEN; else process.env.GUEST_BRIDGE_TOKEN = oldToken;
    globalThis.fetch = oldFetch;
  }
});

test("public guest gateway resolves a Vercel rewrite suffix to the fixed guest prefix", async () => {
  const oldOrigin = process.env.GUEST_BRIDGE_ORIGIN;
  const oldToken = process.env.GUEST_BRIDGE_TOKEN;
  const oldFetch = globalThis.fetch;
  try {
    process.env.GUEST_BRIDGE_ORIGIN = "https://guest-api.onrender.com";
    process.env.GUEST_BRIDGE_TOKEN = "x".repeat(48);
    let target;
    globalThis.fetch = async (url) => {
      target = String(url);
      return new Response("{\"success\":true}", { status: 200, headers: { "content-type": "application/json" } });
    };
    const incoming = Object.assign(request("/api/public-guest?path=jobs/123?bad"), { query: { path: "jobs/123" } });
    const response = new CaptureResponse();
    await gateway(incoming, response);
    assert.equal(response.statusCode, 200);
    assert.equal(target, "https://guest-api.onrender.com/api/public/guest/jobs/123");
  } finally {
    if (oldOrigin === undefined) delete process.env.GUEST_BRIDGE_ORIGIN; else process.env.GUEST_BRIDGE_ORIGIN = oldOrigin;
    if (oldToken === undefined) delete process.env.GUEST_BRIDGE_TOKEN; else process.env.GUEST_BRIDGE_TOKEN = oldToken;
    globalThis.fetch = oldFetch;
  }
});

test("Render guest bridge requires a high-entropy internal token before trusting forwarded origins", () => {
  const secret = "r".repeat(48);
  assert.equal(hasValidGuestBridgeToken(secret, secret), true);
  assert.equal(hasValidGuestBridgeToken(`${secret.slice(1)}x`, secret), false);
  assert.equal(hasValidGuestBridgeToken("short", secret), false);
  assert.throws(() => createPublicGuestBridgeServer({ env: { GUEST_BRIDGE_TOKEN: "short" } }), /missing or too short/);

  const request = {
    headers: {
      origin: "https://studysnap-recruiter-demo.vercel.app",
      "sec-fetch-site": "same-origin",
      host: "studysnap-public-guest.onrender.com",
    },
  };
  assert.equal(isAllowedSameOriginMutation(request, ["https://studysnap-recruiter-demo.vercel.app"]), false);
  assert.equal(isAllowedSameOriginMutation(request, ["https://studysnap-recruiter-demo.vercel.app"], { trustedGateway: true }), true);
});

test("guest diagnostic text redacts database URLs, provider keys and secret assignments", () => {
  const mongoUri = ["mongo", "db+srv://guest:password@cluster.example/studysnap_public"].join("");
  const providerKey = ["gsk", "12345678901234567890"].join("_");
  const message = redactGuestDiagnosticText(`MongooseError: ${mongoUri} GUEST_BRIDGE_TOKEN=bridge-secret ${providerKey}`);
  assert.doesNotMatch(message, /password@cluster|bridge-secret|gsk_1234567890/);
  assert.match(message, /\[redacted-mongodb-uri\]/);
  assert.match(message, /\[redacted-secret\]/);
  assert.match(message, /\[redacted-guest-setting\]/);
});

test("readiness uses only the configured health endpoint and hides details", async () => {
  const oldOrigin = process.env.GUEST_BRIDGE_ORIGIN, oldToken = process.env.GUEST_BRIDGE_TOKEN, oldFetch = globalThis.fetch;
  try {
    process.env.GUEST_BRIDGE_ORIGIN = "https://guest-api.onrender.com";
    process.env.GUEST_BRIDGE_TOKEN = "x".repeat(48);
    let calls = 0;
    globalThis.fetch = async (url) => { calls++; assert.equal(url, "https://guest-api.onrender.com/health"); return new Response(JSON.stringify({ ok: true, secret: "hidden" })); };
    const good = new CaptureResponse(); await gateway(request("/api/public/guest/ready?other=ignored"), good);
    assert.equal(good.statusCode, 200); assert.deepEqual(JSON.parse(good.text), { ok: true });
    const denied = new CaptureResponse(); await gateway(request("/api/public/guest/ready", "POST"), denied);
    assert.equal(denied.statusCode, 405); assert.equal(calls, 1);
    globalThis.fetch = async () => new Response("<html>error</html>", { status: 502 });
    const failed = new CaptureResponse(); await gateway(request("/api/public/guest/ready"), failed);
    assert.equal(failed.statusCode, 503); assert.equal(JSON.parse(failed.text).code, "upstream_unavailable");
  } finally {
    if (oldOrigin === undefined) delete process.env.GUEST_BRIDGE_ORIGIN; else process.env.GUEST_BRIDGE_ORIGIN = oldOrigin;
    if (oldToken === undefined) delete process.env.GUEST_BRIDGE_TOKEN; else process.env.GUEST_BRIDGE_TOKEN = oldToken;
    globalThis.fetch = oldFetch;
  }
});
