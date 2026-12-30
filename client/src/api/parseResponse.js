export async function parseJsonSafe(res) {
  const text = await res.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    const contentType = res.headers?.get?.("content-type") || "";
    const looksLikeHtml = /text\/html/i.test(contentType) || /^\s*(?:<!doctype\s+html|<html[\s>])/i.test(text);
    if (looksLikeHtml) {
      return { error: `The server returned an HTML error page (HTTP ${res.status}). The page was hidden; retry or report the status code.` };
    }
    return { error: `The server returned a non-JSON response (HTTP ${res.status}).` };
  }
}
