import React from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { BookOpen } from "lucide-react";
import { PUBLIC_DEMO, PUBLIC_GUEST } from "../config";

export default function Header() {
  const location = useLocation();
  const navigate = useNavigate();

  const scrollToSection = (id) => {
    if (location.pathname !== "/") {
      navigate("/");
      setTimeout(() => {
        document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "center" });
      }, 100);
      return;
    }
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  return (
    <header className={`fixed left-0 right-0 z-50 flex flex-col items-center px-3 ${PUBLIC_DEMO ? "top-2 gap-2" : "top-4 sm:top-6"}`}>
      {(PUBLIC_DEMO || PUBLIC_GUEST) && (
        <div className="glass-tech w-full max-w-5xl rounded-xl px-3 sm:px-5 py-2.5 flex flex-wrap items-center justify-center sm:justify-between gap-x-3 gap-y-1 text-center sm:text-left border border-indigo-400/20">
          <p className="text-[10px] sm:text-xs text-zinc-200">
            <span className="font-semibold text-indigo-200">{PUBLIC_GUEST ? "Public guest workspace." : "Public interactive sample."}</span>{" "}
            {PUBLIC_GUEST
              ? "No account required. Source video stays in your browser; guest jobs expire automatically. AI availability depends on provider quotas."
              : "Bundled content and browser-local edits; no account, AI calls, or server uploads."}
          </p>
          <a href="https://studysnap-ai-wheat.vercel.app/" target="_blank" rel="noreferrer" className="text-[10px] sm:text-xs text-indigo-300 hover:text-white underline underline-offset-2">Private full app · owner access</a>
        </div>
      )}
      <div className="glass-tech rounded-full px-2 py-2 flex items-center gap-1 sm:gap-2 shadow-2xl max-w-full overflow-x-auto">
        <Link to="/" className="pl-3 pr-4 flex items-center gap-2.5 border-r border-white/10 shrink-0">
          <div className="w-8 h-8 rounded-lg bg-white flex items-center justify-center shadow-[0_0_15px_rgba(255,255,255,0.25)]">
            <BookOpen size={16} className="text-black" strokeWidth={3} />
          </div>
          <span className="font-semibold tracking-tight text-sm text-white">StudySnap</span>
        </Link>

        <nav aria-label="Primary" className="hidden md:flex items-center px-1 shrink-0 gap-1">
          <button
            type="button"
            onClick={() => scrollToSection("features-section")}
            className="px-3.5 py-2 text-sm text-zinc-400 hover:text-white transition-colors font-medium cursor-pointer"
          >
            Features
          </button>
          <Link
            to="/history"
            className={`px-3.5 py-2 text-sm transition-colors font-medium ${
              location.pathname === "/history" ? "text-white" : "text-zinc-400 hover:text-white"
            }`}
          >
            Library
          </Link>
          <Link
            to="/reels-creator"
            className={`px-3.5 py-2 text-sm transition-colors font-semibold flex items-center gap-2 ${
              location.pathname === "/reels-creator" ? "text-purple-300" : "text-purple-400 hover:text-purple-300"
            }`}
          >
            <span className="w-2 h-2 rounded-full bg-purple-500" />
            Reels Studio
          </Link>
          <Link
            to="/upscale"
            className={`px-3.5 py-2 text-sm transition-colors font-semibold flex items-center gap-2 ${
              location.pathname === "/upscale" ? "text-blue-300" : "text-blue-400 hover:text-blue-300"
            }`}
          >
            <span className="w-2 h-2 rounded-full bg-blue-500" />
            Image 4K
          </Link>
        </nav>

        <div className="pl-1 flex items-center gap-2 shrink-0 ml-auto md:ml-0">
          <Link
            to="/status/demo-lecture"
            className="hidden sm:inline-flex px-3.5 py-2 text-xs font-mono text-indigo-300 hover:text-white transition-colors whitespace-nowrap"
          >
            Try Demo
          </Link>
          {PUBLIC_DEMO ? (
            <Link to="/status/demo-lecture" className="btn-primary-tech rounded-full px-4 sm:px-5 py-2 text-xs font-bold tracking-wide uppercase whitespace-nowrap">Explore Sample</Link>
          ) : (
            <button
              type="button"
              onClick={() => scrollToSection("upload-section")}
              className="btn-primary-tech rounded-full px-4 sm:px-5 py-2 text-xs font-bold tracking-wide uppercase whitespace-nowrap cursor-pointer"
            >
              Get Started
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
