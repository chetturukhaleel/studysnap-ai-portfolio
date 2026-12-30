# Architecture

## Runtime boundaries

The owner application and the anonymous recruiter application are separate Vercel projects. The public project builds the same React/Vite source with `VITE_PUBLIC_GUEST=true`; the protected owner project uses its existing production build and remains behind Vercel Authentication.

```mermaid
flowchart LR
  Browser[Anonymous browser]
  Media[HTML video + Canvas]
  Wasm[Lazy FFmpeg.wasm]
  Gateway[Vercel Node streaming gateway]
  GuestAPI[Dedicated Render Free guest API]
  Cookie[Signed HttpOnly guest cookie]
  GuestDB[(Dedicated Atlas guest database)]
  Groq[Groq Whisper + chat]
  Gemini[Gemini URL and frame analysis]
  LocalExport[Browser subtitle/MP4/image exports]

  Browser --> Media
  Media --> Wasm
  Media -->|bounded frames/audio metadata| Gateway
  Gateway -->|private bridge token| GuestAPI
  GuestAPI --> Cookie
  Cookie --> GuestDB
  GuestAPI --> Groq
  GuestAPI --> Gemini
  Browser --> LocalExport
```

## Media path

For an uploaded source, the browser reads media metadata, uses native decoding/Canvas for representative frames, and lazily loads FFmpeg.wasm to produce bounded compressed audio chunks. The original file remains on the device. Browser cancellation aborts the current stage. The backend accepts frame/audio chunks sequentially and persists only transcript/notes/cards/metadata, not the raw source file.

Reels captioned video output is local: the visitor reselects the original video, the browser renders the current caption track, and the existing FFmpeg.wasm export path creates the downloadable media. SRT/VTT are generated in the browser. Image resize uses browser decode and canvas resampling.

Direct YouTube analysis passes a validated canonical URL to Gemini from the server when configured. It is not a source download and cannot produce original-audio transcription, slide images, or a captioned source video.

## Guest security and lifecycle

- Session bootstrap issues an opaque HMAC-signed token in a Secure, HttpOnly, SameSite=Strict `__Host-` cookie. The raw token is never returned to page JavaScript.
- Each job and write query is filtered by a hash derived from the verified cookie; unknown or foreign job IDs return the same not-found response.
- Guest documents and daily counter documents have MongoDB TTL expiry. Source files are not stored.
- Idempotency keys protect job creation and provider stages from double submissions. A failed stage does not delete successful transcript/frame metadata.
- Atomic database counters cap guest and global daily use. Database leases cap active provider calls to one per guest and two globally by default.
- Request sizes, video metadata, frame counts, audio bytes, durations, word timings, and provider output are validated. Logs contain only bounded error metadata, not credentials or media payloads.
- Atlas and provider credentials plus the signing secret are server-only `GUEST_*` values on the dedicated Render guest service. Vercel stores only the Render origin and bridge token. Vercel refuses secret values prefixed with `PUBLIC_` because those names imply client exposure.

## Deployment constraint

Vercel Hobby function outbound addresses are dynamic and Vercel does not publish a fixed allowlist range. The Vercel gateway therefore does not connect directly to Atlas. The dedicated Render guest service uses regional Render outbound ranges and a separately scoped Atlas user/database. Add only the service's displayed regional ranges to Atlas; do not widen the production allowlist to `0.0.0.0/0`.
