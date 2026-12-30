import React from "react";
import { Link } from "react-router-dom";
import { BookOpen, Github, Linkedin } from "lucide-react";

export default function Footer() {
  return (
    <footer className="relative mt-24 border-t border-white/5 bg-black/40 backdrop-blur-xl">
      <div className="container mx-auto px-6 py-14">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-10 mb-12">
          <div className="col-span-1 md:col-span-2 space-y-5">
            <Link to="/" className="flex items-center gap-3 w-fit">
              <div className="w-8 h-8 rounded-lg bg-white flex items-center justify-center shadow-[0_0_15px_rgba(255,255,255,0.2)]">
                <BookOpen size={16} className="text-black" strokeWidth={3} />
              </div>
              <span className="font-semibold tracking-tight text-xl text-white">StudySnap</span>
            </Link>
            <p className="text-zinc-500 max-w-sm leading-relaxed text-sm">
              Transform lecture videos into clean slide PDFs, structured notes, interactive flashcards, and synced Reels captions.
            </p>
            <div className="flex gap-3">
              <a
                href="https://www.linkedin.com/in/chetturu-khaleel-25a96b266"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="LinkedIn profile"
                className="w-9 h-9 rounded-full bg-white/5 flex items-center justify-center text-zinc-400 hover:bg-white hover:text-black transition-all"
              >
                <Linkedin size={16} />
              </a>
              <a
                href="https://github.com/chetturuKhaleel1"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="GitHub profile"
                className="w-9 h-9 rounded-full bg-white/5 flex items-center justify-center text-zinc-400 hover:bg-white hover:text-black transition-all"
              >
                <Github size={16} />
              </a>
            </div>
          </div>

          <div>
            <h4 className="text-white font-bold mb-4 uppercase tracking-wider text-xs">Workspace</h4>
            <ul className="space-y-3 text-sm">
              <li>
                <Link to="/status/demo-lecture" className="text-zinc-500 hover:text-indigo-400 transition-colors">
                  Sample Lecture Demo
                </Link>
              </li>
              <li>
                <Link to="/history" className="text-zinc-500 hover:text-indigo-400 transition-colors">
                  Job Library
                </Link>
              </li>
              <li>
                <Link to="/reels-creator" className="text-zinc-500 hover:text-indigo-400 transition-colors">
                  Reels Caption Studio
                </Link>
              </li>
              <li>
                <Link to="/upscale" className="text-zinc-500 hover:text-indigo-400 transition-colors">
                  4K Image Enhancer
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h4 className="text-white font-bold mb-4 uppercase tracking-wider text-xs">Capabilities</h4>
            <ul className="space-y-3 text-sm text-zinc-500">
              <li>Whisper Large v3 Sync</li>
              <li>CLIP + OCR Slide Extraction</li>
              <li>AI Flashcard Decks</li>
              <li>SRT / VTT Subtitle Export</li>
            </ul>
          </div>
        </div>

        <div className="pt-6 border-t border-white/5 flex flex-col sm:flex-row items-center justify-between gap-3">
          <p className="text-zinc-600 text-xs font-mono">
            © {new Date().getFullYear()} StudySnap. Built for focused learning.
          </p>
          <p className="text-zinc-600 text-xs font-mono">
            React · Express · MongoDB · FFmpeg
          </p>
        </div>
      </div>
    </footer>
  );
}
