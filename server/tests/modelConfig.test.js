import test from "node:test";
import assert from "node:assert/strict";
import { getEnv } from "../src/config/env.js";

test("AI model names can be configured without changing source code", () => {
  const previousGroq = process.env.GROQ_NOTES_MODEL;
  const previousGroqFallback = process.env.GROQ_FLASHCARDS_FALLBACK_MODEL;
  const previousGemini = process.env.GEMINI_FLASHCARDS_MODEL;
  const previousYoutube = process.env.GEMINI_YOUTUBE_MODEL;
  try {
    process.env.GROQ_NOTES_MODEL = "test-notes-model";
    process.env.GROQ_FLASHCARDS_FALLBACK_MODEL = "test-flashcard-fallback-model";
    process.env.GEMINI_FLASHCARDS_MODEL = "test-flashcard-model";
    process.env.GEMINI_YOUTUBE_MODEL = "test-youtube-model";
    const env = getEnv();
    assert.equal(env.groqNotesModel, "test-notes-model");
    assert.equal(env.groqFlashcardsFallbackModel, "test-flashcard-fallback-model");
    assert.equal(env.geminiFlashcardsModel, "test-flashcard-model");
    assert.equal(env.geminiYouTubeModel, "test-youtube-model");
  } finally {
    if (previousGroq === undefined) delete process.env.GROQ_NOTES_MODEL;
    else process.env.GROQ_NOTES_MODEL = previousGroq;
    if (previousGroqFallback === undefined) delete process.env.GROQ_FLASHCARDS_FALLBACK_MODEL;
    else process.env.GROQ_FLASHCARDS_FALLBACK_MODEL = previousGroqFallback;
    if (previousGemini === undefined) delete process.env.GEMINI_FLASHCARDS_MODEL;
    else process.env.GEMINI_FLASHCARDS_MODEL = previousGemini;
    if (previousYoutube === undefined) delete process.env.GEMINI_YOUTUBE_MODEL;
    else process.env.GEMINI_YOUTUBE_MODEL = previousYoutube;
  }
});

test("runtime network bind is loopback in development and public in production using PORT", () => {
  const previousHost = process.env.HOST;
  const previousNodeEnv = process.env.NODE_ENV;
  const previousPort = process.env.PORT;
  const previousRender = process.env.RENDER;
  const previousExternalHostname = process.env.RENDER_EXTERNAL_HOSTNAME;
  try {
    process.env.NODE_ENV = "development";
    delete process.env.RENDER;
    delete process.env.HOST;
    process.env.PORT = "3001";
    assert.equal(getEnv().host, "127.0.0.1");
    assert.equal(getEnv().port, 3001);
    process.env.HOST = "0.0.0.0";
    assert.equal(getEnv().host, "0.0.0.0");
    process.env.NODE_ENV = "production";
    process.env.HOST = "127.0.0.1";
    process.env.PORT = "10000";
    assert.equal(getEnv().host, "0.0.0.0");
    assert.equal(getEnv().port, 10000);
    process.env.NODE_ENV = "development";
    process.env.RENDER = "true";
    process.env.RENDER_EXTERNAL_HOSTNAME = "studysnap-api.onrender.com";
    assert.equal(getEnv().host, "0.0.0.0");
    assert.equal(getEnv().isProduction, true);
    assert.ok(getEnv().allowedHosts.includes("studysnap-api.onrender.com"));
  } finally {
    if (previousHost === undefined) delete process.env.HOST;
    else process.env.HOST = previousHost;
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
    if (previousPort === undefined) delete process.env.PORT;
    else process.env.PORT = previousPort;
    if (previousRender === undefined) delete process.env.RENDER;
    else process.env.RENDER = previousRender;
    if (previousExternalHostname === undefined) delete process.env.RENDER_EXTERNAL_HOSTNAME;
    else process.env.RENDER_EXTERNAL_HOSTNAME = previousExternalHostname;
  }
});

test("slide classifier runtime limits are bounded", () => {
  const previousFrames = process.env.MAX_SLIDE_CANDIDATES;
  const previousTimeout = process.env.CLIP_CLASSIFICATION_TIMEOUT_MS;
  try {
    process.env.MAX_SLIDE_CANDIDATES = "900";
    process.env.CLIP_CLASSIFICATION_TIMEOUT_MS = "900000";
    const env = getEnv();
    assert.equal(env.maxSlideCandidates, 300);
    assert.equal(env.clipClassificationTimeoutMs, 600000);
  } finally {
    if (previousFrames === undefined) delete process.env.MAX_SLIDE_CANDIDATES;
    else process.env.MAX_SLIDE_CANDIDATES = previousFrames;
    if (previousTimeout === undefined) delete process.env.CLIP_CLASSIFICATION_TIMEOUT_MS;
    else process.env.CLIP_CLASSIFICATION_TIMEOUT_MS = previousTimeout;
  }
});

test("production avoids loading the memory-heavy local CLIP model by default", () => {
  const previousNodeEnv = process.env.NODE_ENV;
  const previousRender = process.env.RENDER;
  const previousProvider = process.env.SLIDE_CLASSIFIER_PROVIDER;
  const previousAllowClip = process.env.ALLOW_HIGH_MEMORY_CLIP;
  try {
    process.env.NODE_ENV = "production";
    delete process.env.RENDER;
    delete process.env.SLIDE_CLASSIFIER_PROVIDER;
    assert.equal(getEnv().slideClassifierProvider, "gemini");
    process.env.SLIDE_CLASSIFIER_PROVIDER = "clip";
    assert.equal(getEnv().slideClassifierProvider, "gemini", "production must not select the known-heavy provider by default");
    process.env.ALLOW_HIGH_MEMORY_CLIP = "true";
    assert.equal(getEnv().slideClassifierProvider, "clip", "higher-memory self-hosting can opt in explicitly");
  } finally {
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
    if (previousRender === undefined) delete process.env.RENDER;
    else process.env.RENDER = previousRender;
    if (previousProvider === undefined) delete process.env.SLIDE_CLASSIFIER_PROVIDER;
    else process.env.SLIDE_CLASSIFIER_PROVIDER = previousProvider;
    if (previousAllowClip === undefined) delete process.env.ALLOW_HIGH_MEMORY_CLIP;
    else process.env.ALLOW_HIGH_MEMORY_CLIP = previousAllowClip;
  }
});
