import { useEffect, useState, useRef, useMemo } from "react";
import { Link, useParams } from "react-router-dom";
import {
  Play,
  Pause,
  Download,
  Palette,
  Sparkles,
  Edit3,
  Clock,
  ArrowLeft,
  AlertCircle,
  Subtitles,
} from "lucide-react";
import { PUBLIC_DEMO, PUBLIC_GUEST, toAssetUrl } from "../config";
import { normalizePreviewWords, createCaptionChunks } from "../utils/captionTiming";
import { exportCaptionedVideo } from "../media/captionedVideoExport";
import {
  getJobStatus,
  getExportCapabilities,
  startVideoExport,
  getExportStatus,
  downloadSubtitleFile,
  saveCaptionDraft,
} from "../api/client";

const STYLES = [
  { id: "hormozi", name: "Hormozi", color: "#FACC15" },
  { id: "devin", name: "Devin", color: "#FFFFFF" },
  { id: "beast", name: "Beast", color: "#FF0000" },
  { id: "neon", name: "Neon", color: "#00FFFF" },
  { id: "glitch", name: "Glitch", color: "#00FF00" },
  { id: "minimal", name: "Minimal", color: "#E5E5E5" },
  { id: "gradient", name: "Gradient", color: "#A855F7" },
  { id: "fire", name: "Fire", color: "#FF6B00" },
  { id: "ice", name: "Ice", color: "#00D9FF" },
  { id: "gold", name: "Gold", color: "#FFD700" },
  { id: "retro", name: "Retro", color: "#FF1493" },
];

export default function ReelsPage() {
  const { jobId } = useParams();
  const [job, setJob] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [videoUrl, setVideoUrl] = useState(null);
  const [localSourceUrl, setLocalSourceUrl] = useState(null);
  const [reselectedSource, setReselectedSource] = useState(null);
  const [localSourceReady, setLocalSourceReady] = useState(false);
  const [videoAspect, setVideoAspect] = useState(9 / 16);
  const [seekTime, setSeekTime] = useState(0);
  const [words, setWords] = useState([]);
  const [syncOffset, setSyncOffset] = useState(0);
  const chunks = useMemo(() => createCaptionChunks(normalizePreviewWords(words, syncOffset)), [words, syncOffset]);
  const [currentChunk, setCurrentChunk] = useState(null);
  const [activeWordIndex, setActiveWordIndex] = useState(-1);
  const [isPlaying, setIsPlaying] = useState(false);
  const [demoTime, setDemoTime] = useState(0);
  const [style, setStyle] = useState("hormozi");
  const [textColor, setTextColor] = useState("#FACC15");
  const [fontSize, setFontSize] = useState(40);
  const [yPos, setYPos] = useState(68);
  const [editingWordIdx, setEditingWordIdx] = useState(null);
  const [selectedWordIdx, setSelectedWordIdx] = useState(null);
  const [wordDraft, setWordDraft] = useState(null);
  const [isExporting, setIsExporting] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);
  const [notice, setNotice] = useState("");
  const [canBurnMp4, setCanBurnMp4] = useState(true);
  const [isUsingFakeTimestamps, setIsUsingFakeTimestamps] = useState(false);
  const videoRef = useRef(null);
  const exportControllerRef = useRef(null);
  const displayVideoUrl = localSourceUrl || videoUrl;

  useEffect(() => () => {
    if (localSourceUrl) URL.revokeObjectURL(localSourceUrl);
    exportControllerRef.current?.abort();
  }, [localSourceUrl]);

  useEffect(() => {
    setLoading(true);
    setError("");
    setJob(null);
    setVideoUrl(null);
    setWords([]);
    setLocalSourceUrl(null);
    setReselectedSource(null);
    setLocalSourceReady(false);
    setCurrentChunk(null);
    setIsPlaying(false);
  }, [jobId]);

  useEffect(() => {
    getExportCapabilities()
      .then((cap) => setCanBurnMp4(Boolean(cap.burnedCaptions)))
      .catch(() => {});
  }, []);

  useEffect(() => {
    let active = true;
    let timeoutId = null;
    let retryDelay = 3000;

    async function fetchJob() {
      try {
        const summary = await getJobStatus(jobId, { summary: true });
        retryDelay = 3000;
        if (!active) return;
        let current = summary.job;
        if (current && ["done", "partial", "failed"].includes(current.status)) {
          const complete = await getJobStatus(jobId);
          if (!active) return;
          current = complete.job;
        }
        setJob(current);

        if (current?.filePath) {
          setVideoUrl(toAssetUrl(current.filePath));
        }

        if (current?.captionDraft?.words?.length > 0 || current?.transcriptionData?.words?.length > 0) {
          const draft = current.captionDraft;
          const w = draft?.words?.length ? draft.words : current.transcriptionData.words;
          if (draft?.words?.length) {
            setStyle(draft.style);
            setTextColor(draft.textColor);
            setFontSize(draft.fontSize);
            setYPos(draft.yPos);
            setSyncOffset(draft.syncOffset);
          }
          setWords(w);
          setIsUsingFakeTimestamps(!current?.transcriptionData?.words?.length);
          setLoading(false);
          return;
        } else if (current?.transcript) {
          setIsUsingFakeTimestamps(true);
          const fakeWords = current.transcript.split(/\s+/).map((word, i) => ({
            word,
            start: i * 0.4,
            end: i * 0.4 + 0.4,
          }));
          setWords(fakeWords);
          setLoading(false);
          return;
        }

        if (current?.status === "failed") {
          setLoading(false);
          return;
        } else if (["done", "partial"].includes(current?.status) && !current?.captionDraft?.words?.length && !current?.transcript && !current?.transcriptionData?.words?.length) {
          setError("This job has no transcript available for captions. Check the job status for details and try again.");
          setLoading(false);
          return;
        }
        timeoutId = setTimeout(fetchJob, 3000);
      } catch (err) {
        if (!active) return;
        setError(err.message || "Failed to load job");
        setLoading(false);
        if ([400, 404, 503].includes(err.status)) return;
        timeoutId = setTimeout(fetchJob, retryDelay);
        retryDelay = Math.min(retryDelay * 2, 15_000);
      }
    }

    fetchJob();
    return () => {
      active = false;
      if (timeoutId) clearTimeout(timeoutId);
    };
  }, [jobId]);

  // Sync captions with real video OR simulated timeline for Sample Mode
  useEffect(() => {
    if (!chunks.length) return;

    const updateForTime = (rawTime) => {
      const t = rawTime;
      const activeC = chunks.find((c) => t >= c.start && t <= c.end) || null;
      const visibleWords = activeC ? activeC.words.filter((word) => t >= word.start) : [];
      setCurrentChunk(activeC ? { ...activeC, visibleWords } : null);
      if (activeC) {
        const activeWord = visibleWords.find((word) => t >= word.start && t < word.end);
        setActiveWordIndex(activeWord?.sourceIndex ?? -1);
      } else {
        setActiveWordIndex(-1);
      }
    };

    if (!displayVideoUrl) {
      updateForTime(demoTime);
      return;
    }

    let frameId;
    const tick = () => {
      if (videoRef.current) {
        updateForTime(videoRef.current.currentTime);
      }
      if (isPlaying) frameId = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(frameId);
  }, [isPlaying, chunks, displayVideoUrl, demoTime, seekTime]);

  // Virtual playback timer for Demo Mode (no source MP4)
  useEffect(() => {
    if (displayVideoUrl || !isPlaying || !chunks.length) return;
    const maxEnd = chunks[chunks.length - 1].end + 0.5;
    const startWall = performance.now();
    const startPos = demoTime >= maxEnd ? 0 : demoTime;
    let raf;
    const step = (now) => {
      const next = startPos + (now - startWall) / 1000;
      if (next >= maxEnd) {
        setDemoTime(0);
        setIsPlaying(false);
        return;
      }
      setDemoTime(next);
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [displayVideoUrl, isPlaying, chunks.length]);

  const togglePlay = () => {
    if (displayVideoUrl && videoRef.current) {
      if (videoRef.current.paused) {
        videoRef.current.play();
        setIsPlaying(true);
      } else {
        videoRef.current.pause();
        setIsPlaying(false);
      }
    } else {
      setIsPlaying((p) => !p);
    }
  };

  const seekTo = (t) => {
    if (displayVideoUrl && videoRef.current) {
      videoRef.current.currentTime = t;
    } else {
      setDemoTime(t);
    }
  };

  const openWordEditor = (idx) => {
    const word = words[idx];
    if (!word) return;
    setSelectedWordIdx(idx);
    setEditingWordIdx(idx);
    setWordDraft({ word: word.word, start: String(word.start), end: String(word.end) });
  };

  const handleWordEdit = () => {
    const idx = editingWordIdx;
    const trimmed = wordDraft?.word.trim() || "";
    const start = Number(wordDraft?.start);
    const end = Number(wordDraft?.end);
    if (!trimmed || trimmed.length > 200 || !wordDraft?.start.trim() || !wordDraft?.end.trim() || !Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start ||
        (idx > 0 && start < words[idx - 1].end) || (idx < words.length - 1 && end > words[idx + 1].start)) {
      setNotice("Enter a word and valid times that do not overlap adjacent words.");
      return;
    }
    const updated = words.map((w, i) => (i === idx ? { ...w, word: trimmed, start, end } : w));
    setWords(updated);
    setEditingWordIdx(null);
    setWordDraft(null);
    setNotice("Word updated. Save caption edits to keep your changes.");
  };

  const handleDownloadSubs = async (format) => {
    setNotice("");
    try {
      await downloadSubtitleFile({ jobId, words, format, syncOffset });
    } catch (err) {
      setNotice(err.message || "Could not export subtitles");
    }
  };

  const handleSave = async () => {
    setNotice("");
    setIsSaving(true);
    try {
      await saveCaptionDraft(jobId, { words, style, textColor, fontSize, yPos, syncOffset });
      setNotice(job?.isDemo ? "Sample caption edits saved in this browser." : "Caption edits saved to this job.");
    } catch (err) {
      setNotice(err.message || "Could not save caption edits");
    } finally {
      setIsSaving(false);
    }
  };

  const handleExportMp4 = async () => {
    setNotice("");
    if (reselectedSource) {
      const controller = new AbortController();
      exportControllerRef.current = controller;
      setIsExporting(true);
      setExportProgress(0);
      try {
        const output = await exportCaptionedVideo({
          file: reselectedSource,
          videoElement: videoRef.current,
          expectedDurationSeconds: job?.sourceDurationSeconds,
          words: normalizePreviewWords(words, syncOffset),
          settings: { style, fontSize, yPos, textColor },
          signal: controller.signal,
          onProgress: setExportProgress,
        });
        const url = URL.createObjectURL(output);
        const link = document.createElement("a");
        link.href = url;
        link.download = `${(reselectedSource.name || "studysnap-captions").replace(/\.[^.]+$/, "").replace(/[^a-z0-9._-]/gi, "_")}-captioned.mp4`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setNotice(`Captioned MP4 exported locally (${(output.size / (1024 * 1024)).toFixed(1)} MB). Original source stayed on this device.`);
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
      } catch (err) {
        if (err.name === "AbortError") setNotice("Local video export canceled. Your source and saved captions are unchanged.");
        else setNotice(err.message || "Local caption export failed");
      } finally {
        exportControllerRef.current = null;
        setIsExporting(false);
        setExportProgress(0);
      }
      return;
    }
    if (!displayVideoUrl) {
      setNotice(job?.processingMode === "browser"
        ? "Browser-first processing kept the source video on your device. Reselect the original video below to create a local captioned MP4."
        : "Sample mode has no source video file. Download the synced .SRT or .VTT subtitle file below.");
      return;
    }
    if (!canBurnMp4) {
      setNotice("This server's FFmpeg build lacks libass for burned-in MP4 export. Use .SRT / .VTT export instead.");
      return;
    }

    setIsExporting(true);
    setExportProgress(0);
    try {
      const { exportId } = await startVideoExport({
        jobId,
        words,
        style,
        fontSize,
        yPos,
        textColor,
        syncOffset,
      });

      const pollId = setInterval(async () => {
        try {
          const status = await getExportStatus(exportId);
          if (status.status === "processing") {
            setExportProgress(status.progress || 0);
          } else if (status.status === "completed") {
            clearInterval(pollId);
            setExportProgress(100);
            window.location.href = toAssetUrl(`/api/process/export/download/${exportId}`);
            setTimeout(() => {
              setIsExporting(false);
              setExportProgress(0);
            }, 1500);
          } else if (status.status === "failed") {
            clearInterval(pollId);
            setIsExporting(false);
            setNotice(status.error || "Video export failed");
          }
        } catch (err) {
          clearInterval(pollId);
          setIsExporting(false);
          setNotice(err.message || "Export polling failed");
        }
      }, 1000);
    } catch (err) {
      setIsExporting(false);
      setNotice(err.message || "Failed to start export");
    }
  };

  const handleSourceReselect = (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    setNotice("");
    setLocalSourceReady(false);
    if (!file) return;
    if (!file.type.startsWith("video/")) {
      setNotice("Choose the original video file for this caption job.");
      return;
    }
    const nextUrl = URL.createObjectURL(file);
    setLocalSourceUrl((currentUrl) => {
      if (currentUrl) URL.revokeObjectURL(currentUrl);
      return nextUrl;
    });
    setReselectedSource(file);
  };

  const handleCancelExport = () => exportControllerRef.current?.abort();

  if (loading) {
    return (
      <div className="min-h-screen bg-black flex flex-col items-center justify-center text-white gap-3">
        <div className="w-10 h-10 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin" />
        <p className="text-sm font-mono text-zinc-400">Loading Reels editor...</p>
      </div>
    );
  }

  if (error || !job) {
    return (
      <div className="min-h-screen bg-black text-white flex flex-col items-center justify-center p-6 gap-4 text-center">
        <AlertCircle size={32} className="text-red-400" />
        <p className="text-zinc-300">{error || "Job not found"}</p>
        <Link to="/reels-creator" className="btn-primary-tech px-5 py-2 text-xs">
          Back to Reels Studio
        </Link>
      </div>
    );
  }

  if (job.status === "failed") {
    return (
      <div className="min-h-screen bg-black flex flex-col items-center justify-center text-red-400 gap-4 p-6 text-center">
        <AlertCircle size={36} />
        <h1 className="text-xl font-bold text-white">Processing Failed</h1>
        <p className="text-zinc-400 max-w-md font-mono text-xs bg-zinc-900 p-4 rounded border border-red-900/60">
          {job.error || "Unknown error occurred"}
        </p>
        <Link to="/reels-creator" className="btn-primary-tech px-5 py-2 text-xs">
          Try Another Video
        </Link>
      </div>
    );
  }

  return (
    <div className={`min-h-screen bg-black text-white flex flex-col lg:flex-row ${(PUBLIC_DEMO || PUBLIC_GUEST) ? "pt-32" : ""}`}>
      {/* LEFT: Controls */}
      <aside className="w-full lg:w-[390px] p-5 border-b lg:border-b-0 lg:border-r border-white/10 flex flex-col gap-5 lg:h-screen lg:overflow-y-auto bg-zinc-950">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-indigo-500 to-purple-600 flex items-center justify-center">
              <Sparkles size={18} className="text-white" />
            </div>
            <div>
              <h1 className="text-base font-bold leading-tight">Reels Editor</h1>
              <span className="text-[10px] font-mono text-zinc-500">
                {job.isDemo ? "Sample Mode" : isUsingFakeTimestamps ? "Estimated Timing" : "Whisper Sync"}
              </span>
            </div>
          </div>
          <Link to={`/status/${jobId}`} className="text-xs text-zinc-400 hover:text-white inline-flex items-center gap-1">
            <ArrowLeft size={13} />
            Back
          </Link>
        </div>

        {/* Templates */}
        <div className="space-y-2">
          <label className="text-[10px] font-mono text-zinc-500 uppercase tracking-wider flex items-center gap-1.5">
            <Palette size={11} /> Templates ({STYLES.length})
          </label>
          <div className="grid grid-cols-3 gap-2">
            {STYLES.map((s) => (
              <button
                type="button"
                key={s.id}
                onClick={() => {
                  setStyle(s.id);
                  setTextColor(s.color);
                }}
                className={`h-10 rounded-lg border text-[11px] font-semibold transition-all cursor-pointer ${
                  style === s.id
                    ? "border-indigo-500 bg-indigo-500/15 text-indigo-200"
                    : "border-white/10 bg-zinc-900 text-zinc-400 hover:border-white/25"
                }`}
              >
                {s.name}
              </button>
            ))}
          </div>
        </div>

        {/* Appearance & Sync */}
        <div className="space-y-3 p-3.5 bg-zinc-900/60 rounded-lg border border-white/5">
          <div className="flex items-center gap-2">
            <input
              aria-label="Caption color picker"
              type="color"
              value={textColor}
              onChange={(e) => setTextColor(e.target.value)}
              className="w-9 h-9 rounded cursor-pointer bg-transparent"
            />
            <input
              aria-label="Caption hex color"
              type="text"
              value={textColor}
              onChange={(e) => setTextColor(e.target.value)}
              className="flex-1 bg-black border border-white/10 rounded px-2.5 py-2 text-xs font-mono text-zinc-200 focus:outline-none focus:border-indigo-500"
            />
          </div>

          <label className="block space-y-1">
            <span className="flex justify-between text-[10px] font-mono text-zinc-400">
              <span>FONT SIZE</span>
              <span>{fontSize}px</span>
            </span>
            <input
              type="range"
              min="20"
              max="72"
              value={fontSize}
              onChange={(e) => setFontSize(Number(e.target.value))}
              className="w-full accent-indigo-500"
            />
          </label>

          <label className="block space-y-1">
            <span className="flex justify-between text-[10px] font-mono text-zinc-400">
              <span>VERTICAL POSITION</span>
              <span>{yPos}%</span>
            </span>
            <input
              type="range"
              min="15"
              max="85"
              value={yPos}
              onChange={(e) => setYPos(Number(e.target.value))}
              className="w-full accent-indigo-500"
            />
          </label>

          <label className="block space-y-1 pt-2 border-t border-white/5">
            <span className="flex justify-between text-[10px] font-mono">
              <span className="flex items-center gap-1 text-amber-400">
                <Clock size={11} /> SYNC OFFSET
              </span>
              <span className={syncOffset === 0 ? "text-emerald-400" : "text-amber-300"}>
                {syncOffset > 0 ? `+${syncOffset.toFixed(2)}s` : `${syncOffset.toFixed(2)}s`}
              </span>
            </span>
            <input
              type="range"
              min="-1"
              max="1"
              step="0.01"
              value={syncOffset}
              onChange={(e) => setSyncOffset(Number(e.target.value))}
              className="w-full accent-amber-500"
            />
          </label>
        </div>

        {/* Editable Transcript */}
        <div className="max-h-52 lg:flex-1 overflow-y-auto bg-zinc-900/40 rounded-lg p-3 border border-white/5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[10px] text-zinc-400 font-mono">TRANSCRIPT</span>
            <Edit3 size={11} className="text-zinc-500" />
          </div>
          <div className="leading-relaxed text-sm">
            {words.map((w, i) => (
                <button
                  key={i}
                  type="button"
                  aria-pressed={selectedWordIdx === i}
                  className={`inline-block mr-1.5 cursor-pointer transition-colors focus-visible:outline focus-visible:outline-indigo-400 ${
                    selectedWordIdx === i || currentChunk?.words.some((item) => item.sourceIndex === i) ? "text-indigo-300 font-semibold" : "text-zinc-500 hover:text-zinc-200"
                  }`}
                  onClick={() => { setSelectedWordIdx(i); seekTo(Math.max(0, w.start - syncOffset)); }}
                  onDoubleClick={() => openWordEditor(i)}
                >
                  {w.word}
                </button>
              ))}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <p className="text-[10px] text-zinc-500">Select a word to seek; edit its text or timing below.</p>
            <button type="button" onClick={() => openWordEditor(selectedWordIdx)} disabled={selectedWordIdx === null} className="btn-tech px-2 py-1 text-[10px] disabled:opacity-40">Edit selected word</button>
          </div>
          {editingWordIdx !== null && wordDraft && (
            <div className="mt-3 grid grid-cols-2 gap-2 border-t border-white/10 pt-3">
              <label className="col-span-2 text-[10px] text-zinc-400">Word
                <input type="text" value={wordDraft.word} onChange={(event) => setWordDraft({ ...wordDraft, word: event.target.value })} className="mt-1 w-full bg-black border border-white/20 rounded px-2 py-1 text-sm text-white" />
              </label>
              <label className="text-[10px] text-zinc-400">Start (seconds)
                <input type="number" min="0" step="0.01" value={wordDraft.start} onChange={(event) => setWordDraft({ ...wordDraft, start: event.target.value })} className="mt-1 w-full bg-black border border-white/20 rounded px-2 py-1 text-sm text-white" />
              </label>
              <label className="text-[10px] text-zinc-400">End (seconds)
                <input type="number" min="0" step="0.01" value={wordDraft.end} onChange={(event) => setWordDraft({ ...wordDraft, end: event.target.value })} className="mt-1 w-full bg-black border border-white/20 rounded px-2 py-1 text-sm text-white" />
              </label>
              <button type="button" onClick={handleWordEdit} className="btn-tech px-2 py-1 text-xs">Apply word edit</button>
              <button type="button" onClick={() => { setEditingWordIdx(null); setWordDraft(null); }} className="btn-tech px-2 py-1 text-xs">Cancel</button>
            </div>
          )}
        </div>

        {notice && (
          <div role="alert" className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs">
            {notice}
          </div>
        )}

        {/* Exports */}
        <div className="space-y-2 pt-1">
          {(job.processingMode === "browser" || job.isDemo) && !videoUrl && (
            <div className="space-y-2 rounded-lg border border-indigo-500/20 bg-indigo-500/5 p-3">
              <label className="block text-[10px] font-mono uppercase tracking-wide text-indigo-200" htmlFor="reels-source-video">
                Local source for MP4 export
              </label>
              <input
                id="reels-source-video"
                type="file"
                accept="video/*,.mkv,.mov,.mp4,.webm"
                onChange={handleSourceReselect}
                className="block w-full text-[10px] text-zinc-400 file:mr-2 file:rounded file:border-0 file:bg-indigo-500/20 file:px-2 file:py-1.5 file:text-[10px] file:text-indigo-200"
              />
              <p className="text-[10px] text-zinc-500">
                {reselectedSource
                  ? `${reselectedSource.name} selected${localSourceReady ? " · ready" : " · loading metadata"}`
                  : job.isDemo
                    ? "Optional: choose your own source for a local-only captioned MP4. The file is never uploaded."
                    : "Choose the original source. Files up to 120 MB and five minutes are exported locally."}
              </p>
            </div>
          )}
          <button type="button" onClick={handleSave} disabled={isSaving} className="btn-tech w-full py-2 text-xs disabled:opacity-50">
            {isSaving ? "Saving..." : job.isDemo ? "Save sample edits in this browser" : "Save caption edits"}
          </button>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => handleDownloadSubs("srt")}
              className="btn-tech py-2 text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Subtitles size={13} />
              <span>Export .SRT</span>
            </button>
            <button
              type="button"
              onClick={() => handleDownloadSubs("vtt")}
              className="btn-tech py-2 text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Subtitles size={13} />
              <span>Export .VTT</span>
            </button>
          </div>
          <button
            type="button"
            onClick={handleExportMp4}
            disabled={isExporting || ((job?.processingMode === "browser" || job?.isDemo) && !localSourceReady)}
            className="btn-primary-tech w-full py-3 flex items-center justify-center gap-2 text-xs cursor-pointer disabled:opacity-50"
          >
            <Download size={14} />
            <span>{isExporting ? `Exporting ${exportProgress}%...` : "Export Captioned MP4"}</span>
          </button>
          {isExporting && (
            <button type="button" onClick={handleCancelExport} className="btn-tech w-full py-2 text-xs border-amber-400/30 text-amber-200">
              Cancel local export · {exportProgress}%
            </button>
          )}
          {!canBurnMp4 && !reselectedSource && !job.isDemo && job.processingMode !== "browser" && (
            <p className="text-[10px] text-zinc-500 text-center">
              Note: Server FFmpeg lacks <code>libass</code>; .SRT / .VTT exports are ready to use.
            </p>
          )}
          {job?.processingMode === "browser" && !reselectedSource && (
            <p className="text-[10px] text-amber-200/80 text-center">The source video was not uploaded. Reselect it above for local MP4 export.</p>
          )}
        </div>
      </aside>

      {/* RIGHT: Preview */}
      <main className="flex-1 bg-zinc-950 flex flex-col items-center justify-center p-6 relative">
        <div
          className={`relative w-full ${videoAspect >= 1 ? "max-w-[720px]" : "max-w-[360px]"} bg-gradient-to-b from-zinc-900 via-black to-indigo-950/50 rounded-2xl overflow-hidden shadow-2xl border border-zinc-800`}
          style={{ aspectRatio: String(videoAspect), containerType: "size" }}
        >
          {displayVideoUrl ? (
            <video
              key={jobId}
              ref={videoRef}
              src={displayVideoUrl}
              className="w-full h-full object-contain"
              onClick={togglePlay}
              onPlay={() => setIsPlaying(true)}
              onPause={() => setIsPlaying(false)}
              onSeeked={(event) => setSeekTime(event.currentTarget.currentTime)}
              onLoadedMetadata={(event) => {
                const video = event.currentTarget;
                if (video.videoWidth && video.videoHeight) setVideoAspect(video.videoWidth / video.videoHeight);
                setLocalSourceReady(Boolean(reselectedSource && localSourceUrl && video.currentSrc === localSourceUrl) && video.readyState >= HTMLMediaElement.HAVE_METADATA);
              }}
              playsInline
              loop={!reselectedSource || !isExporting}
            />
          ) : (
            <button
              type="button"
              onClick={togglePlay}
              aria-label={isPlaying ? "Pause sample playback" : "Play sample playback"}
              className="absolute inset-0 w-full h-full flex flex-col items-center justify-start pt-10 cursor-pointer"
            >
              <span className="px-3 py-1 rounded-full bg-white/5 border border-white/10 text-[10px] font-mono text-zinc-400">
                SAMPLE TIMELINE · {demoTime.toFixed(1)}s
              </span>
            </button>
          )}

          {/* Captions Overlay */}
          <div
            className="absolute inset-x-0 pointer-events-none flex justify-center text-center px-5"
            style={{ top: `${yPos}%` }}
          >
            {currentChunk && (
              <div className="flex flex-wrap justify-center gap-x-2 gap-y-1">
                {currentChunk.visibleWords.map((w, i) => {
                  const isActive = w.sourceIndex === activeWordIndex;
                  const dynamicStyle =
                    style === "hormozi"
                      ? {
                          transform: isActive ? "scale(1.12) rotate(-2deg)" : "scale(1)",
                          color: isActive ? textColor : "#FFFFFF",
                        }
                      : {
                          color: textColor,
                          opacity: isActive ? 1 : 0.72,
                          transform: isActive ? "scale(1.06)" : "scale(1)",
                        };
                  return (
                    <span
                      key={i}
                      className={`${getStyleClass(style)} inline-block transition-all duration-100`}
                      style={{
                        fontSize: `min(${fontSize / 3.6}cqw, ${fontSize / 3.6}cqh)`,
                        textShadow:
                          style === "neon"
                            ? `0 0 18px ${textColor}`
                            : "2px 2px 0 #000, -1px -1px 0 #000, 1px -1px 0 #000, -1px 1px 0 #000",
                        ...dynamicStyle,
                      }}
                    >
                      {w.word}
                    </span>
                  );
                })}
              </div>
            )}
          </div>

          {/* Play/Pause Button Overlay */}
          {!isPlaying && (
            <button
              type="button"
              onClick={togglePlay}
              aria-label="Play preview"
              className="absolute bottom-6 left-1/2 -translate-x-1/2 w-14 h-14 rounded-full bg-white/15 backdrop-blur-md flex items-center justify-center border border-white/25 cursor-pointer hover:bg-white/25 transition-colors"
            >
              <Play size={22} className="text-white fill-white ml-0.5" />
            </button>
          )}
          {isPlaying && (
            <button
              type="button"
              onClick={togglePlay}
              aria-label="Pause preview"
              className="absolute bottom-6 left-1/2 -translate-x-1/2 w-12 h-12 rounded-full bg-black/50 backdrop-blur-md flex items-center justify-center border border-white/15 cursor-pointer opacity-70 hover:opacity-100 transition-opacity"
            >
              <Pause size={18} className="text-white" />
            </button>
          )}
        </div>
      </main>
    </div>
  );
}

function getStyleClass(style) {
  switch (style) {
    case "hormozi":
      return "font-black uppercase italic leading-tight";
    case "devin":
      return "font-bold font-sans tracking-tight";
    case "beast":
      return "font-black uppercase tracking-wide";
    case "neon":
      return "font-mono font-bold tracking-widest";
    case "glitch":
      return "font-mono font-bold tracking-widest uppercase";
    case "minimal":
      return "font-medium bg-black/60 px-2 py-0.5 rounded-lg";
    case "gradient":
      return "font-black uppercase bg-gradient-to-r from-purple-400 via-pink-500 to-purple-500 bg-clip-text text-transparent";
    case "fire":
    case "gold":
      return "font-black uppercase";
    case "ice":
    case "retro":
    default:
      return "font-bold";
  }
}
