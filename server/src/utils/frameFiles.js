import { createHash } from "node:crypto";
import fs from "node:fs";

export async function removeExactFrameDuplicates(files) {
  const seen = new Set();
  const unique = [];
  for (const file of files) {
    const digest = await new Promise((resolve, reject) => {
      const hash = createHash("sha256");
      const stream = fs.createReadStream(file);
      stream.on("data", (chunk) => hash.update(chunk));
      stream.once("error", reject);
      stream.once("end", () => resolve(hash.digest("hex")));
    });
    if (!seen.has(digest)) {
      seen.add(digest);
      unique.push(file);
    }
  }
  return unique;
}

export function sortBySourceOrder(items) {
  return [...items].sort((a, b) => a.sourceOrder - b.sourceOrder);
}
