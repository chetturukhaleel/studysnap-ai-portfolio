import mongoose from "mongoose";

const FlashcardSchema = new mongoose.Schema(
  {
    front: { type: String, required: true },
    back: { type: String, required: true },
    sourceQuote: { type: String, default: "" },
    hints: { type: [String], default: [] },
    difficulty: { type: String, default: "medium" },
    tags: { type: [String], default: [] },
  },
  { _id: false }
);

const JobSchema = new mongoose.Schema(
  {
    jobId: { type: String, required: true, unique: true, index: true },
    type: { type: String, enum: ["file", "url"], default: "file" },
    processingMode: { type: String, enum: ["server", "browser"], default: "server" },
    originalFileName: { type: String, default: "" },
    sourceUrl: { type: String, default: "" },
    sourceFingerprint: { type: String, default: "", select: false },
    filePath: { type: String, default: null },
    framesPath: { type: [String], default: [] },
    inputFramePaths: { type: [String], default: [] },
    inputFrameTimesSeconds: { type: [Number], default: [] },
    // Vercel serverless browser workflow stores accepted slide images in
    // MongoDB GridFS; function-local /tmp files are never treated as durable.
    browserSlides: [{
      index: { type: Number, required: true },
      timeSeconds: { type: Number, required: true },
      width: { type: Number, default: 1280 },
      height: { type: Number, default: 720 },
      hash: { type: String, default: "" },
      gridFsId: { type: mongoose.Schema.Types.ObjectId, required: true },
    }],
    browserSlideBytes: { type: Number, default: 0 },
    processedFrameIndexes: { type: [Number], default: [] },
    transcribedChunkIds: { type: [Number], default: [] },
    audioPath: { type: String, default: null },
    sourceDurationSeconds: { type: Number, default: null },
    inputFrameCount: { type: Number, default: null },
    clientMetrics: { type: mongoose.Schema.Types.Mixed, default: null },
    stageMetrics: { type: [mongoose.Schema.Types.Mixed], default: [] },
    processingStartedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    status: {
      type: String,
      enum: ["downloading", "queued", "processing", "done", "partial", "failed"],
      default: "queued",
      index: true,
    },
    progress: { type: Number, default: 0, min: 0, max: 100 },
    ocrText: { type: String, default: "" },
    transcript: { type: String, default: "" },
    transcriptionData: { type: mongoose.Schema.Types.Mixed, default: null },
    captionDraft: { type: mongoose.Schema.Types.Mixed, default: null },
    finalNotes: { type: String, default: "" },
    notesMode: { type: String, default: "" },
    notes: { type: String, default: "" },
    flashcards: { type: [FlashcardSchema], default: [] },
    flashcardProvider: { type: String, default: "" },
    error: { type: String, default: null },
    warnings: { type: [String], default: [] },
    slidesPdf: { type: String, default: null },
  },
  { timestamps: true }
);

JobSchema.index({ createdAt: -1 });
JobSchema.index({ sourceUrl: 1, notesMode: 1, createdAt: -1 });

export default mongoose.models.Job || mongoose.model("Job", JobSchema);
