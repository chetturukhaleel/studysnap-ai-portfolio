/**
 * Perceptual average hash (aHash) helpers using lazy-loaded sharp
 * so importing this module does not fail in environments without native sharp.
 */

export async function aHash(imagePath, sharpImplementation) {
  const sharp = sharpImplementation || (await import("sharp")).default;
  const image = sharp(imagePath);
  const meta = await image.metadata();
  if (!meta.width || !meta.height || meta.width < 10 || meta.height < 10) {
    return "0".repeat(64);
  }

  const buf = await image
    .resize(8, 8, { fit: "fill" })
    .grayscale()
    .raw()
    .toBuffer();

  let sum = 0;
  for (let i = 0; i < buf.length; i++) sum += buf[i];
  const avg = sum / buf.length;

  let hash = "";
  for (const v of buf) hash += v > avg ? "1" : "0";
  return hash;
}

export async function averageHashHex(imagePath, sharpImplementation) {
  const bitstr = await aHash(imagePath, sharpImplementation);
  let hex = "";
  for (let i = 0; i < 64; i += 4) {
    hex += parseInt(bitstr.slice(i, i + 4), 2).toString(16);
  }
  return hex;
}

export function hammingDistance(hashA, hashB) {
  const len = Math.min(hashA.length, hashB.length);
  let d = 0;
  for (let i = 0; i < len; i++) {
    if (hashA[i] !== hashB[i]) d++;
  }
  return d + Math.abs(hashA.length - hashB.length);
}

function hexToBin(hex) {
  return hex
    .split("")
    .map((h) => parseInt(h, 16).toString(2).padStart(4, "0"))
    .join("");
}

export function hammingDistanceHex(hexA, hexB) {
  return hammingDistance(hexToBin(hexA), hexToBin(hexB));
}
