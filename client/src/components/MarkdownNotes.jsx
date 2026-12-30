import React, { useState } from "react";
import { Check, Copy, Download } from "lucide-react";

/**
 * Safe, zero-dependency Markdown renderer (never uses dangerouslySetInnerHTML).
 * Supports ## headings, bullet lists, paragraphs, and inline **bold** / `code`.
 */
function renderInline(text) {
  const parts = String(text).split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**")) {
      return (
        <strong key={idx} className="font-semibold text-white">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("`") && part.endsWith("`")) {
      return (
        <code key={idx} className="px-1.5 py-0.5 rounded bg-white/10 font-mono text-xs text-indigo-300">
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function parseBlocks(markdown) {
  const lines = String(markdown || "").split(/\r?\n/);
  const blocks = [];
  let listItems = [];

  const flushList = () => {
    if (listItems.length) {
      blocks.push({ type: "ul", items: listItems });
      listItems = [];
    }
  };

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      flushList();
      continue;
    }
    if (line.startsWith("### ")) {
      flushList();
      blocks.push({ type: "h3", text: line.slice(4) });
    } else if (line.startsWith("## ")) {
      flushList();
      blocks.push({ type: "h2", text: line.slice(3) });
    } else if (line.startsWith("# ")) {
      flushList();
      blocks.push({ type: "h1", text: line.slice(2) });
    } else if (/^[-*]\s+/.test(line)) {
      listItems.push(line.replace(/^[-*]\s+/, ""));
    } else {
      flushList();
      blocks.push({ type: "p", text: line });
    }
  }
  flushList();
  return blocks;
}

export default function MarkdownNotes({ content, filename = "lecture-notes.md" }) {
  const [copied, setCopied] = useState(false);
  const blocks = parseBlocks(content);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API may be blocked in insecure contexts
    }
  };

  const handleDownload = () => {
    const blob = new Blob([content], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div>
      <div className="flex flex-wrap items-center justify-end gap-2 mb-4">
        <button
          type="button"
          onClick={handleCopy}
          className="btn-tech inline-flex items-center gap-1.5 px-3 py-1.5 text-xs"
        >
          {copied ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
          <span>{copied ? "Copied" : "Copy"}</span>
        </button>
        <button
          type="button"
          onClick={handleDownload}
          className="btn-tech inline-flex items-center gap-1.5 px-3 py-1.5 text-xs"
        >
          <Download size={14} />
          <span>Download .md</span>
        </button>
      </div>

      <div className="space-y-4 text-zinc-300 leading-relaxed">
        {blocks.map((block, idx) => {
          if (block.type === "h1" || block.type === "h2") {
            return (
              <h3 key={idx} className="text-lg font-bold text-white pt-2 border-b border-white/10 pb-1.5">
                {renderInline(block.text)}
              </h3>
            );
          }
          if (block.type === "h3") {
            return (
              <h4 key={idx} className="text-base font-semibold text-indigo-300 pt-1">
                {renderInline(block.text)}
              </h4>
            );
          }
          if (block.type === "ul") {
            return (
              <ul key={idx} className="space-y-2 pl-5 list-disc marker:text-indigo-400">
                {block.items.map((item, i) => (
                  <li key={i} className="text-zinc-300">
                    {renderInline(item)}
                  </li>
                ))}
              </ul>
            );
          }
          return (
            <p key={idx} className="text-zinc-300">
              {renderInline(block.text)}
            </p>
          );
        })}
      </div>
    </div>
  );
}
