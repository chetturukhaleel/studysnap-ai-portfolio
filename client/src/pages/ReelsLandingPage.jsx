import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Sparkles, Zap, Subtitles, Palette, Play } from "lucide-react";
import { IS_VERCEL, PUBLIC_DEMO, PUBLIC_GUEST } from "../config";
import UploadBox from "../components/UploadBox";
import Header from "../components/Header";
import Footer from "../components/Footer";
import { uploadVideo, submitBrowserMedia, submitYouTubeUrl } from "../api/client";
import { extractBrowserAudio } from "../media/browserMedia";

const STYLES = [
  { id: "hormozi", name: "Hormozi" },
  { id: "devin", name: "Devin" },
  { id: "beast", name: "Beast" },
  { id: "neon", name: "Neon" },
  { id: "glitch", name: "Glitch" },
  { id: "minimal", name: "Minimal" },
  { id: "gradient", name: "Gradient" },
  { id: "fire", name: "Fire" },
  { id: "ice", name: "Ice" },
  { id: "gold", name: "Gold" },
  { id: "retro", name: "Retro" },
];

export default function ReelsLandingPage() {
  const [activeStyle, setActiveStyle] = useState("hormozi");
  const navigate = useNavigate();

  async function handleSubmit(payload) {
    let data;
    if (payload.file && (IS_VERCEL || PUBLIC_GUEST)) {
      const media = await extractBrowserAudio(payload.file, {
        signal: payload.signal,
        onProgress: ({ completed = 0, total = 1 } = {}) => payload.onProgress?.(
          completed === 0 ? "Preparing local audio…" : `Compressing audio ${Math.round((completed / total) * 100)}%…`,
        ),
      });
      data = await submitBrowserMedia({
        ...media,
        sourceBytes: payload.file.size,
        sourceFingerprint: `${payload.file.name}|${payload.file.size}|${payload.file.lastModified}`,
      }, {
        signal: payload.signal,
        onProgress: (message) => payload.onProgress?.(message),
      });
    } else if (payload.file) {
      data = await uploadVideo(payload.file, { signal: payload.signal });
    } else if (IS_VERCEL) {
      throw new Error("Reels needs real word-timed audio. This protected cloud service cannot download YouTube media; upload an authorized local video file to create captions.");
    } else {
      data = await submitYouTubeUrl(payload.url);
    }
    if (!data.jobId) throw new Error("Server did not return a job ID.");
    navigate(`/reels/${data.jobId}`);
  }

  return (
    <div className="min-h-screen relative bg-depth overflow-x-hidden">
      <div className="bg-grain opacity-20" />
      <div className="relative z-10">
        <Header />

        <main className={`container mx-auto px-4 ${(PUBLIC_DEMO || PUBLIC_GUEST) ? "pt-40" : "pt-32"} pb-16`}>
          <div className="text-center max-w-4xl mx-auto mb-16">
            <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-purple-500/10 border border-purple-500/20 text-purple-300 text-xs font-bold uppercase tracking-wider mb-6">
              <Sparkles size={14} />
              <span>Reels Caption Studio</span>
            </div>

            <h1 className="text-4xl sm:text-6xl font-black text-white mb-6 tracking-tight leading-tight">
              Turn Any Clip into <br />
              <span className="text-transparent bg-clip-text bg-gradient-to-r from-purple-400 via-pink-500 to-amber-400">
                Synced Captions
              </span>
            </h1>

            <p className="text-lg text-zinc-400 max-w-2xl mx-auto mb-8">
              Word-level Whisper timestamps, 11 animated caption styles, inline transcript editing, manual sync offset, and instant SRT/VTT export.
            </p>

            <div className="mb-12">
              <Link
                to="/reels/demo-lecture"
                className="btn-tech inline-flex items-center gap-2 px-5 py-2.5 text-xs text-purple-300 border-purple-500/30 hover:border-purple-400"
              >
                <Play size={13} />
                <span>Open Sample Caption Editor</span>
              </Link>
            </div>

            {PUBLIC_DEMO ? (
              <div className="mb-20 glass-tech max-w-2xl mx-auto rounded-xl p-5 text-sm text-zinc-300">
                Sample captions use bundled estimated timings. Local caption edits and SRT/VTT downloads are available; transcript generation and server upload are disabled.
              </div>
            ) : (
              <div className="mb-20">
                <UploadBox onSubmit={handleSubmit} buttonText="Open in Reels Studio" allowGeminiYouTube={false} />
              </div>
            )}

            <div className="max-w-5xl mx-auto mb-16">
              <div className="flex items-center justify-center gap-2 mb-8">
                <Palette className="text-purple-400" size={20} />
                <h2 className="text-2xl font-bold text-white">Preview Caption Styles</h2>
              </div>

              <div className="grid md:grid-cols-2 gap-8 items-center">
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {STYLES.map((s) => (
                    <button
                      type="button"
                      key={s.id}
                      onClick={() => setActiveStyle(s.id)}
                      className={`h-14 rounded-xl border transition-all cursor-pointer ${
                        activeStyle === s.id
                          ? "border-purple-500 bg-purple-500/15 ring-1 ring-purple-500"
                          : "border-white/10 bg-white/5 hover:border-white/30"
                      }`}
                    >
                      <span className={`text-sm font-bold ${getStyleClass(s.id)}`}>{s.name}</span>
                    </button>
                  ))}
                </div>

                <div className="aspect-video bg-zinc-900 rounded-2xl border border-white/10 relative overflow-hidden flex items-center justify-center p-6">
                  <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,_var(--tw-gradient-stops))] from-purple-900/20 via-black to-black" />
                  <div className="relative z-10 text-center">
                    <div className={`text-4xl sm:text-5xl transition-all duration-300 ${getStyleClass(activeStyle)}`}>
                      SYNCED CAPTIONS
                    </div>
                    <p className="mt-4 text-zinc-500 font-mono text-xs uppercase tracking-widest">
                      {STYLES.find((s) => s.id === activeStyle)?.name} style
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="grid md:grid-cols-3 gap-6 max-w-5xl mx-auto">
            {[
              {
                icon: <Zap className="text-yellow-400" />,
                title: "Word-Level Sync",
                desc: "Uses Groq Whisper Large v3 timestamps with a ±1s manual offset slider.",
              },
              {
                icon: <Subtitles className="text-cyan-400" />,
                title: "Portable SRT / VTT",
                desc: "Export clean, offset-adjusted subtitle files ready for YouTube, Premiere, or CapCut.",
              },
              {
                icon: <Sparkles className="text-purple-400" />,
                title: "Inline Editing",
                desc: "Double-click any word in the transcript to fix spelling and click to seek.",
              },
            ].map((f, i) => (
              <div key={i} className="p-7 rounded-2xl bg-white/[0.04] border border-white/10">
                <div className="w-11 h-11 rounded-xl bg-white/5 flex items-center justify-center mb-5">
                  {f.icon}
                </div>
                <h3 className="text-lg font-bold text-white mb-2">{f.title}</h3>
                <p className="text-zinc-400 text-sm leading-relaxed">{f.desc}</p>
              </div>
            ))}
          </div>
        </main>

        <Footer />
      </div>
    </div>
  );
}

function getStyleClass(style) {
  switch (style) {
    case "hormozi":
      return "font-black uppercase italic text-yellow-400 drop-shadow-[0_4px_4px_rgba(0,0,0,0.85)]";
    case "devin":
      return "font-bold font-sans text-white tracking-tight";
    case "beast":
      return "font-black uppercase text-red-500 drop-shadow-[3px_3px_0px_rgba(0,0,0,1)]";
    case "neon":
      return "font-mono font-bold text-cyan-300 drop-shadow-[0_0_12px_rgba(34,211,238,0.8)]";
    case "glitch":
      return "font-mono font-bold text-green-400 tracking-widest uppercase";
    case "minimal":
      return "font-medium text-zinc-200";
    case "gradient":
      return "font-black uppercase bg-gradient-to-r from-purple-400 via-pink-500 to-purple-500 bg-clip-text text-transparent";
    case "fire":
      return "font-black uppercase text-orange-400 drop-shadow-[0_0_12px_rgba(255,107,0,0.7)]";
    case "ice":
      return "font-bold text-sky-300 drop-shadow-[0_0_12px_rgba(0,217,255,0.7)]";
    case "gold":
      return "font-black uppercase text-amber-300";
    case "retro":
      return "font-black text-pink-400 drop-shadow-[2px_2px_0px_#000]";
    default:
      return "font-bold text-white";
  }
}
