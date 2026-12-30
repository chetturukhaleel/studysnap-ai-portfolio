import { useEffect, useRef, useState } from "react";
import Header from "../components/Header";
import Footer from "../components/Footer";
import { Image as ImageIcon, Loader2, AlertCircle, Download, Info, X } from "lucide-react";
import { enhanceImageInBrowser } from "../media/browserImageEnhance";
import { PUBLIC_DEMO, PUBLIC_GUEST } from "../config";

const MAX_FILE_BYTES = 20 * 1024 * 1024;

export default function UpscalePage() {
  const [file, setFile] = useState(null);
  const [status, setStatus] = useState("idle");
  const [progressText, setProgressText] = useState("");
  const [result, setResult] = useState(null);
  const [resultUrl, setResultUrl] = useState("");
  const [error, setError] = useState("");
  const fileInputRef = useRef(null);
  const controllerRef = useRef(null);

  useEffect(() => {
    if (!result?.blob) {
      setResultUrl("");
      return undefined;
    }
    const url = URL.createObjectURL(result.blob);
    setResultUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [result]);

  useEffect(() => () => controllerRef.current?.abort(), []);

  const handleFileChange = (event) => {
    const selected = event.target.files?.[0];
    if (!selected) return;
    setFile(null);
    setResult(null);
    setError("");
    if (!["image/jpeg", "image/png", "image/webp"].includes(selected.type)) {
      setError("Please select a JPG, PNG, or WEBP image.");
      event.target.value = "";
      return;
    }
    if (selected.size > MAX_FILE_BYTES) {
      setError("Images must be 20 MB or smaller.");
      event.target.value = "";
      return;
    }
    setFile(selected);
    setStatus("idle");
  };

  const handleSubmit = async () => {
    if (!file || status === "processing") return;
    const controller = new AbortController();
    controllerRef.current = controller;
    setStatus("processing");
    setProgressText("Preparing local image processing…");
    setError("");
    try {
      const output = await enhanceImageInBrowser(file, {
        signal: controller.signal,
        onProgress: setProgressText,
      });
      setResult(output);
      setStatus("completed");
      setProgressText("");
    } catch (err) {
      if (err?.name === "AbortError") {
        setStatus("idle");
        setError("Enhancement canceled. Your image remains selected and was not uploaded.");
      } else {
        setStatus("failed");
        setError(err?.message || "The browser could not process this image.");
      }
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null;
    }
  };

  const cancel = () => controllerRef.current?.abort();
  const reset = () => {
    controllerRef.current?.abort();
    controllerRef.current = null;
    setStatus("idle");
    setFile(null);
    setResult(null);
    setProgressText("");
    setError("");
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  return (
    <div className="min-h-screen bg-depth text-white flex flex-col">
      <div className="bg-grain opacity-20" />
      <Header />

      <main className={`relative z-10 container mx-auto px-4 ${(PUBLIC_DEMO || PUBLIC_GUEST) ? "pt-40" : "pt-32"} pb-16 max-w-3xl flex-1`}>
        <div className="text-center mb-10">
          <h1 className="text-4xl md:text-5xl font-black mb-3 tracking-tight">
            4K Image{" "}
            <span className="text-transparent bg-clip-text bg-gradient-to-r from-blue-400 to-indigo-400">Enhancer</span>
          </h1>
          <p className="text-zinc-400 text-base max-w-xl mx-auto">
            Resize an image locally to a 4K landscape or portrait bound and download a PNG. Your image stays on this device.
          </p>
        </div>

        <div className="mb-8 p-4 rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-200 text-xs flex items-start gap-2.5">
          <Info size={16} className="text-blue-400 shrink-0 mt-0.5" />
          <span>
            Processing uses your browser&apos;s high-quality Canvas interpolation. It is conventional resizing, not AI super-resolution, and cannot recreate detail missing from the source image. No media server or AI service is used.
          </span>
        </div>

        {error && (
          <div className="mb-5 rounded-xl border border-red-400/20 bg-red-500/10 p-4 flex items-start gap-2.5">
            <AlertCircle size={16} className="text-red-300 shrink-0 mt-0.5" />
            <p role="alert" className="text-sm text-red-200">{error}</p>
          </div>
        )}

        {status === "processing" && (
          <div className="glass-tech rounded-2xl p-10 text-center space-y-4" aria-live="polite">
            <Loader2 size={40} className="text-indigo-400 animate-spin mx-auto" />
            <h2 className="text-xl font-bold">Processing on this device</h2>
            <p className="text-sm text-zinc-400">{progressText}</p>
            <button type="button" onClick={cancel} className="btn-tech inline-flex items-center gap-2 px-5 py-2.5 text-xs cursor-pointer">
              <X size={14} /> Cancel
            </button>
          </div>
        )}

        {status === "completed" && result && resultUrl && (
          <div className="glass-tech rounded-2xl p-6 text-center space-y-6">
            <div className="bg-black rounded-xl overflow-hidden border border-white/10">
              <img src={resultUrl} alt="Locally resized PNG result" className="max-w-full max-h-[60vh] mx-auto object-contain" />
            </div>
            <p className="text-xs font-mono text-zinc-400">
              {result.inputWidth} × {result.inputHeight} → {result.width} × {result.height} px · {(result.durationMs / 1000).toFixed(2)} s · browser Canvas
            </p>
            <div className="flex flex-wrap justify-center gap-3">
              <a href={resultUrl} download={`${file?.name?.replace(/\.[^.]+$/, "") || "studysnap-image"}-resized.png`} className="btn-primary-tech inline-flex items-center gap-2 px-6 py-2.5 text-xs">
                <Download size={15} /> Download PNG
              </a>
              <button type="button" onClick={reset} className="btn-tech px-5 py-2.5 text-xs cursor-pointer">Enhance Another</button>
            </div>
          </div>
        )}

        {(status === "idle" || status === "failed") && (
          <div className="glass-tech rounded-2xl p-8">
            <div className="border-2 border-dashed border-white/15 rounded-xl p-12 text-center hover:bg-white/[0.02] transition-colors relative">
              <input
                ref={fileInputRef}
                aria-label="Select image file"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handleFileChange}
                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
              />
              <div className="w-14 h-14 bg-zinc-900 rounded-2xl flex items-center justify-center mx-auto mb-4 border border-white/10">
                <ImageIcon size={28} className="text-blue-400" />
              </div>
              <h2 className="text-lg font-bold mb-1">{file ? file.name : "Choose an image"}</h2>
              <p className="text-zinc-500 text-xs font-mono">{file ? `${(file.size / 1024 / 1024).toFixed(2)} MB` : "JPG, PNG, WEBP · max 20 MB · processed locally"}</p>
            </div>

            {file && (
              <button type="button" onClick={handleSubmit} className="mt-6 w-full btn-primary-tech py-3.5 text-sm flex items-center justify-center gap-2 cursor-pointer">
                <span>Resize and download PNG</span>
              </button>
            )}
          </div>
        )}
      </main>

      <Footer />
    </div>
  );
}
