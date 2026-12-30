import React, { useRef, useState } from "react";
import { Upload, Link as LinkIcon, X, ArrowRight, Loader2, AlertCircle } from "lucide-react";
import { IS_VERCEL } from "../config";

export default function UploadBox({ onSubmit, buttonText = "Generate Study Pack", allowGeminiYouTube = true, enableBrowserFirst = false, maxSizeMb }) {
  const [file, setFile] = useState(null);
  const [url, setUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [progressText, setProgressText] = useState("");
  const uploadAbort = useRef(null);
  const maxUploadMb = Number.isFinite(Number(maxSizeMb)) && Number(maxSizeMb) > 0
    ? Number(maxSizeMb)
    : IS_VERCEL ? 120 : 500;

  const handleFileChange = (e) => {
    const selected = e.target.files?.[0];
    if (!selected) return;
    setError("");
    if (selected.size > maxUploadMb * 1024 * 1024) {
      setError(`Video file exceeds the ${maxUploadMb} MB guest upload limit.`);
      return;
    }
    setFile(selected);
    setUrl("");
  };

  const handleSubmit = async (mode = "full") => {
    if (!file && !url.trim()) return;
    setError("");

    if (!file) {
      try {
        const parsed = new URL(url.trim());
        if (!/^(https?:)$/.test(parsed.protocol)) {
          throw new Error("Only http:// or https:// URLs are supported.");
        }
      } catch {
        setError("Please enter a valid YouTube URL.");
        return;
      }
    }

    setLoading(true);
    setProgressText(mode === "browser" ? "Preparing browser media…" : "Uploading video…");
    const controller = file ? new AbortController() : null;
    uploadAbort.current = controller;
    try {
      await onSubmit(file
        ? { file, signal: controller.signal, mode, onProgress: setProgressText }
        : { url: url.trim(), mode });
    } catch (err) {
      setError(err.name === "AbortError"
        ? "Upload canceled. If the server accepted it before cancellation, check Job History."
        : err.message || "Upload failed. Check that the backend server is running.");
    } finally {
      uploadAbort.current = null;
      setLoading(false);
      setProgressText("");
    }
  };

  return (
    <div id="upload-section" className="w-full max-w-2xl mx-auto">
      <div className="glass-tech rounded-xl overflow-hidden relative group">
        <div className="bg-white/5 border-b border-white/5 px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-2 h-2 rounded-full bg-indigo-400" />
            <span className="text-xs font-mono text-zinc-400">INPUT_STREAM</span>
          </div>
          <span className="text-[10px] font-mono text-zinc-600">MP4 · MOV · MKV · WEBM</span>
        </div>

        <div className="p-6 sm:p-8">
          <div className="relative mb-6">
            <label htmlFor="video-url-input" className="sr-only">
              YouTube video URL
            </label>
            <div className="absolute left-4 top-1/2 -translate-y-1/2 text-zinc-500">
              <LinkIcon size={16} />
            </div>
            <input
              id="video-url-input"
              type="url"
              placeholder="Paste a public YouTube URL..."
              value={url}
              onChange={(e) => {
                setUrl(e.target.value);
                setError("");
                if (e.target.value) setFile(null);
              }}
              className="w-full bg-black/40 border border-white/10 rounded-lg py-3.5 pl-12 pr-4 text-sm font-mono text-white placeholder:text-zinc-600 focus:outline-none focus:border-indigo-500/60 focus:ring-1 focus:ring-indigo-500/50 transition-all"
            />
          </div>

          <div className="flex items-center gap-4 mb-6">
            <div className="h-px bg-white/5 flex-1" />
            <span className="text-[10px] font-mono text-zinc-600 uppercase tracking-widest">
              OR UPLOAD SOURCE
            </span>
            <div className="h-px bg-white/5 flex-1" />
          </div>

          <div className="relative border border-dashed border-white/15 rounded-lg bg-white/[0.02] hover:bg-white/[0.04] transition-colors group/drop focus-within:border-indigo-500/60">
            <input
              aria-label="Upload video file"
              type="file"
              accept="video/mp4,video/quicktime,video/x-matroska,video/webm,video/*"
              onChange={handleFileChange}
              className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
            />
            <div className="p-8 sm:p-10 flex flex-col items-center justify-center text-center">
              <div className="w-12 h-12 rounded-full bg-zinc-900 border border-white/10 flex items-center justify-center mb-4 group-hover/drop:border-indigo-500/50 transition-colors">
                <Upload size={20} className="text-zinc-400 group-hover/drop:text-indigo-400 transition-colors" />
              </div>
              <p className="text-sm text-zinc-300 font-medium mb-1">Drop video file here or click to browse</p>
              <p className="text-xs text-zinc-600 font-mono">MP4, MOV, MKV, WEBM (max {maxUploadMb} MB)</p>
            </div>
          </div>

          {file && (
            <div className="mt-4 p-3 bg-indigo-500/10 border border-indigo-500/20 rounded-lg flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded bg-indigo-500/20 flex items-center justify-center shrink-0">
                  <span className="text-[10px] font-bold text-indigo-300 uppercase">
                    {file.name.split(".").pop()?.slice(0, 4) || "VID"}
                  </span>
                </div>
                <div className="text-left min-w-0">
                  <p className="text-sm font-medium text-white truncate">{file.name}</p>
                  <p className="text-[10px] text-indigo-300 font-mono">
                    {(file.size / 1024 / 1024).toFixed(2)} MB
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Remove selected file"
                onClick={() => setFile(null)}
                className="p-1.5 hover:bg-white/10 rounded cursor-pointer shrink-0"
              >
                <X size={14} className="text-zinc-400" />
              </button>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="mt-4 p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-red-200 text-xs flex items-start gap-2"
            >
              <AlertCircle size={15} className="text-red-400 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="mt-6">
            {file && enableBrowserFirst ? (
              <div className={IS_VERCEL ? "grid gap-3" : "grid gap-3 sm:grid-cols-2"}>
                <button type="button" onClick={() => handleSubmit("browser")} disabled={loading}
                  className="w-full btn-primary-tech py-3.5 flex flex-col items-center justify-center gap-1 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer">
                  <span>{loading ? progressText : "Browser-first study pack"}</span>
                  <span className="text-[10px] font-mono font-normal opacity-75">Frames and split audio go to bounded serverless calls</span>
                </button>
                {!IS_VERCEL && <button type="button" onClick={() => handleSubmit("full")} disabled={loading}
                  className="w-full btn-tech py-3.5 flex flex-col items-center justify-center gap-1 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer">
                  <span>{loading ? "Uploading source video…" : "Full server processing"}</span>
                  <span className="text-[10px] font-mono font-normal opacity-75">Keeps source video for captioned MP4 export</span>
                </button>}
                {IS_VERCEL && <p className="mt-3 text-xs text-amber-200/80">Browser mode keeps the original local. Re-select it in Reels Studio for a local captioned MP4 export.</p>}
              </div>
            ) : !file && url.trim() && allowGeminiYouTube ? (
              <div className={IS_VERCEL ? "grid gap-3" : "grid gap-3 sm:grid-cols-2"}>
                <button
                  type="button"
                  onClick={() => handleSubmit("gemini")}
                  disabled={loading}
                  className="w-full btn-primary-tech py-3.5 flex flex-col items-center justify-center gap-1 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  <span>{loading ? progressText || "Starting analysis…" : "Analyze with Gemini"}</span>
                  <span className="text-[10px] font-mono font-normal opacity-75">Public videos · no download · notes and flashcards</span>
                </button>
                {!IS_VERCEL && <button
                  type="button"
                  onClick={() => handleSubmit("full")}
                  disabled={loading}
                  className="w-full btn-tech py-3.5 flex flex-col items-center justify-center gap-1 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  <span>Download and process video</span>
                  <span className="text-[10px] font-mono font-normal opacity-75">Full media pipeline · captions and slide PDF</span>
                </button>}
              </div>
            ) : (
            <button
              type="button"
              onClick={handleSubmit}
              disabled={loading || (!file && !url.trim())}
              className="w-full btn-primary-tech py-3.5 flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              {loading ? (
                <>
                  <Loader2 size={18} className="animate-spin" />
                  <span className="font-mono">{progressText || "UPLOADING..."}</span>
                </>
              ) : (
                <>
                  <span>{buttonText}</span>
                  <ArrowRight size={16} />
                </>
              )}
            </button>
            )}
            {loading && uploadAbort.current && (
              <button
                type="button"
                onClick={() => uploadAbort.current?.abort()}
                className="mt-3 w-full rounded-lg border border-white/15 px-4 py-2 text-xs text-zinc-300 hover:bg-white/5 cursor-pointer"
              >
                Cancel upload
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
