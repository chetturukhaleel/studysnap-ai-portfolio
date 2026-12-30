import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import app from "../../api/[...path].mjs";

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${server.address().port}`));
  });
}

test("Vercel function adapter rejects missing authentication before database work", async () => {
  const old = { user: process.env.APP_ACCESS_USER, password: process.env.APP_ACCESS_PASSWORD, mongo: process.env.MONGODB_URI };
  process.env.APP_ACCESS_USER = "";
  process.env.APP_ACCESS_PASSWORD = "";
  process.env.MONGODB_URI = "";
  const server = http.createServer(app);
  const base = await listen(server);
  try {
    const response = await fetch(`${base}/api/studysnap/health`);
    assert.equal(response.status, 503);
    assert.equal((await response.json()).error, "Vercel API access protection is not configured.");
  } finally {
    await new Promise((resolve) => server.close(resolve));
    if (old.user === undefined) delete process.env.APP_ACCESS_USER; else process.env.APP_ACCESS_USER = old.user;
    if (old.password === undefined) delete process.env.APP_ACCESS_PASSWORD; else process.env.APP_ACCESS_PASSWORD = old.password;
    if (old.mongo === undefined) delete process.env.MONGODB_URI; else process.env.MONGODB_URI = old.mongo;
  }
});

test("Vercel function adapter enforces Basic Auth before touching MongoDB", async () => {
  const old = { user: process.env.APP_ACCESS_USER, password: process.env.APP_ACCESS_PASSWORD, mongo: process.env.MONGODB_URI };
  process.env.APP_ACCESS_USER = "vercel-test-user";
  process.env.APP_ACCESS_PASSWORD = "local-test-password-that-is-not-a-real-secret";
  process.env.MONGODB_URI = "";
  const server = http.createServer(app);
  const base = await listen(server);
  try {
    const response = await fetch(`${base}/api/studysnap/health`);
    assert.equal(response.status, 401);
    assert.match(response.headers.get("www-authenticate"), /^Basic realm=/);
    assert.deepEqual(await response.json(), { error: "Authentication required" });
  } finally {
    await new Promise((resolve) => server.close(resolve));
    if (old.user === undefined) delete process.env.APP_ACCESS_USER; else process.env.APP_ACCESS_USER = old.user;
    if (old.password === undefined) delete process.env.APP_ACCESS_PASSWORD; else process.env.APP_ACCESS_PASSWORD = old.password;
    if (old.mongo === undefined) delete process.env.MONGODB_URI; else process.env.MONGODB_URI = old.mongo;
  }
});

test("Vercel job creation delegates only metadata to the protected Render persistence bridge", async () => {
  const old = { user: process.env.APP_ACCESS_USER, password: process.env.APP_ACCESS_PASSWORD, fetch: globalThis.fetch };
  const user = "vercel-test-user";
  const password = "local-test-password-that-is-not-a-real-secret";
  process.env.APP_ACCESS_USER = user;
  process.env.APP_ACCESS_PASSWORD = password;
  let observed;
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (!url.startsWith("https://studysnap-ai-mpiz.onrender.com/api/process/serverless/jobs")) return old.fetch(input, init);
    observed = { url, authorization: init.headers.authorization, body: JSON.parse(init.body) };
    return new Response(JSON.stringify({ success: true, jobId: observed.body.jobId, cached: false }), {
      status: 201, headers: { "content-type": "application/json" },
    });
  };
  const server = http.createServer(app);
  const base = await listen(server);
  try {
    const dispatch = (path) => `${base}/api/studysnap/dispatch?path=${encodeURIComponent(path)}`;
    const response = await old.fetch(dispatch("/jobs"), {
      method: "POST",
      headers: { authorization: `Basic ${Buffer.from(`${user}:${password}`).toString("base64")}`, "content-type": "application/json" },
      body: JSON.stringify({ durationSeconds: 42, inputFrameCount: 10, originalFileName: "sample.mp4" }),
    });
    assert.equal(response.status, 201);
    const result = await response.json();
    assert.equal(result.processingMode, "browser");
    assert.match(result.jobId, /^[0-9a-f-]{36}$/i);
    assert.equal(observed.body.durationSeconds, 42);
    assert.equal(observed.body.inputFrameCount, 10);
    assert.equal(observed.authorization, `Basic ${Buffer.from(`${user}:${password}`).toString("base64")}`);
    assert.equal(observed.body.originalFileName, "sample.mp4");
    assert.equal(new URL(observed.url).pathname, "/api/process/serverless/jobs");

    const blocked = await old.fetch(dispatch("https://example.com/private"), {
      headers: { authorization: `Basic ${Buffer.from(`${user}:${password}`).toString("base64")}` },
    });
    assert.equal(blocked.status, 400);
    assert.match((await blocked.json()).error, /path is invalid/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    globalThis.fetch = old.fetch;
    if (old.user === undefined) delete process.env.APP_ACCESS_USER; else process.env.APP_ACCESS_USER = old.user;
    if (old.password === undefined) delete process.env.APP_ACCESS_PASSWORD; else process.env.APP_ACCESS_PASSWORD = old.password;
  }
});

test("Vercel deployment fails closed unless platform authentication is explicitly configured", async () => {
  const old = { vercel: process.env.VERCEL, protected: process.env.STUDYSNAP_VERCEL_AUTH_PROTECTED };
  process.env.VERCEL = "1";
  delete process.env.STUDYSNAP_VERCEL_AUTH_PROTECTED;
  const server = http.createServer(app);
  const base = await listen(server);
  try {
    const response = await fetch(`${base}/api/studysnap/health`);
    assert.equal(response.status, 503);
    assert.match((await response.json()).error, /Vercel Authentication/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    if (old.vercel === undefined) delete process.env.VERCEL; else process.env.VERCEL = old.vercel;
    if (old.protected === undefined) delete process.env.STUDYSNAP_VERCEL_AUTH_PROTECTED; else process.env.STUDYSNAP_VERCEL_AUTH_PROTECTED = old.protected;
  }
});

test("Vercel proxy injects Render auth server-side and refuses a caller-selected host", async () => {
  const old = { vercel: process.env.VERCEL, protected: process.env.STUDYSNAP_VERCEL_AUTH_PROTECTED, user: process.env.APP_ACCESS_USER, password: process.env.APP_ACCESS_PASSWORD, fetch: globalThis.fetch };
  const user = "vercel-test-user";
  const password = "local-test-password-that-is-not-a-real-secret";
  process.env.VERCEL = "1";
  process.env.STUDYSNAP_VERCEL_AUTH_PROTECTED = "true";
  process.env.APP_ACCESS_USER = user;
  process.env.APP_ACCESS_PASSWORD = password;
  let requestSeen;
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (!url.startsWith("https://studysnap-ai-mpiz.onrender.com/")) return old.fetch(input, init);
    requestSeen = { url, headers: init.headers };
    return new Response(JSON.stringify({ job: { jobId: "proxy-test" } }), { status: 200, headers: { "content-type": "application/json" } });
  };
  const server = http.createServer(app);
  const base = await listen(server);
  try {
    const proxied = await old.fetch(`${base}/api/studysnap/proxy?path=${encodeURIComponent("/api/process/status/proxy-test")}`);
    assert.equal(proxied.status, 200);
    assert.deepEqual(await proxied.json(), { job: { jobId: "proxy-test" } });
    assert.equal(new URL(requestSeen.url).pathname, "/api/process/status/proxy-test");
    assert.equal(requestSeen.headers.authorization, `Basic ${Buffer.from(`${user}:${password}`).toString("base64")}`);

    const blocked = await old.fetch(`${base}/api/studysnap/proxy?path=${encodeURIComponent("https://example.com/private")}`);
    assert.equal(blocked.status, 400);
    assert.match((await blocked.json()).error, /path is invalid/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    globalThis.fetch = old.fetch;
    if (old.vercel === undefined) delete process.env.VERCEL; else process.env.VERCEL = old.vercel;
    if (old.protected === undefined) delete process.env.STUDYSNAP_VERCEL_AUTH_PROTECTED; else process.env.STUDYSNAP_VERCEL_AUTH_PROTECTED = old.protected;
    if (old.user === undefined) delete process.env.APP_ACCESS_USER; else process.env.APP_ACCESS_USER = old.user;
    if (old.password === undefined) delete process.env.APP_ACCESS_PASSWORD; else process.env.APP_ACCESS_PASSWORD = old.password;
  }
});

test("Vercel Job Library reads from the persistence bridge, not the legacy Render service", async () => {
  const old = {
    user: process.env.APP_ACCESS_USER,
    password: process.env.APP_ACCESS_PASSWORD,
    origin: process.env.STUDYSNAP_PERSISTENCE_API_ORIGIN,
    fetch: globalThis.fetch,
  };
  const user = "vercel-library-user";
  const password = "local-test-password-that-is-not-a-real-secret";
  process.env.APP_ACCESS_USER = user;
  process.env.APP_ACCESS_PASSWORD = password;
  process.env.STUDYSNAP_PERSISTENCE_API_ORIGIN = "https://studysnap-persistence-bridge.onrender.com";
  let attempts = 0;
  let requestSeen;
  globalThis.fetch = async (input, init) => {
    attempts += 1;
    requestSeen = { url: String(input), authorization: init.headers.authorization };
    if (attempts === 1) return new Response(JSON.stringify({ error: "Cold start" }), { status: 503, headers: { "content-type": "application/json" } });
    return new Response(JSON.stringify({ dbConnected: true, jobs: [{ jobId: "browser-job", processingMode: "browser" }] }), {
      status: 200, headers: { "content-type": "application/json" },
    });
  };
  const server = http.createServer(app);
  const base = await listen(server);
  try {
    const response = await old.fetch(`${base}/api/studysnap/dispatch?path=${encodeURIComponent("/jobs")}`, {
      headers: { authorization: `Basic ${Buffer.from(`${user}:${password}`).toString("base64")}` },
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { dbConnected: true, jobs: [{ jobId: "browser-job", processingMode: "browser" }] });
    assert.equal(new URL(requestSeen.url).origin, "https://studysnap-persistence-bridge.onrender.com");
    assert.equal(new URL(requestSeen.url).pathname, "/api/process/serverless/jobs");
    assert.equal(requestSeen.authorization, `Basic ${Buffer.from(`${user}:${password}`).toString("base64")}`);
    assert.equal(attempts, 2, "one idempotent GET retry is allowed after a transient upstream response");
  } finally {
    await new Promise((resolve) => server.close(resolve));
    globalThis.fetch = old.fetch;
    if (old.user === undefined) delete process.env.APP_ACCESS_USER; else process.env.APP_ACCESS_USER = old.user;
    if (old.password === undefined) delete process.env.APP_ACCESS_PASSWORD; else process.env.APP_ACCESS_PASSWORD = old.password;
    if (old.origin === undefined) delete process.env.STUDYSNAP_PERSISTENCE_API_ORIGIN; else process.env.STUDYSNAP_PERSISTENCE_API_ORIGIN = old.origin;
  }
});

test("trusted demo job routes serve static status and flashcards without UUID validation or provider calls", async () => {
  const old = {
    vercel: process.env.VERCEL,
    protected: process.env.STUDYSNAP_VERCEL_AUTH_PROTECTED,
    user: process.env.APP_ACCESS_USER,
    password: process.env.APP_ACCESS_PASSWORD,
    fetch: globalThis.fetch,
  };
  const user = "demo-route-test-user";
  const password = "local-test-password-that-is-not-a-real-secret";
  process.env.VERCEL = "1";
  process.env.STUDYSNAP_VERCEL_AUTH_PROTECTED = "true";
  process.env.APP_ACCESS_USER = user;
  process.env.APP_ACCESS_PASSWORD = password;
  globalThis.fetch = async () => { throw new Error("Sample routes must not call upstream services"); };
  const server = http.createServer(app);
  const base = await listen(server);
  try {
    const auth = { authorization: `Basic ${Buffer.from(`${user}:${password}`).toString("base64")}` };
    const dispatch = (path) => `${base}/api/studysnap/dispatch?path=${encodeURIComponent(path)}`;
    const summaryResponse = await old.fetch(dispatch("/jobs/demo-lecture?summary=true"), { headers: auth });
    assert.equal(summaryResponse.status, 200);
    const summary = (await summaryResponse.json()).job;
    assert.equal(summary.jobId, "demo-lecture");
    assert.equal(summary.isDemo, true);
    assert.equal(summary.type, "sample");
    assert.equal(summary.processingMode, "sample");

    const fullResponse = await old.fetch(dispatch("/jobs/demo-lecture"), { headers: auth });
    assert.equal(fullResponse.status, 200);
    const job = (await fullResponse.json()).job;
    assert.ok(job.transcript.length > 0);
    assert.ok(job.transcriptionData.words.length > 0);
    assert.ok(job.finalNotes.includes("Retrieval-Augmented Generation"));

    const cardsResponse = await old.fetch(dispatch("/jobs/demo-lecture/flashcards"), {
      method: "POST", headers: { ...auth, "content-type": "application/json" }, body: "{}",
    });
    assert.equal(cardsResponse.status, 200);
    const cards = await cardsResponse.json();
    assert.equal(cards.provider, "sample");
    assert.equal(cards.isDemo, true);
    assert.equal(cards.count, 5);

    const invalidResponse = await old.fetch(dispatch("/jobs/not-a-valid-uuid"), { headers: auth });
    assert.equal(invalidResponse.status, 400, "normal job id validation remains strict");
  } finally {
    await new Promise((resolve) => server.close(resolve));
    globalThis.fetch = old.fetch;
    if (old.vercel === undefined) delete process.env.VERCEL; else process.env.VERCEL = old.vercel;
    if (old.protected === undefined) delete process.env.STUDYSNAP_VERCEL_AUTH_PROTECTED; else process.env.STUDYSNAP_VERCEL_AUTH_PROTECTED = old.protected;
    if (old.user === undefined) delete process.env.APP_ACCESS_USER; else process.env.APP_ACCESS_USER = old.user;
    if (old.password === undefined) delete process.env.APP_ACCESS_PASSWORD; else process.env.APP_ACCESS_PASSWORD = old.password;
  }
});

test("notes regeneration reads existing notes without calling providers or rewriting saved results", async () => {
  const old = { user: process.env.APP_ACCESS_USER, password: process.env.APP_ACCESS_PASSWORD, origin: process.env.STUDYSNAP_PERSISTENCE_API_ORIGIN, fetch: globalThis.fetch };
  const user = "vercel-notes-user";
  const password = "local-test-password-that-is-not-a-real-secret";
  const jobId = "123e4567-e89b-12d3-a456-426614174000";
  process.env.APP_ACCESS_USER = user;
  process.env.APP_ACCESS_PASSWORD = password;
  process.env.STUDYSNAP_PERSISTENCE_API_ORIGIN = "https://studysnap-persistence-bridge.onrender.com";
  const seen = [];
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    seen.push({ method: init.method || "GET", pathname: url.pathname });
    if ((init.method || "GET") === "GET") return new Response(JSON.stringify({ job: {
      jobId, status: "partial", transcript: "Persisted transcript must not be emitted by this cached request.",
      finalNotes: "## Key Points\n\n- Saved source excerpt.", notesMode: "extractive", flashcards: [{ front: "Existing card", back: "Preserved" }],
    } }), { status: 200, headers: { "content-type": "application/json" } });
    throw new Error("Cached notes must not trigger a provider or persistence write");
  };
  const server = http.createServer(app);
  const base = await listen(server);
  try {
    const auth = { authorization: `Basic ${Buffer.from(`${user}:${password}`).toString("base64")}`, "content-type": "application/json" };
    const dispatch = (path) => `${base}/api/studysnap/dispatch?path=${encodeURIComponent(path)}`;
    const response = await old.fetch(dispatch(`/jobs/${jobId}/notes`), { method: "POST", headers: auth, body: "{}" });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.cached, true);
    assert.equal(body.notes, "## Key Points\n\n- Saved source excerpt.");
    assert.equal(JSON.stringify(body).includes("Persisted transcript"), false, "transcript text must not be echoed in notes responses");
    assert.deepEqual(seen, [{ method: "GET", pathname: `/api/process/serverless/jobs/${jobId}` }]);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    globalThis.fetch = old.fetch;
    if (old.user === undefined) delete process.env.APP_ACCESS_USER; else process.env.APP_ACCESS_USER = old.user;
    if (old.password === undefined) delete process.env.APP_ACCESS_PASSWORD; else process.env.APP_ACCESS_PASSWORD = old.password;
    if (old.origin === undefined) delete process.env.STUDYSNAP_PERSISTENCE_API_ORIGIN; else process.env.STUDYSNAP_PERSISTENCE_API_ORIGIN = old.origin;
  }
});

test("Gemini slide timeout returns a stage-specific 504 and does not hide the failure as a generic 500", async () => {
  const old = {
    user: process.env.APP_ACCESS_USER,
    password: process.env.APP_ACCESS_PASSWORD,
    origin: process.env.STUDYSNAP_PERSISTENCE_API_ORIGIN,
    key: process.env.GEMINI_API_KEY,
    model: process.env.GEMINI_SLIDE_MODEL,
    fetch: globalThis.fetch,
  };
  const user = "vercel-timeout-user";
  const password = "local-test-password-that-is-not-a-real-secret";
  const jobId = "123e4567-e89b-12d3-a456-426614174000";
  process.env.APP_ACCESS_USER = user;
  process.env.APP_ACCESS_PASSWORD = password;
  process.env.STUDYSNAP_PERSISTENCE_API_ORIGIN = "https://studysnap-persistence-bridge.onrender.com";
  process.env.GEMINI_API_KEY = "local-test-key-not-a-real-secret";
  process.env.GEMINI_SLIDE_MODEL = "test-model";
  globalThis.fetch = async (input, init) => {
    if (String(input).startsWith("https://studysnap-persistence-bridge.onrender.com/")) {
      return new Response(JSON.stringify({ job: { sourceDurationSeconds: 8, processedFrameIndexes: [] } }), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (String(input).startsWith("https://generativelanguage.googleapis.com/")) throw new DOMException("Provider deadline reached", "TimeoutError");
    return old.fetch(input, init);
  };
  const server = http.createServer(app);
  const base = await listen(server);
  try {
    const form = new FormData();
    form.append("frames", new Blob([Buffer.from("jpeg-frame")], { type: "image/jpeg" }), "frame.jpg");
    form.append("frameMetadata", JSON.stringify([{ index: 0, timeSeconds: 1, width: 320, height: 180 }]));
    const response = await old.fetch(`${base}/api/studysnap/dispatch?path=${encodeURIComponent(`/jobs/${jobId}/frames`)}`, {
      method: "POST",
      headers: { authorization: `Basic ${Buffer.from(`${user}:${password}`).toString("base64")}` },
      body: form,
    });
    assert.equal(response.status, 504);
    const data = await response.json();
    assert.match(data.error, /Gemini slide classification timed out/);
    assert.match(data.error, /transcription and notes/);
    assert.equal(data.retryable, undefined);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    globalThis.fetch = old.fetch;
    if (old.user === undefined) delete process.env.APP_ACCESS_USER; else process.env.APP_ACCESS_USER = old.user;
    if (old.password === undefined) delete process.env.APP_ACCESS_PASSWORD; else process.env.APP_ACCESS_PASSWORD = old.password;
    if (old.origin === undefined) delete process.env.STUDYSNAP_PERSISTENCE_API_ORIGIN; else process.env.STUDYSNAP_PERSISTENCE_API_ORIGIN = old.origin;
    if (old.key === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = old.key;
    if (old.model === undefined) delete process.env.GEMINI_SLIDE_MODEL; else process.env.GEMINI_SLIDE_MODEL = old.model;
  }
});

test("YouTube provider timeout is reported as 504 and the job is marked failed without starting a second provider call", async () => {
  const old = {
    user: process.env.APP_ACCESS_USER,
    password: process.env.APP_ACCESS_PASSWORD,
    origin: process.env.STUDYSNAP_PERSISTENCE_API_ORIGIN,
    key: process.env.GEMINI_API_KEY,
    fetch: globalThis.fetch,
  };
  const user = "vercel-youtube-user";
  const password = "local-test-password-that-is-not-a-real-secret";
  const jobId = "123e4567-e89b-12d3-a456-426614174000";
  process.env.APP_ACCESS_USER = user;
  process.env.APP_ACCESS_PASSWORD = password;
  process.env.STUDYSNAP_PERSISTENCE_API_ORIGIN = "https://studysnap-persistence-bridge.onrender.com";
  process.env.GEMINI_API_KEY = "local-test-key-not-a-real-secret";
  let geminiCalls = 0;
  let markedFailed = false;
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url.startsWith("https://studysnap-persistence-bridge.onrender.com/")) {
      if (url.endsWith("/fail")) markedFailed = true;
      return new Response(JSON.stringify({ success: true, jobId, cached: false }), { status: url.endsWith("/serverless/jobs") ? 201 : 200, headers: { "content-type": "application/json" } });
    }
    if (url.startsWith("https://generativelanguage.googleapis.com/")) {
      geminiCalls += 1;
      throw new DOMException("Provider deadline reached", "TimeoutError");
    }
    return old.fetch(input, init);
  };
  const server = http.createServer(app);
  const base = await listen(server);
  try {
    const response = await old.fetch(`${base}/api/studysnap/dispatch?path=${encodeURIComponent("/youtube")}`, {
      method: "POST",
      headers: { authorization: `Basic ${Buffer.from(`${user}:${password}`).toString("base64")}`, "content-type": "application/json" },
      body: JSON.stringify({ url: "https://www.youtube.com/watch?v=YE7VzlLtp-4" }),
    });
    assert.equal(response.status, 504);
    assert.match((await response.json()).error, /did not finish analyzing/);
    assert.equal(geminiCalls, 1);
    assert.equal(markedFailed, true);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    globalThis.fetch = old.fetch;
    if (old.user === undefined) delete process.env.APP_ACCESS_USER; else process.env.APP_ACCESS_USER = old.user;
    if (old.password === undefined) delete process.env.APP_ACCESS_PASSWORD; else process.env.APP_ACCESS_PASSWORD = old.password;
    if (old.origin === undefined) delete process.env.STUDYSNAP_PERSISTENCE_API_ORIGIN; else process.env.STUDYSNAP_PERSISTENCE_API_ORIGIN = old.origin;
    if (old.key === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = old.key;
  }
});

test("Vercel proxy converts an upstream HTML 502 into an actionable JSON error", async () => {
  const old = { user: process.env.APP_ACCESS_USER, password: process.env.APP_ACCESS_PASSWORD, fetch: globalThis.fetch };
  const user = "vercel-proxy-user";
  const password = "local-test-password-that-is-not-a-real-secret";
  process.env.APP_ACCESS_USER = user;
  process.env.APP_ACCESS_PASSWORD = password;
  globalThis.fetch = async () => new Response("<html>upstream unavailable</html>", { status: 502, headers: { "content-type": "text/html" } });
  const server = http.createServer(app);
  const base = await listen(server);
  try {
    const response = await old.fetch(`${base}/api/studysnap/proxy?path=${encodeURIComponent("/api/jobs")}`, {
      headers: { authorization: `Basic ${Buffer.from(`${user}:${password}`).toString("base64")}` },
    });
    assert.equal(response.status, 502);
    assert.match(response.headers.get("content-type"), /application\/json/);
    const data = await response.json();
    assert.match(data.error, /legacy Render service is unavailable/i);
    assert.doesNotMatch(JSON.stringify(data), /upstream unavailable|<html>/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    globalThis.fetch = old.fetch;
    if (old.user === undefined) delete process.env.APP_ACCESS_USER; else process.env.APP_ACCESS_USER = old.user;
    if (old.password === undefined) delete process.env.APP_ACCESS_PASSWORD; else process.env.APP_ACCESS_PASSWORD = old.password;
  }
});

test("upstream diagnostics expose status and latency only, never Render credentials", async () => {
  const old = {
    user: process.env.APP_ACCESS_USER,
    password: process.env.APP_ACCESS_PASSWORD,
    persistence: process.env.STUDYSNAP_PERSISTENCE_API_ORIGIN,
    legacy: process.env.STUDYSNAP_RENDER_API_ORIGIN,
    fetch: globalThis.fetch,
  };
  const user = "diagnostic-test-user";
  const password = "diagnostic-test-secret-not-for-output";
  process.env.APP_ACCESS_USER = user;
  process.env.APP_ACCESS_PASSWORD = password;
  process.env.STUDYSNAP_PERSISTENCE_API_ORIGIN = "https://studysnap-persistence-bridge.onrender.com";
  process.env.STUDYSNAP_RENDER_API_ORIGIN = "https://studysnap-ai-mpiz.onrender.com";
  globalThis.fetch = async (input) => String(input).includes("studysnap-persistence-bridge")
    ? new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "content-type": "application/json" } })
    : new Response("render unavailable", { status: 502, headers: { "content-type": "text/html" } });
  const server = http.createServer(app);
  const base = await listen(server);
  try {
    const response = await old.fetch(`${base}/api/studysnap/dispatch?path=${encodeURIComponent("/diagnostics/upstreams")}`, {
      headers: { authorization: `Basic ${Buffer.from(`${user}:${password}`).toString("base64")}` },
    });
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.equal(data.ok, true);
    assert.deepEqual(data.upstreams.map(({ name, status, ok }) => ({ name, status, ok })), [
      { name: "persistence", status: 200, ok: true },
      { name: "legacy-render", status: 502, ok: false },
    ]);
    assert.doesNotMatch(JSON.stringify(data), /diagnostic-test-secret-not-for-output|studysnap-persistence-bridge\.onrender\.com|studysnap-ai-mpiz\.onrender\.com/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    globalThis.fetch = old.fetch;
    if (old.user === undefined) delete process.env.APP_ACCESS_USER; else process.env.APP_ACCESS_USER = old.user;
    if (old.password === undefined) delete process.env.APP_ACCESS_PASSWORD; else process.env.APP_ACCESS_PASSWORD = old.password;
    if (old.persistence === undefined) delete process.env.STUDYSNAP_PERSISTENCE_API_ORIGIN; else process.env.STUDYSNAP_PERSISTENCE_API_ORIGIN = old.persistence;
    if (old.legacy === undefined) delete process.env.STUDYSNAP_RENDER_API_ORIGIN; else process.env.STUDYSNAP_RENDER_API_ORIGIN = old.legacy;
  }
});
