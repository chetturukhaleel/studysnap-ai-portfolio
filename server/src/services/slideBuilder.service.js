import fs from "fs";
import path from "path";
import sharp from "sharp";
import { aHash, hammingDistance } from "../utils/imageHash.js";
import { SLIDES_DIR } from "../utils/storage.js";

export function slidePageSize(width, height) {
  return Number(width) >= Number(height) ? [842, 595] : [595, 842];
}

/**
 * Builds an A4 landscape PDF from an array of absolute selected slide image paths.
 */
export const buildCleanSlidesPDF = async (selectedFrames, jobId, opts = {}) => {
  if (!Array.isArray(selectedFrames) || selectedFrames.length === 0) {
    throw new Error("selectedFrames must be a non-empty array");
  }

  const keepFrames = [];
  const hashes = [];
  const hammingThreshold = opts.hammingThreshold ?? 10;

  for (const img of selectedFrames) {
    if (!fs.existsSync(img)) continue;

    let hash = null;
    try {
      hash = await aHash(img);
    } catch (err) {
      console.warn("Hash failed for:", img, err.message);
      keepFrames.push(img);
      continue;
    }

    const isDup = hashes.some((old) => hammingDistance(hash, old) <= hammingThreshold);
    if (!isDup) {
      hashes.push(hash);
      keepFrames.push(img);
    }
  }

  if (!keepFrames.length && fs.existsSync(selectedFrames[0])) {
    keepFrames.push(selectedFrames[0]);
  }
  if (!keepFrames.length) {
    throw new Error("None of the selected frame files exist on disk");
  }

  const jobDir = path.join(SLIDES_DIR, jobId);
  fs.mkdirSync(jobDir, { recursive: true });
  const pdfPath = path.join(jobDir, `${jobId}-slides.pdf`);

  const { default: PDFDocument } = await import("pdfkit");
  const doc = new PDFDocument({ autoFirstPage: false, compress: true });
  const ws = fs.createWriteStream(pdfPath);
  doc.pipe(ws);

  for (const img of keepFrames) {
    const { width, height } = await sharp(img).metadata();
    const [pageWidth, pageHeight] = slidePageSize(width, height);
    doc.addPage({ size: [pageWidth, pageHeight], margin: 0 });
    try {
      doc.image(img, {
        fit: [pageWidth, pageHeight],
        align: "center",
        valign: "center",
      });
    } catch (err) {
      console.error("PDF render error:", img, err.message);
      doc.fontSize(18).fillColor("red").text("Error rendering slide.", 40, 40);
    }
  }

  await new Promise((resolve, reject) => {
    ws.on("finish", resolve);
    ws.on("error", reject);
    doc.end();
  });

  return `/slides/${jobId}/${jobId}-slides.pdf`;
};
