import mongoose from "mongoose";

const CONNECTION_CACHE = Symbol.for("studysnap.publicGuestMongoConnections");
if (!globalThis[CONNECTION_CACHE]) globalThis[CONNECTION_CACHE] = new Map();

function publicGuestError(message, status = 503) {
  return Object.assign(new Error(message), { status });
}

function getConnection(uri) {
  const cache = globalThis[CONNECTION_CACHE];
  let promise = cache.get(uri);
  if (!promise) {
    const connection = mongoose.createConnection(uri, {
      dbName: "studysnap_public",
      maxPoolSize: 4,
      minPoolSize: 0,
      maxIdleTimeMS: 30_000,
      serverSelectionTimeoutMS: 8_000,
      socketTimeoutMS: 20_000,
      autoIndex: false,
      bufferCommands: false,
    });
    promise = connection.asPromise().then(async (ready) => {
      const GuestJob = ready.model("PublicGuestJob", createJobSchema());
      const GuestCounter = ready.model("PublicGuestCounter", createCounterSchema());
      await Promise.all([
        GuestJob.collection.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0, name: "public_guest_ttl" }),
        GuestJob.collection.createIndex({ ownerHash: 1, updatedAt: -1 }, { name: "public_guest_owner_recent" }),
        GuestJob.collection.createIndex({ ownerHash: 1, idempotencyKey: 1 }, { unique: true, sparse: true, name: "public_guest_idempotency" }),
        GuestCounter.collection.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0, name: "public_guest_counter_ttl" }),
      ]);
      return { connection: ready, GuestJob, GuestCounter };
    }).catch((error) => {
      cache.delete(uri);
      throw publicGuestError("Guest storage is temporarily unavailable.", 503);
    });
    cache.set(uri, promise);
  }
  return promise;
}

function createJobSchema() {
  const schema = new mongoose.Schema({
    jobId: { type: String, required: true, unique: true, immutable: true },
    ownerHash: { type: String, required: true, immutable: true, index: true },
    idempotencyKey: { type: String, maxlength: 128 },
    originalFileName: { type: String, maxlength: 240, default: "Browser video" },
    sourceFingerprint: { type: String, maxlength: 128 },
    sourceDurationSeconds: { type: Number, min: 0, max: 1200, default: 0 },
    sourceBytes: { type: Number, min: 0, max: 120 * 1024 * 1024, default: 0 },
    sourceUrl: { type: String, maxlength: 400 },
    type: { type: String, enum: ["browser", "youtube"], default: "browser" },
    processingMode: { type: String, enum: ["browser", "youtube"], default: "browser" },
    status: { type: String, enum: ["queued", "processing", "done", "partial", "failed"], default: "queued" },
    progress: { type: Number, min: 0, max: 100, default: 0 },
    transcript: { type: String, maxlength: 140_000, default: "" },
    transcriptionData: { type: mongoose.Schema.Types.Mixed, default: () => ({ text: "", words: [], segments: [] }) },
    transcribedChunkIds: { type: [Number], default: [] },
    chunkResults: { type: [mongoose.Schema.Types.Mixed], default: [] },
    transcribedBytes: { type: Number, min: 0, max: 48 * 1024 * 1024, default: 0 },
    transcriptionLocks: { type: [{ index: Number, lockUntil: Date }], default: [] },
    operationLocks: { type: [{ key: String, lockUntil: Date }], default: [] },
    youtubeLockUntil: { type: Date },
    processedFrameIndexes: { type: [Number], default: [] },
    selectedFrameIndexes: { type: [Number], default: [] },
    finalNotes: { type: String, maxlength: 12_000, default: "" },
    notesMode: { type: String, enum: ["", "extractive", "verbatim_fallback", "gemini_youtube"], default: "" },
    flashcards: { type: [mongoose.Schema.Types.Mixed], default: [] },
    flashcardProvider: { type: String, enum: ["", "gemini", "groq", "sample"], default: "" },
    captionDraft: { type: mongoose.Schema.Types.Mixed, default: null },
    warnings: { type: [String], default: [] },
    stageMetrics: { type: [mongoose.Schema.Types.Mixed], default: [] },
    expiresAt: { type: Date, required: true },
  }, { timestamps: true, minimize: false, versionKey: false, strict: true });
  schema.index({ ownerHash: 1, idempotencyKey: 1 }, { unique: true, sparse: true, name: "public_guest_idempotency" });
  schema.index({ ownerHash: 1, updatedAt: -1 }, { name: "public_guest_owner_recent" });
  schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0, name: "public_guest_ttl" });
  return schema;
}

function createCounterSchema() {
  const schema = new mongoose.Schema({
    _id: { type: String, required: true },
    count: { type: Number, default: 0, min: 0 },
    slots: { type: [{ token: String, ownerHash: String, expiresAt: Date }], default: [] },
    expiresAt: { type: Date, required: true },
  }, { timestamps: false, versionKey: false, strict: true });
  schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0, name: "public_guest_counter_ttl" });
  return schema;
}

export async function getPublicGuestModels(env = process.env) {
  const uri = String(env.GUEST_MONGODB_URI || "").trim();
  if (!uri) throw publicGuestError("Guest storage is not configured.", 503);
  if (!/^mongodb(?:\+srv)?:\/\//i.test(uri)) throw publicGuestError("Guest storage configuration is invalid.", 503);
  return getConnection(uri);
}

export function createPublicGuestModelDefinitionsForTests() {
  return { createJobSchema, createCounterSchema };
}
