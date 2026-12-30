import { useState } from "react";

export default function Flashcard({ card, isFlipped, onToggle }) {
  const [internalFlip, setInternalFlip] = useState(false);
  const flipped = typeof isFlipped === "boolean" ? isFlipped : internalFlip;

  const handleFlip = () => {
    if (onToggle) onToggle();
    else setInternalFlip((f) => !f);
  };

  const handleKeyDown = (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      handleFlip();
    }
  };

  return (
    <div
      role="button"
      tabIndex={0}
      aria-pressed={flipped}
      aria-label={flipped ? "Flashcard answer shown. Press Space or Enter to show question." : "Flashcard question shown. Press Space or Enter to reveal answer."}
      className={`flashcard-container-pro w-full h-96 cursor-pointer group focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 rounded-2xl ${
        flipped ? "flashcard-flipped" : ""
      }`}
      onClick={handleFlip}
      onKeyDown={handleKeyDown}
    >
      <div className="flashcard-inner-pro">
        {/* FRONT */}
        <div className="flashcard-face-pro flashcard-front-pro flex flex-col justify-between p-7 sm:p-8">
          <div className="flex justify-between items-start gap-2">
            <div className="w-8 h-8 rounded-full bg-zinc-800 flex items-center justify-center text-zinc-400 text-xs font-mono border border-white/5">
              Q
            </div>
            <div className="flex items-center gap-2">
              {card.difficulty && (
                <span className="px-2 py-0.5 rounded bg-indigo-500/10 border border-indigo-500/20 text-[10px] font-mono text-indigo-300 uppercase">
                  {card.difficulty}
                </span>
              )}
              <span className="px-2 py-0.5 rounded bg-zinc-800/50 border border-white/5 text-[10px] font-mono text-zinc-500 uppercase tracking-wider">
                Concept
              </span>
            </div>
          </div>

          <h3 className="text-xl sm:text-2xl font-semibold text-zinc-100 text-center leading-snug">
            {card.front}
          </h3>

          <div className="text-center text-[11px] font-mono text-zinc-500">
            Click or press Space to reveal
          </div>
        </div>

        {/* BACK */}
        <div className="flashcard-face-pro flashcard-back-pro">
          <div className="flex h-full flex-col justify-between overflow-y-auto p-7 sm:p-8">
            <div className="flex justify-between items-start">
              <div className="w-8 h-8 rounded-full bg-indigo-500/20 flex items-center justify-center text-indigo-300 text-xs font-mono border border-indigo-500/30">
                A
              </div>
              {Array.isArray(card.tags) && card.tags.length > 0 && (
                <div className="flex flex-wrap gap-1 justify-end">
                  {card.tags.slice(0, 3).map((tag, i) => (
                    <span key={i} className="px-2 py-0.5 rounded bg-white/5 text-[10px] font-mono text-zinc-400">
                      #{tag}
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="text-base sm:text-lg text-zinc-200 text-center leading-relaxed my-4">
              {card.back}
            </div>

            {card.sourceQuote && (
              <div className="text-xs text-zinc-400 text-center mb-3">
                <span className="font-semibold">Source excerpt:</span> “{card.sourceQuote}”
              </div>
            )}

            {Array.isArray(card.hints) && card.hints.length > 0 ? (
              <div className="pt-3 border-t border-white/5">
                <p className="text-[10px] font-mono text-zinc-500 uppercase mb-2 text-center">Hints</p>
                <div className="flex flex-wrap gap-2 justify-center">
                  {card.hints.map((hint, i) => (
                    <span key={i} className="px-2 py-1 rounded bg-zinc-800 text-xs text-zinc-300 border border-white/5">
                      {hint}
                    </span>
                  ))}
                </div>
              </div>
            ) : (
              <div className="text-center text-[11px] font-mono text-zinc-600">
                Click or press Space to flip back
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
