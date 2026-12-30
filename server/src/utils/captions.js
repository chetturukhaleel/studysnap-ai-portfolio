const KEYWORDS = new Set([
  "money", "cash", "dollar", "business", "client", "sales", "sell", "marketing",
  "viral", "growth", "views", "blow", "explode", "boost",
  "ai", "model", "prompt", "automation", "script", "tool",
  "story", "learn", "tip", "secret", "hack", "trick",
  "problem", "fix", "solution", "fast", "quick", "speed",
  "power", "strong", "high", "best", "top", "win", "master",
]);

const KEYWORD_COLOR = "&H006BFF&";

/**
 * Normalizes word-level timestamps:
 * - applies manual syncOffset (shifts timestamps safely clamped >= 0)
 * - keeps the spoken words, including repetitions and fillers
 * - prevents overlapping word intervals
 */
export function normalizeCaptions(rawWords = [], syncOffset = 0) {
  if (!Array.isArray(rawWords)) return [];
  const offset = Number.isFinite(Number(syncOffset)) ? Number(syncOffset) : 0;

  const words = rawWords
    .filter((w) => w && typeof w.word === "string" && Number.isFinite(Number(w.start)) && Number.isFinite(Number(w.end)))
    .map((w) => {
      // Shift by -syncOffset so positive frontend offset (matching currentTime + offset) moves captions earlier
      const start = Math.max(0, Number(w.start) - offset);
      const end = Math.max(start + 0.01, Number(w.end) - offset);
      return { ...w, word: w.word.trim(), start, end };
    })
    .filter((w) => w.word.length > 0)
    .sort((a, b) => a.start - b.start);

  // Ensure a positive, non-overlapping interval without deleting spoken words.
  for (let i = 0; i < words.length; i++) {
    const current = words[i];
    if (i && current.start < words[i - 1].end) {
      const previous = words[i - 1];
      if (current.start > previous.start + 0.01) previous.end = current.start;
      else current.start = previous.end;
    }
    if (current.end <= current.start) current.end = current.start + 0.01;
  }
  return words;
}

export function chunkWords(words, size = 3, maxGap = 0.45) {
  const chunks = [];
  const limit = Math.max(1, Math.floor(Number(size) || 3));
  let part = [];
  const flush = () => {
    if (!part.length) return;
    chunks.push({
      words: part,
      start: part[0].start,
      end: part[part.length - 1].end,
    });
    part = [];
  };
  for (const word of words) {
    const previous = part[part.length - 1];
    if (part.length >= limit || (previous && word.start - previous.end > maxGap)) flush();
    part.push(word);
  }
  flush();
  return chunks;
}

function pad(n, len = 2) {
  return String(n).padStart(len, "0");
}

export function formatAssTimestamp(seconds) {
  const total = Math.max(0, Math.round((Number(seconds) || 0) * 100));
  const h = Math.floor(total / 360000);
  const m = Math.floor((total % 360000) / 6000);
  const s = Math.floor((total % 6000) / 100);
  const cs = total % 100;
  return `${h}:${pad(m)}:${pad(s)}.${pad(cs)}`;
}

export function formatSrtTimestamp(seconds, separator = ",") {
  const total = Math.max(0, Math.round((Number(seconds) || 0) * 1000));
  const h = Math.floor(total / 3600000);
  const m = Math.floor((total % 3600000) / 60000);
  const s = Math.floor((total % 60000) / 1000);
  const ms = total % 1000;
  return `${pad(h)}:${pad(m)}:${pad(s)}${separator}${pad(ms, 3)}`;
}

export function generateSRT(chunks) {
  return chunks
    .map((chunk, idx) => {
      const text = chunk.words.map((w) => w.word).join(" ");
      return `${idx + 1}\n${formatSrtTimestamp(chunk.start, ",")} --> ${formatSrtTimestamp(chunk.end, ",")}\n${text}\n`;
    })
    .join("\n");
}

export function generateVTT(chunks) {
  const body = chunks
    .map((chunk) => {
      const text = chunk.words.map((w) => w.word).join(" ");
      return `${formatSrtTimestamp(chunk.start, ".")} --> ${formatSrtTimestamp(chunk.end, ".")}\n${text}\n`;
    })
    .join("\n");
  return `WEBVTT\n\n${body}`;
}

export function hexToASS(hex) {
  if (typeof hex !== "string") return "&H00FFFF&";
  let clean = hex.replace("#", "").trim();
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    clean = clean
      .split("")
      .map((x) => x + x)
      .join("");
  }
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return "&H00FFFF&";
  const r = clean.slice(0, 2).toUpperCase();
  const g = clean.slice(2, 4).toUpperCase();
  const b = clean.slice(4, 6).toUpperCase();
  return `&H${b}${g}${r}&`;
}

function escapeAssText(text) {
  // Prevent untrusted transcript words from injecting ASS override tags
  return String(text).replace(/[{}]/g, "");
}

function toAssAlpha(c) {
  return c.replace("&H", "&H00");
}

function getStyle(style, customColor) {
  const WHITE = "&HFFFFFF&";
  const BLACK = "&H000000&";
  const mainColor = customColor ? hexToASS(customColor) : "&H00FFFF&";

  const base = {
    fontName: "Arial Black",
    primaryColor: WHITE,
    secondaryColor: BLACK,
    outlineColor: BLACK,
    backColor: "&H80000000&",
    bold: -1,
    italic: 0,
    outlineWidth: 3,
    shadowDepth: 2,
    highlightColor: mainColor,
  };

  switch (style) {
    case "hormozi":
      return { ...base, shadowDepth: 5, italic: -1 };
    case "beast":
      return { ...base, primaryColor: mainColor, outlineWidth: 4, shadowDepth: 4 };
    case "devin":
      return { ...base, primaryColor: mainColor, fontName: "Arial", shadowDepth: 2 };
    case "neon":
      return { ...base, primaryColor: mainColor, fontName: "Courier New", outlineColor: mainColor, outlineWidth: 3, shadowDepth: 0 };
    case "glitch":
      return { ...base, primaryColor: mainColor, fontName: "Courier New", outlineWidth: 2 };
    case "minimal":
      return { ...base, primaryColor: mainColor, fontName: "Arial", outlineWidth: 0, backColor: "&HFF000000&", shadowDepth: 0 };
    case "gradient":
      return { ...base, primaryColor: "&HFF00FF&", highlightColor: "&HFF00FF&" };
    case "fire":
      return { ...base, primaryColor: mainColor, outlineColor: "&H0000FF&" };
    case "ice":
      return { ...base, primaryColor: mainColor, outlineColor: "&HFF0000&" };
    case "gold":
      return { ...base, primaryColor: mainColor, shadowDepth: 3 };
    case "retro":
      return { ...base, primaryColor: mainColor, shadowDepth: 4, outlineColor: BLACK };
    default:
      return { ...base, primaryColor: mainColor };
  }
}

function createEventLine(words, activeIdx, start, end, config, styleName) {
  const startTime = formatAssTimestamp(start);
  const endTime = formatAssTimestamp(end);
  const isHormozi = styleName === "hormozi";
  const scale = isHormozi ? 115 : 105;
  const rot = isHormozi ? "\\frz-2" : "";
  const resetRot = isHormozi ? "\\frz0" : "";

  const parts = words.map((w, idx) => {
    const text = escapeAssText(w.word);
    const lower = w.word.toLowerCase().replace(/[.,!?]/g, "");
    const isKeyword = KEYWORDS.has(lower);
    const isActive = idx === activeIdx;

    if (isActive) {
      return `{\\c${config.highlightColor}\\b1\\bord6\\fscx${scale}\\fscy${scale}${rot}}${text}{\\fscx100\\fscy100\\bord${config.outlineWidth}\\b0\\c${config.primaryColor}${resetRot}}`;
    }
    if (isKeyword) {
      return `{\\c${KEYWORD_COLOR}}${text}{\\c${config.primaryColor}}`;
    }
    return text;
  });

  return `Dialogue: 0,${startTime},${endTime},Default,,0,0,0,,${parts.join(" ")}\n`;
}

export function generateASS(chunks, styleName = "hormozi", fontSize = 48, yPos = 75, customColor = "#FACC15", aspectRatio = 9 / 16) {
  const config = getStyle(styleName, customColor);
  const ratio = Number.isFinite(aspectRatio) && aspectRatio > 0 ? Math.min(10, Math.max(0.1, aspectRatio)) : 9 / 16;
  const W = ratio >= 1 ? Math.round(1080 * ratio) : 1080;
  const H = ratio >= 1 ? 1080 : Math.round(1080 / ratio);
  const clampedY = Math.max(5, Math.min(95, Number(yPos) || 75));
  const clampedSize = Math.max(16, Math.min(120, Number(fontSize) || 48));
  const marginTop = Math.round(H * (clampedY / 100));
  const scaledFont = Math.round(clampedSize * 3);

  let out = `[Script Info]
ScriptType: v4.00+
PlayResX: ${W}
PlayResY: ${H}

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,${config.fontName},${scaledFont},${toAssAlpha(config.primaryColor)},${toAssAlpha(config.secondaryColor)},${toAssAlpha(config.outlineColor)},${toAssAlpha(config.backColor)},${config.bold},${config.italic},0,0,100,100,0,0,1,${config.outlineWidth},${config.shadowDepth},8,${Math.round(W * 0.04)},${Math.round(W * 0.04)},${marginTop},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;

  for (const chunk of chunks) {
    let currentTime = chunk.start;
    chunk.words.forEach((activeWord, idx) => {
      if (activeWord.start > currentTime + 0.01) {
        const alreadySpoken = chunk.words.slice(0, idx);
        if (alreadySpoken.length) {
          out += createEventLine(alreadySpoken, -1, currentTime, activeWord.start, config, styleName);
        }
      }
      const start = Math.max(currentTime, activeWord.start);
      const end = activeWord.end;
      if (end > start) {
        const visibleWords = chunk.words.slice(0, idx + 1);
        out += createEventLine(visibleWords, visibleWords.length - 1, start, end, config, styleName);
      }
      currentTime = Math.max(currentTime, end);
    });
    if (currentTime < chunk.end - 0.01) {
      out += createEventLine(chunk.words, -1, currentTime, chunk.end, config, styleName);
    }
  }

  return out;
}
