import test from "node:test";
import assert from "node:assert/strict";
import { analyzePublicYouTubeVideo, canonicalizeYouTubeUrl } from "../src/services/youtubeAnalysis.service.js";

test("canonicalizes supported public YouTube links to a stable video URL", () => {
  assert.equal(canonicalizeYouTubeUrl("https://youtu.be/dQw4w9WgXcQ?t=4"), "https://www.youtube.com/watch?v=dQw4w9WgXcQ");
  assert.equal(canonicalizeYouTubeUrl("https://www.youtube.com/shorts/abcDEF_123"), "https://www.youtube.com/watch?v=abcDEF_123");
  assert.throws(() => canonicalizeYouTubeUrl("https://example.com/watch?v=dQw4w9WgXcQ"), { status: 400 });
});

test("sends the public YouTube URL to Gemini over the protected server-side key", async () => {
  let captured;
  const notes = "# Overview\nA clear video summary.\n\n## Key ideas\n- The first idea is supported by the video.\n- The second idea is also supported by the video.";
  const result = await analyzePublicYouTubeVideo("https://youtu.be/dQw4w9WgXcQ?si=tracking", {
    apiKey: "test-key-never-logged",
    model: "test-video-model",
    fetchImpl: async (url, options) => {
      captured = { url, options };
      return { ok: true, json: async () => ({ output_text: notes }) };
    },
  });

  assert.equal(result, notes);
  assert.equal(captured.url, "https://generativelanguage.googleapis.com/v1beta/interactions");
  assert.equal(captured.options.headers["x-goog-api-key"], "test-key-never-logged");
  assert.equal(captured.options.headers["content-type"], "application/json");
  const body = JSON.parse(captured.options.body);
  assert.equal(body.model, "test-video-model");
  assert.equal(body.input[0].type, "video");
  assert.equal(body.input[0].uri, "https://www.youtube.com/watch?v=dQw4w9WgXcQ");
  assert.match(body.input[1].text, /not claim that these notes are a verbatim transcript/);
});

test("reads the REST step output shape and bounds returned notes", async () => {
  const notes = await analyzePublicYouTubeVideo("https://www.youtube.com/watch?v=dQw4w9WgXcQ", {
    apiKey: "test-key",
    fetchImpl: async () => ({
      ok: true,
      json: async () => ({ steps: [{ content: [{ type: "text", text: "# Lesson\n" + "Grounded point. ".repeat(40) }] }] }),
    }),
  });
  assert.ok(notes.startsWith("# Lesson"));
  assert.ok(notes.length <= 12_000);
});

test("turns provider quota and malformed response failures into bounded errors", async () => {
  await assert.rejects(
    analyzePublicYouTubeVideo("https://www.youtube.com/watch?v=dQw4w9WgXcQ", {
      apiKey: "test-key",
      fetchImpl: async () => ({ ok: false, status: 429 }),
    }),
    (error) => error.status === 429 && !error.message.includes("test-key"),
  );
  await assert.rejects(
    analyzePublicYouTubeVideo("https://www.youtube.com/watch?v=dQw4w9WgXcQ", {
      apiKey: "test-key",
      fetchImpl: async () => ({ ok: true, json: async () => ({ output_text: "too short" }) }),
    }),
    /not return enough study notes/,
  );
});
