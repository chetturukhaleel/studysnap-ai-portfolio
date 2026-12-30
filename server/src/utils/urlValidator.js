const ALLOWED_YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "youtu.be",
  "music.youtube.com",
]);

/**
 * Validates that a URL is a safe HTTP(S) YouTube URL with no embedded credentials
 * or shell-dangerous surprises.
 * @param {string} rawUrl
 * @returns {{ valid: boolean, url?: string, error?: string }}
 */
export function validateYouTubeUrl(rawUrl) {
  if (typeof rawUrl !== "string") {
    return { valid: false, error: "URL must be a string" };
  }

  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) {
    return { valid: false, error: "Please provide a valid YouTube URL" };
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, error: "Invalid URL format" };
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { valid: false, error: "Only http and https URLs are allowed" };
  }

  if (parsed.username || parsed.password) {
    return { valid: false, error: "URLs with embedded credentials are not allowed" };
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_YOUTUBE_HOSTS.has(host)) {
    return { valid: false, error: "Only YouTube URLs are supported" };
  }

  // Ensure a video identifier is present for standard links
  if (host === "youtu.be") {
    const id = parsed.pathname.slice(1).split("/")[0];
    if (!/^[A-Za-z0-9_-]{6,20}$/.test(id)) {
      return { valid: false, error: "Invalid youtu.be video URL" };
    }
  } else {
    const isWatch = parsed.pathname === "/watch" && /^[A-Za-z0-9_-]{6,20}$/.test(parsed.searchParams.get("v") || "");
    const isShortsOrEmbed = /^\/(shorts|embed|live)\/[A-Za-z0-9_-]{6,20}/.test(parsed.pathname);
    if (!isWatch && !isShortsOrEmbed) {
      return { valid: false, error: "URL must point to a valid YouTube video, short, or live stream" };
    }
  }

  return { valid: true, url: parsed.toString() };
}
