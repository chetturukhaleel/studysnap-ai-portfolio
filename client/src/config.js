// Vercel uses same-origin Functions as an authenticated proxy to Render. The
// Render deployment remains same-origin; no private access secret is shipped
// to this frontend bundle.
export const IS_VERCEL = import.meta.env.VERCEL === true;
export const PUBLIC_GUEST = import.meta.env.VITE_PUBLIC_GUEST === "true";
export const PUBLIC_DEMO = import.meta.env.VITE_PUBLIC_DEMO === "true" && !PUBLIC_GUEST;
const configuredApiBase = IS_VERCEL
  ? ""
  : import.meta.env.PROD ? "" : (import.meta.env.VITE_API_BASE_URL || "");
export const API_BASE_URL = configuredApiBase.replace(/\/+$/, "");

export function toAssetUrl(relOrAbsPath) {
  if (!relOrAbsPath) return "";
  if (PUBLIC_DEMO || PUBLIC_GUEST) {
    const localPath = String(relOrAbsPath).replace(/\\/g, "/");
    return localPath.startsWith("/") && !localPath.startsWith("//") && !localPath.startsWith("/api/") ? localPath : "";
  }
  if (/^https?:\/\//i.test(relOrAbsPath)) {
    try {
      const external = new URL(relOrAbsPath);
      if (IS_VERCEL && external.hostname === "studysnap-ai-mpiz.onrender.com") {
        return `/api/studysnap/proxy?path=${encodeURIComponent(`${external.pathname}${external.search}`)}`;
      }
      return relOrAbsPath;
    } catch { return ""; }
  }
  const normalized = String(relOrAbsPath).replace(/\\/g, "/");
  if (IS_VERCEL) {
    const browserPdf = normalized.match(/^\/api\/process\/serverless\/jobs\/([0-9a-f-]{36})\/pdf$/i);
    if (browserPdf) return `/api/studysnap/dispatch?path=${encodeURIComponent(`/jobs/${browserPdf[1]}/pdf`)}`;
    if (normalized.startsWith("/api/")) return `/api/studysnap/proxy?path=${encodeURIComponent(normalized)}`;
  }
  const idx = normalized.indexOf("/uploads/");
  if (idx !== -1) {
    const assetPath = normalized.slice(idx);
    return IS_VERCEL ? `/api/studysnap/proxy?path=${encodeURIComponent(assetPath)}` : `${API_BASE_URL}${assetPath}`;
  }
  if (normalized.startsWith("/slides/")) return IS_VERCEL
    ? `/api/studysnap/proxy?path=${encodeURIComponent(normalized)}`
    : `${API_BASE_URL}${normalized}`;
  return `${API_BASE_URL}${normalized.startsWith("/") ? "" : "/"}${normalized}`;
}
