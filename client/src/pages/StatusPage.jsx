import { useEffect, useState, useCallback } from "react";
import { Link, useParams } from "react-router-dom";
import { Download, Sparkles, ArrowRight, RefreshCw, AlertCircle } from "lucide-react";
import Header from "../components/Header";
import Footer from "../components/Footer";
import MarkdownNotes from "../components/MarkdownNotes";
import { toAssetUrl } from "../config";
import { getJobStatus, getFlashcards } from "../api/client";
import { PUBLIC_DEMO, PUBLIC_GUEST } from "../config";

export default function StatusPage() {
  const { jobId } = useParams();
  const [job, setJob] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [cardsPreview, setCardsPreview] = useState([]);
  const [cardsProvider, setCardsProvider] = useState("");
  const [cardsFetched, setCardsFetched] = useState(false);
  const [cardsLoading, setCardsLoading] = useState(false);
  const [cardsError, setCardsError] = useState("");

  const fetchFlashcardsPreview = useCallback(async (id, refresh = false) => {
    if (!id) return;
    setCardsLoading(true);
    setCardsError("");
    try {
      const data = await getFlashcards(id, { refresh });
      setCardsPreview((data.cards || []).slice(0, 3));
      setCardsProvider(data.provider || "unknown");
      setCardsFetched(true);
    } catch (err) {
      setCardsError(err.message || "Failed to load flashcards preview");
      setCardsPreview([]);
      setCardsFetched(true);
    } finally {
      setCardsLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    let timeoutId = null;
    let retryDelay = 3000;

    async function poll() {
      try {
        const data = await getJobStatus(jobId, { summary: true });
        retryDelay = 3000;
        if (!active) return;
        let current = data.job;
        if (current && ["done", "partial", "failed"].includes(current.status)) {
          const complete = await getJobStatus(jobId);
          if (!active) return;
          current = complete.job;
        }
        setJob(current);
        setError("");
        setLoading(false);

        if (current && !["done", "partial", "failed"].includes(current.status)) timeoutId = setTimeout(poll, 3000);
      } catch (err) {
        if (!active) return;
        setError(err.message || "Failed to fetch job status");
        setLoading(false);
        if (err.status === 404 || err.status === 400 || err.status === 503) {
          return;
        }
        timeoutId = setTimeout(poll, retryDelay);
        retryDelay = Math.min(retryDelay * 2, 15_000);
      }
    }

    poll();

    return () => {
      active = false;
      if (timeoutId) clearTimeout(timeoutId);
    };
  }, [jobId]);

  // Trigger flashcard preview ONCE notes or transcript become available
  useEffect(() => {
    if (!job || !["done", "partial"].includes(job.status) || cardsFetched || cardsLoading) return;
    const notesAvailable = Boolean((job.finalNotes || job.notes || "").trim());
    const transcriptAvailable = Boolean((job.transcript || "").trim());
    if (notesAvailable || transcriptAvailable) {
      fetchFlashcardsPreview(job.jobId);
    }
  }, [job, cardsFetched, cardsLoading, fetchFlashcardsPreview]);

  if (loading) {
    return (
      <div className="min-h-screen bg-depth text-white flex flex-col items-center justify-center gap-3">
        <div className="w-10 h-10 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin" />
        <p className="font-mono text-sm text-zinc-400">Loading study pack...</p>
      </div>
    );
  }

  if (error || !job) {
    return (
      <div className="min-h-screen bg-depth text-white flex flex-col">
        <Header />
        <main className="flex-1 flex items-center justify-center px-4 pt-24">
          <div className="glass-tech rounded-xl p-8 max-w-md w-full text-center space-y-4">
            <AlertCircle size={32} className="text-red-400 mx-auto" />
            <h1 className="text-xl font-bold">Could not load job</h1>
            <p className="text-sm text-zinc-400">{error || "Job not found."}</p>
            <div className="flex items-center justify-center gap-3 pt-2">
              <Link to="/" className="btn-primary-tech px-4 py-2 text-xs">
                Back Home
              </Link>
              <Link to="/status/demo-lecture" className="btn-tech px-4 py-2 text-xs">
                Try Demo
              </Link>
            </div>
          </div>
        </main>
        <Footer />
      </div>
    );
  }

  const finalNotes = job.finalNotes || job.notes || "";
  const canShowFlashcards =
    finalNotes.trim().length > 0 || (job.transcript || "").trim().length > 0;
  const totalProcessingMs = job.processingStartedAt && job.completedAt
    ? Math.max(0, new Date(job.completedAt).getTime() - new Date(job.processingStartedAt).getTime())
    : null;
  const formatDuration = (milliseconds) => milliseconds < 1000
    ? `${Math.round(milliseconds)} ms`
    : `${(milliseconds / 1000).toFixed(1)} s`;
  const formatMemory = (bytes) => Number.isFinite(bytes) ? `${(bytes / 1024 / 1024).toFixed(0)} MiB` : "—";

  return (
    <div className="min-h-screen bg-depth text-white flex flex-col">
      <div className="bg-grain opacity-20" />
      <Header />

      <main className={`relative z-10 container mx-auto px-4 ${(PUBLIC_DEMO || PUBLIC_GUEST) ? "pt-40" : "pt-32"} pb-16 max-w-5xl flex-1`}>
        <div className="text-center mb-10">
          {job.isDemo && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-indigo-500/15 border border-indigo-500/30 text-indigo-300 text-xs font-mono uppercase mb-4">
              Interactive Sample Mode — No API keys required
            </span>
          )}
          <h1 className="text-4xl md:text-5xl font-black tracking-tight text-transparent bg-clip-text bg-gradient-to-b from-white to-zinc-400">
            Processing Status
          </h1>
          {job.originalFileName && (
            <p className="text-zinc-400 mt-2 text-sm">{job.originalFileName}</p>
          )}
        </div>

        {/* Job Status Card */}
        <div className="glass-tech rounded-xl p-6 sm:p-8 mb-10 relative overflow-hidden">
          <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-indigo-500 to-purple-500 opacity-60" />

          <div className="grid md:grid-cols-3 gap-6">
            <div className="min-w-0">
              <p className="text-[10px] font-mono text-zinc-500 uppercase tracking-widest mb-1.5">
                JOB_ID
              </p>
              <p className="text-sm sm:text-base font-mono text-white truncate">{job.jobId}</p>
            </div>
            <div>
              <p className="text-[10px] font-mono text-zinc-500 uppercase tracking-widest mb-1.5">
                STATUS
              </p>
              <div className="flex items-center gap-2">
                <div
                  className={`w-2 h-2 rounded-full ${
                    job.status === "partial"
                      ? "bg-amber-400"
                      : job.status === "failed"
                      ? "bg-red-500"
                      : job.status === "done"
                      ? "bg-emerald-500"
                      : "bg-indigo-400 animate-pulse"
                  }`}
                />
                <p className="text-lg font-bold text-white uppercase tracking-tight">
                  {job.status}
                </p>
              </div>
            </div>
            <div>
              <p className="text-[10px] font-mono text-zinc-500 uppercase tracking-widest mb-1.5">
                PROGRESS
              </p>
              <div className="flex items-center gap-3">
                <div className="flex-1 h-1.5 bg-zinc-800 rounded-full overflow-hidden">
                  <div
                    className={`h-full transition-all duration-700 ${
                      job.status === "failed" ? "bg-red-500" : "bg-indigo-500"
                    }`}
                    style={{ width: `${job.progress || 0}%` }}
                  />
                </div>
                <span className="text-sm font-mono text-white">{job.progress || 0}%</span>
              </div>
            </div>
          </div>

          {job.error && (
            <div className="mt-5 p-4 bg-red-500/10 border border-red-500/20 rounded-lg text-red-200 font-mono text-xs">
              <span className="font-bold">ERROR:</span> {job.error}
            </div>
          )}
          {job.warnings?.length > 0 && (
            <div role="alert" className="mt-5 p-4 bg-amber-500/10 border border-amber-500/20 rounded-lg text-amber-200 text-sm">
              <p className="font-bold">Some outputs need attention</p>
              <ul className="mt-2 list-disc pl-5">{job.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>
            </div>
          )}
                  {job.processingMode === "browser" && (
            <p className="mt-5 text-xs text-sky-200/80">
              Browser-first mode sent only compressed frames and audio to StudySnap. The source video stays on your device; re-select it in Reels Studio for local playback and burned-in MP4 export.
            </p>
          )}
          {(job.stageMetrics?.length > 0 || job.clientMetrics?.extractionMs !== undefined) && (
            <div className="mt-5 border-t border-white/10 pt-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
                <p className="text-[10px] font-mono text-zinc-500 uppercase tracking-widest">MEASURED PROCESSING</p>
                {totalProcessingMs !== null && <p className="text-xs text-zinc-300">Backend total {formatDuration(totalProcessingMs)}</p>}
              </div>
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs">
                {job.clientMetrics?.extractionMs !== undefined && (
                  <div className="rounded bg-white/[0.035] p-3">
                    <p className="text-zinc-400">Browser preparation</p>
                    <p className="mt-1 text-white">{formatDuration(job.clientMetrics.extractionMs)}</p>
                    <p className="mt-1 text-[10px] text-zinc-500">Frames {formatDuration(job.clientMetrics.frameExtractionMs || 0)} · audio {formatDuration(job.clientMetrics.audioExtractionMs || 0)}</p>
                  </div>
                )}
                {(job.stageMetrics || []).map((stage) => (
                  <div key={`${stage.stage}-${stage.status}`} className="rounded bg-white/[0.035] p-3">
                    <p className="text-zinc-400 capitalize">{String(stage.stage || "stage").replaceAll("_", " ")}</p>
                    <p className="mt-1 text-white">{formatDuration(stage.durationMs || 0)} · {stage.status}</p>
                    <p className="mt-1 text-[10px] text-zinc-500">{stage.processTreeMetricsSource === "node_only" ? "Node peak" : "Container peak"} {formatMemory(stage.containerPeakMemoryBytes)} · {stage.processTreeCpuMs ?? 0} ms sampled CPU</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="space-y-8">
          {/* 01. Clean Slides */}
          <section className="glass-tech p-6 sm:p-8 rounded-xl">
            <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
              <h2 className="text-xl sm:text-2xl font-bold flex items-center gap-2 text-white">
                <span className="text-zinc-500 font-mono text-base">01.</span> Clean Slides
              </h2>
              {job.slidesPdf && (
                <a
                  href={toAssetUrl(job.slidesPdf)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-tech inline-flex items-center gap-2 px-4 py-2 text-xs"
                >
                  <Download size={14} />
                  Download PDF
                </a>
              )}
            </div>

            {job.framesPath?.length > 0 ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
                {job.framesPath.slice(0, 8).map((frame, idx) => (
                  <div
                    key={idx}
                    className="rounded-lg overflow-hidden border border-white/10 hover:border-indigo-500/50 transition-colors"
                  >
                    <img
                      src={toAssetUrl(frame)}
                      alt={`Extracted slide ${idx + 1}`}
                      className="w-full aspect-video object-cover"
                    />
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-zinc-500 font-mono text-xs">
                {job.isDemo
                  ? PUBLIC_DEMO
                    ? "This bundled sample has no slide images or PDF. The public demo does not send media to a server."
                    : "Slide PDF extraction runs when you upload a real lecture video (FFmpeg + CLIP + OCR)."
                  : job.notesMode === "gemini_youtube"
                    ? "Direct Gemini analysis does not download video frames. Choose full media processing to extract slides and create a PDF."
                    : "No slide frames extracted yet."}
              </p>
            )}
          </section>

          {/* 02. Final Notes */}
          {finalNotes && (
            <section className="glass-tech p-6 sm:p-8 rounded-xl">
              <h2 className="text-xl sm:text-2xl font-bold mb-4 flex items-center gap-2 text-white">
                <span className="text-zinc-500 font-mono text-base">02.</span> Structured Notes
              </h2>
              {!job.isDemo && <p className="mb-4 text-xs text-amber-200">{job.notesMode === "extractive"
                ? "AI-selected transcript excerpts; verify meaning and transcription against the source video."
                : job.notesMode === "gemini_youtube"
                  ? "Gemini analyzed this public YouTube video directly. These are generated study notes, not a verified transcript. The source was not downloaded, so this job has no captions or slide PDF. Check important claims against the original video."
                  : "AI-generated notes can contain mistakes. Check important claims against the transcript or source video."}</p>}
              <MarkdownNotes content={finalNotes} filename={`${job.jobId}-notes.md`} />
            </section>
          )}

          {/* Transcript */}
          {job.transcript && (
            <section className="glass-tech p-6 rounded-xl bg-black/20">
              <h2 className="text-sm font-bold mb-3 text-zinc-400 font-mono uppercase tracking-wider">
                Transcript
              </h2>
              <div className="max-h-56 overflow-y-auto pr-2">
                <p className="whitespace-pre-wrap text-zinc-400 text-sm leading-relaxed">
                  {job.transcript}
                </p>
              </div>
            </section>
          )}

          {/* 03. Flashcards Preview */}
          {canShowFlashcards && (
            <section className="glass-tech p-6 sm:p-8 rounded-xl border-indigo-500/20">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
                <h2 className="text-xl sm:text-2xl font-bold flex items-center gap-2 text-white">
                  <span className="text-zinc-500 font-mono text-base">03.</span> Flashcards
                </h2>
                <span className="px-2.5 py-1 rounded bg-indigo-500/10 text-indigo-300 text-[10px] font-mono uppercase tracking-wider border border-indigo-500/20">
                  {job.isDemo ? "Sample Deck" : cardsProvider === "groq" ? "Groq fallback" : cardsProvider === "gemini" ? "Gemini" : "AI generated"}
                </span>
              </div>

              {cardsLoading ? (
                <p className="text-zinc-400 font-mono text-xs animate-pulse mb-6">
                  Generating flashcards...
                </p>
              ) : cardsError ? (
                <p className="text-red-300 font-mono text-xs mb-6">{cardsError}</p>
              ) : cardsPreview.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
                  {cardsPreview.map((c, i) => (
                    <div
                      key={i}
                      className="p-5 bg-zinc-900/60 rounded-lg border border-white/5 hover:border-indigo-500/30 transition-colors"
                    >
                      <div className="font-medium text-white text-sm mb-3">{c.front}</div>
                      <div className="text-xs text-zinc-400 line-clamp-3">{c.back}</div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-zinc-500 font-mono text-xs mb-6">No flashcards generated yet.</p>
              )}

              <div className="flex flex-wrap gap-3">
                <Link
                  to={`/flashcards/${job.jobId}`}
                  className="btn-primary-tech inline-flex items-center gap-2 px-5 py-2.5 text-xs"
                >
                  <span>Study Full Deck</span>
                  <ArrowRight size={14} />
                </Link>
                {!job.isDemo && (
                  <button
                    type="button"
                    onClick={() => fetchFlashcardsPreview(job.jobId, true)}
                    className="btn-tech inline-flex items-center gap-1.5 px-4 py-2.5 text-xs cursor-pointer"
                  >
                    <RefreshCw size={13} />
                    Regenerate
                  </button>
                )}
              </div>
            </section>
          )}

          {/* 04. Reels Studio */}
          <section className="glass-tech p-6 sm:p-8 rounded-xl border-purple-500/20">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <h2 className="text-xl sm:text-2xl font-bold flex items-center gap-2 text-white">
                <span className="text-zinc-500 font-mono text-base">04.</span> Reels Caption Studio
              </h2>
              <span className="px-2.5 py-1 rounded bg-purple-500/10 text-purple-300 text-[10px] font-mono uppercase tracking-wider border border-purple-500/20">
                11 Templates
              </span>
            </div>
            <p className="text-zinc-400 text-sm mb-6 max-w-2xl">
              Preview word-by-word animated captions, edit transcript tokens inline, fine-tune sync offset, and export synced SRT/VTT subtitles or captioned MP4 video.
            </p>
            {job.notesMode === "gemini_youtube" ? (
              <p className="text-amber-200/80 text-sm">This fast analysis did not create a transcript or download the source. To edit captions or export SRT, VTT, or MP4, upload the video or choose “Download and process video” from the home page.</p>
            ) : (
              <Link
                to={`/reels/${job.jobId}`}
                className="btn-primary-tech inline-flex items-center gap-2 px-5 py-2.5 text-xs"
              >
                <Sparkles size={14} />
                <span>Open Reels Editor</span>
              </Link>
            )}
          </section>
        </div>
      </main>

      <Footer />
    </div>
  );
}
