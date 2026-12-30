/**
 * Clearly-labeled sample lecture job allowing portfolio reviewers and users
 * without MongoDB / API keys to explore the StudySnap workflow immediately.
 */

const DEMO_TRANSCRIPT =
  "Welcome to this quick overview of how modern retrieval augmented generation systems work. " +
  "First, we split long documents into overlapping chunks so context is preserved across boundaries. " +
  "Next, an embedding model converts each chunk into a dense vector stored inside a vector index. " +
  "When a user asks a question, we embed the query and retrieve the top matching passages using cosine similarity. " +
  "Finally, we ground the language model prompt with those exact citations to reduce hallucinations and improve accuracy.";

function buildWordTimestamps(text) {
  let cursor = 0.2;
  return text.split(/\s+/).map((word) => {
    const duration = Math.max(0.22, Math.min(0.68, word.length * 0.055));
    const entry = {
      word,
      start: Number(cursor.toFixed(2)),
      end: Number((cursor + duration).toFixed(2)),
      confidence: 0.96,
    };
    cursor += duration + 0.06;
    return entry;
  });
}

export const DEMO_JOB_ID = "demo-lecture";

export const DEMO_FLASHCARDS = [
  {
    front: "Why do RAG pipelines use overlapping document chunks?",
    back: "Overlapping chunks preserve semantic context across chunk boundaries so sentences or ideas split between chunks are not lost during retrieval.",
    hints: ["Think about boundary sentences", "Context window continuity"],
    difficulty: "easy",
    tags: ["rag", "chunking"],
  },
  {
    front: "What is the role of an embedding model in RAG?",
    back: "It converts both document chunks and user queries into dense numerical vectors that encode semantic meaning for similarity search.",
    hints: ["Maps text to vector space", "Used at index time and query time"],
    difficulty: "easy",
    tags: ["embeddings", "vectors"],
  },
  {
    front: "How are relevant passages selected at query time?",
    back: "The user query is embedded into the same vector space and compared against indexed chunks using cosine similarity to return top-k matches.",
    hints: ["Vector distance metric", "Top-k retrieval"],
    difficulty: "medium",
    tags: ["retrieval", "similarity"],
  },
  {
    front: "How does grounding the prompt reduce LLM hallucinations?",
    back: "By supplying authoritative retrieved excerpts directly in context and instructing the model to cite them, answers stay anchored to verifiable evidence.",
    hints: ["Source citations", "Constrained generation"],
    difficulty: "medium",
    tags: ["grounding", "reliability"],
  },
  {
    front: "Name the four main stages of a standard RAG workflow.",
    back: "1) Document chunking, 2) Embedding & indexing, 3) Query similarity retrieval, and 4) Grounded prompt generation.",
    hints: ["Two offline steps, two online steps"],
    difficulty: "easy",
    tags: ["architecture", "rag"],
  },
];

export const DEMO_JOB = {
  jobId: DEMO_JOB_ID,
  isDemo: true,
  type: "sample",
  processingMode: "sample",
  originalFileName: "Sample Lecture: Introduction to Retrieval-Augmented Generation",
  status: "done",
  progress: 100,
  filePath: null,
  framesPath: [],
  slidesPdf: null,
  transcript: DEMO_TRANSCRIPT,
  transcriptionData: {
    text: DEMO_TRANSCRIPT,
    words: buildWordTimestamps(DEMO_TRANSCRIPT),
    segments: [],
  },
  finalNotes: `## Key Points
- Split long documents into overlapping chunks to preserve boundary context.
- Encode chunks into dense vector embeddings and store them in a searchable vector index.
- At query time, embed the user question and retrieve top matching passages via cosine similarity.
- Ground the final LLM prompt with retrieved excerpts and citations to curb hallucinations.

## Summary
Retrieval-Augmented Generation (RAG) pairs semantic vector search with large language models. Instead of relying solely on parametric memory, a RAG system indexes chunked source material, fetches the most relevant passages per query, and feeds them into the prompt as verifiable context.

## Detailed Notes
- **Chunking Strategy:** Overlap adjacent slices so cross-sentence facts remain intact.
- **Indexing Pipeline:** Embeddings map semantically related text close together in vector space.
- **Retrieval Scoring:** Cosine similarity ranks candidate chunks without needing exact keyword overlap.
- **Grounded Generation:** Providing explicit citations boosts factual accuracy and auditability.`,
  flashcards: DEMO_FLASHCARDS,
  error: null,
  createdAt: "2026-12-23T12:00:00.000Z",
  updatedAt: "2026-12-23T12:02:15.000Z",
};
