import { useState, useEffect, useCallback } from "react";
import Flashcard from "./Flashcard";
import { ArrowLeft, ArrowRight, Check, RotateCcw } from "lucide-react";

function loadMastered(storageKey, maxAgeMs) {
  if (!storageKey) return [];
  try {
    const raw = localStorage.getItem(storageKey);
    const parsed = raw ? JSON.parse(raw) : [];
    if (Number.isFinite(maxAgeMs)) {
      const savedAt = Number(parsed?.savedAt);
      if (!parsed || typeof parsed !== "object" || !Number.isFinite(savedAt) || savedAt > Date.now() || Date.now() - savedAt > maxAgeMs) {
        localStorage.removeItem(storageKey);
        return [];
      }
      return Array.isArray(parsed.value) ? parsed.value : [];
    }
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export default function FlashcardDeck({ cards, jobId, localStorageMaxAgeMs }) {
  const storageKey = jobId ? `studysnap:mastered:${jobId}` : null;
  const [currentIndex, setCurrentIndex] = useState(0);
  const [flippedIndex, setFlippedIndex] = useState(-1);
  const [mastered, setMastered] = useState(() => loadMastered(storageKey, localStorageMaxAgeMs));

  const persistMastered = useCallback(
    (next) => {
      setMastered(next);
      if (storageKey) {
        try {
          localStorage.setItem(storageKey, JSON.stringify(Number.isFinite(localStorageMaxAgeMs)
            ? { savedAt: Date.now(), value: next }
            : next));
        } catch {
          // Ignore storage quota errors
        }
      }
    },
    [storageKey, localStorageMaxAgeMs]
  );

  const nextCard = useCallback(() => {
    setFlippedIndex(-1);
    setCurrentIndex((i) => Math.min(i + 1, cards.length));
  }, [cards.length]);

  const prevCard = useCallback(() => {
    setFlippedIndex(-1);
    setCurrentIndex((i) => Math.max(i - 1, 0));
  }, []);

  const markMastered = (idx) => {
    if (!mastered.includes(idx)) {
      persistMastered([...mastered, idx]);
    }
    nextCard();
  };

  const markReview = (idx) => {
    if (mastered.includes(idx)) {
      persistMastered(mastered.filter((item) => item !== idx));
    }
    nextCard();
  };

  useEffect(() => {
    const handleKey = (e) => {
      if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA") return;
      if (e.key === "ArrowRight") nextCard();
      if (e.key === "ArrowLeft") prevCard();
      if (e.key === " " && currentIndex < cards.length) {
        e.preventDefault();
        setFlippedIndex((prev) => (prev === currentIndex ? -1 : currentIndex));
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [nextCard, prevCard, currentIndex, cards.length]);

  const masteredPct = cards.length ? Math.round((mastered.length / cards.length) * 100) : 0;

  return (
    <div className="w-full max-w-md mx-auto">
      {/* Mastery progress bar */}
      <div className="mb-6">
        <div className="flex justify-between text-[11px] font-mono text-zinc-400 mb-2">
          <span>MASTERY</span>
          <span>
            {mastered.length} / {cards.length} ({masteredPct}%)
          </span>
        </div>
        <div className="h-1.5 bg-zinc-800 rounded-full overflow-hidden">
          <div
            className="h-full bg-gradient-to-r from-indigo-500 to-emerald-400 transition-all duration-300"
            style={{ width: `${masteredPct}%` }}
          />
        </div>
      </div>

      {/* Deck stack */}
      <div className="relative h-96 w-full mb-6">
        {cards.map((card, index) => {
          if (index < currentIndex || index > currentIndex + 2) return null;
          const offset = index - currentIndex;
          return (
            <div
              key={index}
              className="absolute inset-0 transition-all duration-500"
              style={{
                transform: `translateY(${offset * 14}px) scale(${1 - offset * 0.04})`,
                opacity: 1 - offset * 0.28,
                zIndex: 50 - offset,
              }}
            >
              <Flashcard
                card={card}
                isFlipped={index === flippedIndex}
                onToggle={() =>
                  setFlippedIndex((prev) => (prev === index ? -1 : index))
                }
              />
            </div>
          );
        })}

        {currentIndex >= cards.length && (
          <div className="absolute inset-0 flex items-center justify-center bg-zinc-900/70 border border-white/10 rounded-2xl backdrop-blur-sm p-6">
            <div className="text-center space-y-4">
              <div className="w-12 h-12 rounded-full bg-emerald-500/20 flex items-center justify-center mx-auto text-emerald-400">
                <Check size={24} />
              </div>
              <div>
                <h3 className="text-xl font-semibold text-white mb-1">Deck Complete!</h3>
                <p className="text-sm text-zinc-400">
                  You mastered {mastered.length} of {cards.length} cards ({masteredPct}%).
                </p>
              </div>
              <div className="flex items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setCurrentIndex(0);
                    setFlippedIndex(-1);
                  }}
                  className="btn-primary-tech px-4 py-2 text-xs cursor-pointer"
                >
                  Review Again
                </button>
                <button
                  type="button"
                  onClick={() => {
                    persistMastered([]);
                    setCurrentIndex(0);
                    setFlippedIndex(-1);
                  }}
                  className="btn-tech px-4 py-2 text-xs inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw size={12} />
                  Reset Progress
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Study rating buttons */}
      {currentIndex < cards.length && (
        <div className="grid grid-cols-2 gap-3 mb-5">
          <button
            type="button"
            onClick={() => markReview(currentIndex)}
            className="btn-tech py-2.5 text-xs text-amber-300 border-amber-500/20 hover:border-amber-400/50 cursor-pointer"
          >
            Still Learning
          </button>
          <button
            type="button"
            onClick={() => markMastered(currentIndex)}
            className="btn-tech py-2.5 text-xs text-emerald-300 border-emerald-500/20 hover:border-emerald-400/50 cursor-pointer inline-flex items-center justify-center gap-1.5"
          >
            <Check size={14} />
            Got It
          </button>
        </div>
      )}

      {/* Navigation Controls */}
      <div className="flex items-center justify-between px-2">
        <button
          type="button"
          onClick={prevCard}
          disabled={currentIndex === 0}
          className="btn-tech flex items-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
        >
          <ArrowLeft size={16} />
          <span>PREV</span>
        </button>

        <span className="font-mono text-sm text-zinc-400">
          {Math.min(currentIndex + 1, cards.length)} <span className="text-zinc-600">/</span> {cards.length}
        </span>

        <button
          type="button"
          onClick={nextCard}
          disabled={currentIndex >= cards.length}
          className="btn-tech flex items-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
        >
          <span>NEXT</span>
          <ArrowRight size={16} />
        </button>
      </div>
      <p className="text-center text-[11px] font-mono text-zinc-600 mt-4">
        Shortcuts: Space to flip · ← / → to navigate
      </p>
    </div>
  );
}
