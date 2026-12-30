import test from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import { createPublicGuestApp, generateGuestFlashcards, isAllowedSameOriginMutation, readPublicGuestConfig, signGuestToken, verifyGuestCookie } from "../src/publicGuest.js";

const SECRET = "test-only-session-secret-with-more-than-32-characters";

function testEnv(origin = "https://127.0.0.1") {
  return {
    GUEST_SESSION_SECRET: SECRET,
    GUEST_ALLOWED_ORIGIN: origin,
    GUEST_MONGODB_URI: "mongodb://guest-user.invalid/studysnap_public",
    GUEST_GROQ_API_KEY: "",
    GUEST_GEMINI_API_KEY: "",
  };
}

async function withServer(createApp, work) {
  const reservation = net.createServer();
  reservation.listen(0, "127.0.0.1");
  await new Promise((resolve) => reservation.once("listening", resolve));
  const port = reservation.address().port;
  await new Promise((resolve) => reservation.close(resolve));
  const origin = `https://127.0.0.1:${port}`;
  const server = createApp(origin).listen(port, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  try { await work(`http://127.0.0.1:${port}`, origin); }
  finally { await new Promise((resolve) => server.close(resolve)); }
}

function sameOriginHeaders(origin, host) {
  return { origin, "sec-fetch-site": "same-origin", host, "content-type": "application/json" };
}

function createFakeModels() {
  const jobs = [];
  const counters = new Map();
  const GuestJob = {
    findOne(filter) {
      const doc = jobs.find((item) => Object.entries(filter).every(([key, value]) => {
        if (key === "expiresAt") return item.expiresAt > value.$gt;
        return item[key] === value;
      }));
      const result = Promise.resolve(doc || null);
      return { then: result.then.bind(result), catch: result.catch.bind(result), lean: () => result, sort() { return this; }, limit() { return this; } };
    },
    async create(value) {
      if (jobs.some((item) => item.ownerHash === value.ownerHash && item.idempotencyKey === value.idempotencyKey)) throw Object.assign(new Error("duplicate"), { code: 11000 });
      const doc = { _id: String(jobs.length + 1), ...value, createdAt: new Date(), updatedAt: new Date(), warnings: [], stageMetrics: [] };
      jobs.push(doc);
      return doc;
    },
    async findOneAndUpdate(filter, update) {
      const doc = jobs.find((item) => {
        if (filter._id && item._id !== filter._id) return false;
        if (filter.ownerHash && item.ownerHash !== filter.ownerHash) return false;
        if (filter.expiresAt && item.expiresAt <= filter.expiresAt.$gt) return false;
        if (filter.status?.$in && !filter.status.$in.includes(item.status)) return false;
        return !filter.$or || filter.$or.some((condition) => condition.status === item.status &&
          (!condition.youtubeLockUntil || condition.youtubeLockUntil.$lte >= item.youtubeLockUntil || condition.youtubeLockUntil.$exists === false && !item.youtubeLockUntil));
      });
      if (!doc) return null;
      Object.assign(doc, update.$set || {});
      return doc;
    },
    async updateOne(filter, update) {
      const doc = jobs.find((item) => item._id === filter._id && item.ownerHash === filter.ownerHash);
      if (!doc) return { matchedCount: 0, modifiedCount: 0 };
      Object.assign(doc, update.$set || {});
      for (const [key, values] of Object.entries(update.$push || {})) {
        doc[key] ||= [];
        if (values?.$each) doc[key].push(...values.$each);
        else doc[key].push(values);
      }
      return { matchedCount: 1, modifiedCount: 1 };
    },
  };
  const GuestCounter = {
    async updateOne(filter, update) {
      let doc = counters.get(filter._id);
      if (Array.isArray(update)) {
        const limit = filter.$expr.$lt[1];
        const nowValue = update[0].$set.slots.$filter.cond.$gt[1];
        doc ||= { count: 0, slots: [] };
        doc.slots = doc.slots.filter((slot) => slot.expiresAt > nowValue);
        if (doc.slots.length >= limit) return { matchedCount: 0, modifiedCount: 0 };
        const slot = update[1].$set.slots.$concatArrays[1][0];
        doc.slots.push(slot);
        counters.set(filter._id, doc);
        return { matchedCount: 1, modifiedCount: 1 };
      }
      if (!doc) {
        doc = { count: 0, slots: [], ...update.$setOnInsert };
        counters.set(filter._id, doc);
      }
      if (update.$pull?.slots) {
        const target = update.$pull.slots;
        doc.slots = doc.slots.filter((slot) => target.token ? slot.token !== target.token : slot.key !== target.key);
      }
      if (update.$inc?.count) doc.count += update.$inc.count;
      if (update.$set) Object.assign(doc, update.$set);
      return { matchedCount: 1, modifiedCount: 1 };
    },
    async findOneAndUpdate(filter, update) {
      const doc = counters.get(filter._id);
      if (!doc || doc.count > filter.count.$lte) return null;
      doc.count += update.$inc.count;
      Object.assign(doc, update.$set);
      return doc;
    },
  };
  return { GuestJob, GuestCounter, jobs, counters };
}

function guestCookie() {
  const token = Buffer.alloc(32, 9).toString("base64url");
  return `__Host-studysnap_guest=${signGuestToken(token, SECRET)}`;
}

test("public guest configuration fails closed without dedicated storage or session secret", () => {
  assert.equal(readPublicGuestConfig({}).ready, false);
  assert.equal(readPublicGuestConfig({ GUEST_SESSION_SECRET: "short" }).ready, false);
  assert.equal(readPublicGuestConfig({ ...testEnv(), GUEST_SESSION_SECRET: "" }).ready, false);
});

test("guest cookies are HMAC checked and only a hash becomes the owner identifier", () => {
  const token = "A".repeat(43);
  const cookie = `__Host-studysnap_guest=${signGuestToken(token, SECRET)}`;
  const ownerHash = verifyGuestCookie(cookie, SECRET);
  assert.match(ownerHash, /^[a-f0-9]{64}$/);
  assert.notEqual(ownerHash, token);
  const separator = cookie.lastIndexOf(".");
  const signature = cookie.slice(separator + 1);
  const changedSignature = `${signature[0] === "A" ? "B" : "A"}${signature.slice(1)}`;
  const alteredSignature = `${cookie.slice(0, separator + 1)}${changedSignature}`;
  assert.equal(verifyGuestCookie(alteredSignature, SECRET), null);
  assert.equal(verifyGuestCookie(cookie, "a-different-session-secret-with-over-32-characters"), null);
  assert.equal(verifyGuestCookie(`${cookie}; attacker=1`, SECRET), ownerHash);
});

test("signed guest cookie expiry and issued-at are checked server-side", () => {
  const issuedAtMs = 1_800_000_000_000;
  const token = "B".repeat(43);
  const cookie = `__Host-studysnap_guest=${signGuestToken(token, SECRET, { nowMs: issuedAtMs })}`;
  assert.ok(verifyGuestCookie(cookie, SECRET, issuedAtMs + 6 * 60 * 60 * 1000 - 1000));
  assert.equal(verifyGuestCookie(cookie, SECRET, issuedAtMs + 6 * 60 * 60 * 1000), null);
  const futureCookie = `__Host-studysnap_guest=${signGuestToken(token, SECRET, { nowMs: issuedAtMs + 10 * 60 * 1000 })}`;
  assert.equal(verifyGuestCookie(futureCookie, SECRET, issuedAtMs), null);
});

test("mutations require the exact HTTPS origin and same-origin fetch metadata", () => {
  const origin = "https://studysnap-recruiter-demo.vercel.app";
  assert.equal(isAllowedSameOriginMutation({ headers: { origin, host: "studysnap-recruiter-demo.vercel.app", "sec-fetch-site": "same-origin" } }, [origin]), true);
  assert.equal(isAllowedSameOriginMutation({ headers: { origin, host: "studysnap-recruiter-demo.vercel.app", "sec-fetch-site": "cross-site" } }, [origin]), false);
  assert.equal(isAllowedSameOriginMutation({ headers: { origin: "https://evil.example", host: "studysnap-recruiter-demo.vercel.app", "sec-fetch-site": "same-origin" } }, [origin]), false);
  assert.equal(isAllowedSameOriginMutation({ headers: { origin, host: "different.example", "sec-fetch-site": "same-origin" } }, [origin]), false);
  assert.equal(isAllowedSameOriginMutation({ headers: { origin: "null", host: "studysnap-recruiter-demo.vercel.app", "sec-fetch-site": "same-origin" } }, [origin]), false);
});

test("session bootstrap sets a protected opaque cookie and returns only public limits", async () => {
  let modelLookups = 0;
  await withServer((origin) => createPublicGuestApp({ env: testEnv(origin), modelsProvider: async () => { modelLookups += 1; throw new Error("must not query storage"); } }), async (base, origin) => {
    const host = new URL(origin).host;
    const response = await fetch(`${base}/api/public/guest/session`, {
      method: "POST", headers: sameOriginHeaders(origin, host), body: "{}",
    });
    assert.equal(response.status, 200);
    const data = await response.json();
    const setCookie = response.headers.get("set-cookie") || "";
    assert.ok(data.limits.maxVideoBytes > 0);
    assert.ok(data.limits.maxDurationSeconds <= 1200);
    assert.ok(data.limits.dailyJobsPerGuest > 0);
    assert.equal(data.limits.dataRetentionHours, 24);
    assert.equal(readPublicGuestConfig(testEnv(origin)).dailyAiPerGuest, 25);
    assert.ok(data.limits.dailyAiRequestsGlobal > 0);
    assert.equal("sessionId" in data, false);
    assert.match(setCookie, /__Host-studysnap_guest=/);
    assert.match(setCookie, /HttpOnly/i);
    assert.match(setCookie, /Secure/i);
    assert.match(setCookie, /SameSite=Strict/i);
    assert.match(setCookie, /Path=\//i);
  });
  assert.equal(modelLookups, 0);
});

test("CSRF is rejected before session or database work", async () => {
  let modelLookups = 0;
  await withServer((origin) => createPublicGuestApp({ env: testEnv(origin), modelsProvider: async () => { modelLookups += 1; throw new Error("must not query storage"); } }), async (base, origin) => {
    const host = new URL(origin).host;
    const response = await fetch(`${base}/api/public/guest/session`, {
      method: "POST", headers: { origin: "https://attacker.example", "sec-fetch-site": "cross-site", host }, body: "{}",
    });
    assert.equal(response.status, 403);
    assert.equal(response.headers.get("set-cookie"), null);
    assert.equal(modelLookups, 0);
  });
});

test("guest jobs require a signed session and invalid owner IDs never enumerate private records", async () => {
  const queries = [];
  const GuestJob = { findOne: (filter) => { queries.push(filter); return { lean: async () => null }; } };
  await withServer((origin) => createPublicGuestApp({ env: testEnv(origin), modelsProvider: async () => ({ GuestJob, GuestCounter: {} }) }), async (base, origin) => {
    const host = new URL(origin).host;
    const noCookie = await fetch(`${base}/api/public/guest/jobs/00000000-0000-4000-8000-000000000000`, { headers: { host } });
    assert.equal(noCookie.status, 401);
    const token = Buffer.alloc(32, 7).toString("base64url");
    const cookie = `__Host-studysnap_guest=${signGuestToken(token, SECRET)}`;
    const response = await fetch(`${base}/api/public/guest/jobs/00000000-0000-4000-8000-000000000000`, { headers: { host, cookie } });
    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), { error: "Study job not found." });
    assert.equal(queries.length, 1);
    assert.match(queries[0].ownerHash, /^[a-f0-9]{64}$/);
    assert.equal(queries[0].jobId, "00000000-0000-4000-8000-000000000000");
    assert.ok(queries[0].expiresAt.$gt instanceof Date);
  });
});

test("idempotent failed/partial upload retries resume stored stages without another daily job charge", async () => {
  const models = createFakeModels();
  const ownerHash = verifyGuestCookie(guestCookie(), SECRET);
  const job = {
    _id: "resume-job",
    jobId: "123e4567-e89b-42d3-a456-426614174001",
    ownerHash,
    idempotencyKey: "browser-upload-request-01",
    sourceFingerprint: "fingerprint-01",
    originalFileName: "Lecture video",
    sourceDurationSeconds: 91,
    sourceBytes: 1024,
    status: "partial",
    progress: 65,
    transcript: "A saved transcript chunk.",
    transcriptionData: { text: "A saved transcript chunk.", words: [{ word: "saved", start: 1, end: 1.4 }], segments: [] },
    transcribedChunkIds: [0],
    selectedFrameIndexes: [],
    warnings: ["A later stage failed."],
    expiresAt: new Date(Date.now() + 60_000),
  };
  models.jobs.push(job);
  await withServer((origin) => createPublicGuestApp({ env: testEnv(origin), modelsProvider: async () => models }), async (base, origin) => {
    const response = await fetch(`${base}/api/public/guest/jobs`, {
      method: "POST",
      headers: { ...sameOriginHeaders(origin, new URL(origin).host), cookie: guestCookie(), "idempotency-key": "browser-upload-request-01" },
      body: JSON.stringify({ originalFileName: "Lecture video", sourceDurationSeconds: 91, sourceBytes: 1024, sourceFingerprint: "fingerprint-01" }),
    });
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.equal(data.jobId, job.jobId);
    assert.equal(data.resumed, true);
    assert.equal(data.job.status, "processing");
    assert.deepEqual(data.job.transcribedChunkIds, [0]);
    assert.equal(data.job.transcript, "A saved transcript chunk.");
    assert.equal(models.counters.size, 0);
  });
});

test("guest caption edits persist style, color, size, position, sync offset, and legacy word arrays", async () => {
  const models = createFakeModels();
  const ownerHash = verifyGuestCookie(guestCookie(), SECRET);
  const jobId = "123e4567-e89b-42d3-a456-426614174002";
  const legacyJobId = "123e4567-e89b-42d3-a456-426614174003";
  const expiresAt = new Date(Date.now() + 60_000);
  models.jobs.push(
    { _id: "caption-job", jobId, ownerHash, sourceDurationSeconds: 12, status: "partial", captionDraft: null, expiresAt },
    { _id: "legacy-caption-job", jobId: legacyJobId, ownerHash, sourceDurationSeconds: 12, status: "partial", captionDraft: [{ word: "old", start: 0.1, end: 0.4 }], expiresAt },
  );

  await withServer((origin) => createPublicGuestApp({ env: testEnv(origin), modelsProvider: async () => models }), async (base, origin) => {
    const headers = { ...sameOriginHeaders(origin, new URL(origin).host), cookie: guestCookie() };
    const invalid = await fetch(`${base}/api/public/guest/jobs/${jobId}/captions`, {
      method: "PUT", headers, body: JSON.stringify({ words: [{ word: "ok", start: 0.1, end: 0.4 }], textColor: "red" }),
    });
    assert.equal(invalid.status, 400);

    const save = await fetch(`${base}/api/public/guest/jobs/${jobId}/captions`, {
      method: "PUT", headers, body: JSON.stringify({
        words: [{ word: "edited", start: 0.2, end: 0.6 }], style: "neon", textColor: "#12ab34", fontSize: 44, yPos: 71, syncOffset: 0.25,
      }),
    });
    assert.equal(save.status, 200);
    const read = await fetch(`${base}/api/public/guest/jobs/${jobId}`, { headers });
    const job = (await read.json()).job;
    assert.deepEqual(job.captionDraft, {
      words: [{ word: "edited", start: 0.2, end: 0.6 }], style: "neon", textColor: "#12AB34", fontSize: 44, yPos: 71, syncOffset: 0.25,
    });

    const legacyRead = await fetch(`${base}/api/public/guest/jobs/${legacyJobId}`, { headers });
    const legacy = (await legacyRead.json()).job.captionDraft;
    assert.deepEqual(legacy.words, [{ word: "old", start: 0.1, end: 0.4 }]);
    assert.equal(legacy.style, "hormozi");
    assert.equal(legacy.textColor, "#FACC15");
  });
});

test("concurrent YouTube retries share one guest job and never start duplicate Gemini work", async () => {
  const models = createFakeModels();
  let providerCalls = 0;
  let jobCharges = 0;
  const envWithGemini = (origin) => ({ ...testEnv(origin), GUEST_GEMINI_API_KEY: "test-gemini-key" });
  await withServer((origin) => createPublicGuestApp({
    env: envWithGemini(origin), modelsProvider: async () => models,
    providers: { youtube: async () => { providerCalls += 1; await new Promise((resolve) => setTimeout(resolve, 35)); return "Grounded sample study notes with enough detail for this test."; } },
  }), async (base, origin) => {
    const headers = { ...sameOriginHeaders(origin, new URL(origin).host), cookie: guestCookie(), "idempotency-key": "youtube-request-0001" };
    const request = () => fetch(`${base}/api/public/guest/youtube`, { method: "POST", headers, body: JSON.stringify({ url: "https://www.youtube.com/watch?v=eRsGyueVLvQ" }) });
    const [first, second] = await Promise.all([request(), request()]);
    const firstBody = await first.clone().text();
    const secondBody = await second.clone().text();
    assert.ok([201, 202, 200].includes(first.status), `first=${first.status} ${firstBody}`);
    assert.ok([201, 202, 200].includes(second.status), `second=${second.status} ${secondBody}`);
    await new Promise((resolve) => setTimeout(resolve, 60));
    const replay = await request();
    assert.equal(replay.status, 200);
    const payload = await replay.json();
    assert.equal(payload.cached, true);
    assert.equal(providerCalls, 1);
    assert.equal(models.jobs.length, 1);
    const jobsCounter = [...models.counters.entries()].find(([key]) => key.startsWith("global-jobs:"));
    assert.equal(jobsCounter?.[1].count, 1);
  });
});

test("failed direct YouTube work reuses its owned job on retry", async () => {
  const models = createFakeModels();
  let providerCalls = 0;
  const envWithGemini = (origin) => ({ ...testEnv(origin), GUEST_GEMINI_API_KEY: "test-gemini-key" });
  await withServer((origin) => createPublicGuestApp({
    env: envWithGemini(origin), modelsProvider: async () => models,
    providers: { youtube: async () => {
      providerCalls += 1;
      if (providerCalls === 1) throw Object.assign(new Error("quota"), { status: 429 });
      return "Verified grounded notes generated by the retry.";
    } },
  }), async (base, origin) => {
    const headers = { ...sameOriginHeaders(origin, new URL(origin).host), cookie: guestCookie(), "idempotency-key": "youtube-request-0002" };
    const makeRequest = () => fetch(`${base}/api/public/guest/youtube`, { method: "POST", headers, body: JSON.stringify({ url: "https://www.youtube.com/watch?v=eRsGyueVLvQ" }) });
    const first = await makeRequest();
    assert.equal(first.status, 429);
    const id = models.jobs[0].jobId;
    const retry = await makeRequest();
    assert.equal(retry.status, 201);
    assert.equal(models.jobs.length, 1);
    assert.equal(models.jobs[0].jobId, id);
    assert.equal(models.jobs[0].status, "done");
    assert.equal(providerCalls, 2);
  });
});

test("Gemini flashcard quota failure gets one bounded Groq fallback with source validation", async () => {
  let geminiCalls = 0;
  let groqCalls = 0;
  const source = "Python is a programming language used in this lesson.";
  const output = await generateGuestFlashcards(source, {
    geminiApiKey: "test-gemini-key",
    groqApiKey: "test-groq-key",
    geminiFlashcardsModel: "test-gemini-model",
    groqFlashcardsModel: "test-groq-model",
    groqFlashcardsFallbackModel: "test-groq-fallback-model",
  }, {
    gemini: async () => { geminiCalls += 1; throw Object.assign(new Error("quota"), { status: 429 }); },
    groq: async (_instruction, _config, model) => {
      groqCalls += 1;
      assert.equal(model, "test-groq-model");
      return JSON.stringify({ cards: [{ front: "Which language is named?", back: "Python", evidence: source }] });
    },
  });
  assert.equal(geminiCalls, 1);
  assert.equal(groqCalls, 1);
  assert.equal(output.provider, "groq");
  assert.equal(output.cards[0].back, "Python");
});

test("completion remains partial when there is no genuine slide PDF artifact", async () => {
  const models = createFakeModels();
  const ownerHash = verifyGuestCookie(guestCookie(), SECRET);
  const job = {
    _id: "pdf-gap-job",
    jobId: "123e4567-e89b-42d3-a456-426614174000",
    ownerHash,
    type: "browser",
    processingMode: "browser",
    originalFileName: "Lecture video",
    sourceDurationSeconds: 35,
    status: "processing",
    progress: 70,
    transcript: "A saved transcript with real speech.",
    finalNotes: "",
    selectedFrameIndexes: [2],
    stageMetrics: [],
    warnings: [],
    expiresAt: new Date(Date.now() + 60_000),
  };
  models.jobs.push(job);
  await withServer((origin) => createPublicGuestApp({
    env: { ...testEnv(origin), GUEST_GROQ_API_KEY: "test-groq-key" },
    modelsProvider: async () => models,
    providers: { notes: async () => ({ notes: "## Notes\n- Grounded source excerpt.", mode: "extractive" }) },
  }), async (base, origin) => {
    const response = await fetch(`${base}/api/public/guest/jobs/${job.jobId}/complete`, {
      method: "POST",
      headers: { ...sameOriginHeaders(origin, new URL(origin).host), cookie: guestCookie() },
      body: "{}",
    });
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.equal(data.jobId, job.jobId);
    assert.equal(data.job.status, "partial");
    assert.match(data.job.warnings.join(" "), /does not retain frame image bytes or generate a PDF/i);
    assert.equal(data.job.finalNotes, "## Notes\n- Grounded source excerpt.");
  });
});
