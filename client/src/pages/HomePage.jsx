import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import Header from "../components/Header";
import HeroCinematic from "../components/HeroCinematic";
import UploadBox from "../components/UploadBox";
import FeaturesSection from "../components/FeaturesSection";
import Footer from "../components/Footer";
import { uploadVideo, submitBrowserMedia, submitYouTubeUrl, analyzeYouTubeUrl, getPublicGuestSession } from "../api/client";
import { extractBrowserMedia } from "../media/browserMedia";
import { IS_VERCEL, PUBLIC_DEMO, PUBLIC_GUEST } from "../config";

export default function HomePage() {
  const navigate = useNavigate();
  const [welcome, setWelcome] = useState(() => {
    if (!PUBLIC_GUEST) return false;
    try { return sessionStorage.getItem("studysnap-welcomed") !== "1"; } catch { return true; }
  });
  const [guestLimits, setGuestLimits] = useState(null);
  const [guestSessionError, setGuestSessionError] = useState("");
  const [guestAttempt, setGuestAttempt] = useState(0);
  const [guestReady, setGuestReady] = useState(!PUBLIC_GUEST);

  useEffect(() => {
    if (!PUBLIC_GUEST) return undefined;
    const controller = new AbortController();
    let active = true;
    getPublicGuestSession(controller.signal)
      .then((session) => {
        if (active) {
          setGuestLimits(session?.limits || null);
          setGuestReady(true);
          setGuestSessionError("");
        }
      })
      .catch((error) => {
        if (active) setGuestSessionError(error.message || "Guest processing is temporarily unavailable.");
      });
    return () => { active = false; controller.abort(); };
  }, [guestAttempt]);

  function dismissWelcome() {
    try { sessionStorage.setItem("studysnap-welcomed", "1"); } catch { /* Optional storage. */ }
    setWelcome(false);
  }

  if (welcome) return (
    <main className="welcome-screen" aria-labelledby="welcome-title">
      <div className="welcome-stars" aria-hidden="true"><span /><span /><span /><span /><span /><span /></div>
      <div className="welcome-content">
        <p className="welcome-brand">STUDYSNAP <span>✦</span> YOUR LEARNING SPACE</p>
        <h1 id="welcome-title">Knowledge <em>in motion.</em></h1>
        <p className="welcome-description">Make space for ideas that stay with you.</p>
        <div className="welcome-actions">
          <button autoFocus type="button" className="welcome-primary" onClick={dismissWelcome}>Enter StudySnap <span aria-hidden="true">↗</span></button>
          <Link to="/status/demo-lecture" className="welcome-secondary" onClick={dismissWelcome}>Explore sample lecture <span aria-hidden="true">→</span></Link>
        </div>
      </div>
      <button className="welcome-skip" type="button" onClick={dismissWelcome}>Skip intro <span aria-hidden="true">→</span></button>
      <p className="welcome-footer">A LITTLE CLARITY GOES A LONG WAY</p>
    </main>
  );

  async function handleSubmit(payload) {
    const data = payload.file
      ? payload.mode === "browser"
        ? await submitBrowserMedia({
            ...(await extractBrowserMedia(payload.file, {
              signal: payload.signal,
              splitAudio: IS_VERCEL,
              onProgress: ({ stage, completed, total }) => payload.onProgress?.(stage === "frames"
                ? `Extracting frames ${completed}/${total}`
                : completed === 0
                  ? "Starting compressed audio extraction…"
                  : `Compressing audio ${Math.round(completed * 100)}%…`),
            })),
            originalFileName: payload.file.name,
            sourceBytes: payload.file.size,
            sourceFingerprint: `${payload.file.name}|${payload.file.size}|${payload.file.lastModified}`,
          }, {
            signal: payload.signal,
            onProgress: (message) => payload.onProgress?.(message),
          })
        : await uploadVideo(payload.file, { signal: payload.signal })
      : payload.mode === "gemini"
        ? await analyzeYouTubeUrl(payload.url)
        : await submitYouTubeUrl(payload.url);

    if (!data.jobId) {
      throw new Error("Server did not return a job ID.");
    }
    navigate(`/status/${data.jobId}`);
  }

  return (
    <div className="min-h-screen relative pb-0 overflow-x-hidden bg-depth">
      <div className="bg-grain opacity-20" />
      <div className="relative z-10">
        <Header />
        <main className="container mx-auto px-4 pb-16">
          <HeroCinematic publicGuest={PUBLIC_GUEST} />
          {PUBLIC_DEMO ? (
            <section id="upload-section" className="glass-tech max-w-2xl mx-auto rounded-2xl border border-indigo-400/20 p-6 sm:p-8 text-center">
              <p className="text-xs font-mono uppercase tracking-widest text-indigo-300 mb-3">Recruiter Demo · Sample Data</p>
              <h2 className="text-xl sm:text-2xl font-bold text-white mb-3">Explore a completed sample lecture</h2>
              <p className="text-sm text-zinc-400 max-w-xl mx-auto mb-6">Open bundled RAG notes, review the sample flashcards, or edit and export sample captions. Processing, uploads, and live AI are intentionally disabled on this public site.</p>
              <Link to="/status/demo-lecture" className="btn-primary-tech inline-flex px-6 py-3 text-xs font-bold uppercase tracking-wide">Open Sample Lecture</Link>
            </section>
          ) : (
            <>
              {PUBLIC_GUEST && (
                <div className="max-w-2xl mx-auto mb-4 rounded-xl border border-indigo-400/20 bg-indigo-500/5 p-4 text-xs text-zinc-300">
                  <p>Use your own video or a public YouTube URL. Video frames and compressed audio are prepared in your browser; the source video is not uploaded.</p>
                  {guestLimits && Number.isFinite(guestLimits.maxVideoBytes) && (
                    <p className="mt-2 text-indigo-200/80">
                      Guest limits: {Math.floor(guestLimits.maxVideoBytes / (1024 * 1024))} MB per source, {guestLimits.maxDurationSeconds} seconds per video, {guestLimits.dailyJobsPerGuest} jobs per day.
                    </p>
                  )}
                  {!guestReady && !guestSessionError && <p role="status" className="mt-2 text-indigo-200">Waking up AI services. This may take up to three minutes; the bundled sample is ready to explore.</p>}
                  {guestSessionError && <div role="alert" className="mt-2 text-amber-200"><p>{guestSessionError} The bundled sample remains available.</p><button type="button" className="mt-2 underline" onClick={() => { setGuestSessionError(""); setGuestAttempt((value) => value + 1); }}>Retry</button></div>}
                </div>
              )}
              {guestReady && <UploadBox onSubmit={handleSubmit} buttonText="Generate Study Pack" enableBrowserFirst maxSizeMb={guestLimits?.maxVideoBytes ? guestLimits.maxVideoBytes / (1024 * 1024) : undefined} />}
              {PUBLIC_GUEST && (
                <p className="max-w-2xl mx-auto mt-4 text-center text-xs text-zinc-400">
                  Prefer to explore first?{" "}
                  <Link to="/status/demo-lecture" className="text-indigo-300 underline underline-offset-2 hover:text-white">
                    Open the bundled sample lecture — no AI request required
                  </Link>
                </p>
              )}
            </>
          )}
          <FeaturesSection />
        </main>
        <Footer />
      </div>
    </div>
  );
}
