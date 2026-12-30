function stamp(value, separator) {
  const total = Math.max(0, Math.round(Number(value) * 1000) || 0);
  const hours = Math.floor(total / 3_600_000);
  const minutes = Math.floor((total % 3_600_000) / 60_000);
  const seconds = Math.floor((total % 60_000) / 1000);
  const millis = total % 1000;
  const pad = (number, width = 2) => String(number).padStart(width, "0");
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}${separator}${pad(millis, 3)}`;
}

function normalize(words, syncOffset) {
  const offset = Number.isFinite(Number(syncOffset)) ? Number(syncOffset) : 0;
  const result = (Array.isArray(words) ? words : [])
    .filter((word) => word && typeof word.word === "string" && Number.isFinite(Number(word.start)) && Number.isFinite(Number(word.end)))
    .map((word) => ({
      word: word.word.trim(),
      start: Math.max(0, Number(word.start) - offset),
      end: Math.max(0, Number(word.end) - offset),
    }))
    .filter((word) => word.word)
    .sort((a, b) => a.start - b.start);
  for (let index = 0; index < result.length; index += 1) {
    const current = result[index];
    if (index && current.start < result[index - 1].end) {
      const previous = result[index - 1];
      if (current.start > previous.start + 0.01) previous.end = current.start;
      else current.start = previous.end;
    }
    if (current.end <= current.start) current.end = current.start + 0.01;
  }
  return result;
}

function group(words) {
  const chunks = [];
  let pending = [];
  const flush = () => {
    if (!pending.length) return;
    chunks.push({ start: pending[0].start, end: pending[pending.length - 1].end, text: pending.map(({ word }) => word).join(" ") });
    pending = [];
  };
  for (const word of words) {
    const last = pending[pending.length - 1];
    if (pending.length >= 3 || (last && word.start - last.end > 0.45)) flush();
    pending.push(word);
  }
  flush();
  return chunks;
}

export function buildSubtitleContent(words, format = "srt", syncOffset = 0) {
  const chunks = group(normalize(words, syncOffset));
  if (format === "vtt") {
    const body = chunks.map((chunk) => `${stamp(chunk.start, ".")} --> ${stamp(chunk.end, ".")}\n${chunk.text}\n`).join("\n");
    return `WEBVTT\n\n${body}`;
  }
  return chunks.map((chunk, index) => `${index + 1}\n${stamp(chunk.start, ",")} --> ${stamp(chunk.end, ",")}\n${chunk.text}\n`).join("\n");
}
