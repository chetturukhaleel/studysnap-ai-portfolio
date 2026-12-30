#!/usr/bin/env bash
set -euo pipefail

readonly YTDLP_VERSION="2026.12.12"
readonly YTDLP_BASE="https://github.com/yt-dlp/yt-dlp/releases/download/${YTDLP_VERSION}"
readonly DESTINATION="${1:-$(cd "$(dirname "$0")/.." && pwd)/bin/yt-dlp}"

if [[ "$(uname -s)" != "Linux" ]]; then
  echo "Skipping Linux yt-dlp installer on non-Linux host."
  exit 0
fi

case "$(uname -m)" in
  x86_64)
    asset="yt-dlp_linux"
    expected="57fb976d662123be366065e364f0f4a8924007c2988c7b1ca3b309201333cc7a"
    ;;
  aarch64|arm64)
    asset="yt-dlp_linux_aarch64"
    expected="13bfe554bc33a4c476a57f95484ddc3003a67d57381002ce2193005b84cbb81a"
    ;;
  *)
    echo "Unsupported Linux architecture: $(uname -m)" >&2
    exit 2
    ;;
esac

mkdir -p "$(dirname "$DESTINATION")"
actual=""
if [[ -x "$DESTINATION" ]]; then
  actual="$(sha256sum "$DESTINATION" | awk '{print $1}')"
fi
if [[ "$actual" != "$expected" ]]; then
  tmp="${DESTINATION}.download.$$"
  trap 'rm -f "$tmp"' EXIT
  curl --fail --location --silent --show-error "${YTDLP_BASE}/${asset}" --output "$tmp"
  actual="$(sha256sum "$tmp" | awk '{print $1}')"
  if [[ "$actual" != "$expected" ]]; then
    echo "yt-dlp SHA-256 mismatch for ${asset}" >&2
    exit 1
  fi
  chmod 0755 "$tmp"
  mv "$tmp" "$DESTINATION"
  trap - EXIT
fi

version="$("$DESTINATION" --version)"
if [[ "$version" != "$YTDLP_VERSION" ]]; then
  rm -f "$DESTINATION"
  echo "Unexpected yt-dlp version: ${version}" >&2
  exit 1
fi
printf 'Verified yt-dlp %s (%s).\n' "$version" "$(uname -m)"
if [[ "${VERIFY_FFMPEG:-0}" == "1" ]]; then
  if ! command -v ffmpeg >/dev/null || ! command -v ffprobe >/dev/null; then
    echo "FFmpeg and FFprobe must be installed in the Linux image." >&2
    exit 1
  fi
  if ! ffmpeg -hide_banner -filters 2>&1 | grep -qE '[[:space:]]subtitles[[:space:]]'; then
    echo "FFmpeg is missing the subtitles/libass filter required for MP4 caption export." >&2
    exit 1
  fi
  printf 'Verified FFmpeg %s; FFprobe %s; libass subtitles filter available.\n' \
    "$(ffmpeg -version | head -1)" "$(ffprobe -version | head -1)"
fi
