# StudySnap

StudySnap turns a lecture video into study notes and flashcards, and turns spoken audio into editable, synchronized social-video captions. It is a browser-first portfolio project: the source video stays on the visitor's device while the browser prepares bounded audio and frame requests.

## Try it

- **Public recruiter app:** [studysnap-recruiter-demo.vercel.app](https://studysnap-recruiter-demo.vercel.app/) — anonymous guest sessions, isolated job persistence, the bundled Sample Lecture, and browser-local image resizing are live. A real anonymous controlled upload after the confirmed Render `47719c7` deployment persisted a Groq transcript and extractive notes. Frame classification still returns HTTP 500; flashcards and uploaded-job Reels remain unverified.
- **Owner application:** [studysnap-ai-wheat.vercel.app](https://studysnap-ai-wheat.vercel.app/) — private and protected by Vercel Authentication.

The public guest API uses a separate Render service and Atlas database credential. A server-side gateway token is held in Vercel and Render only. The protected owner application remains a separate Vercel project.

## Features

- **Sample lecture:** bundled notes and flashcards; explore the study and caption interfaces without an account, API request, or provider quota. Sample data is clearly labeled and is not represented as generated output.
- **Browser-first video study workflow (implemented; hosted AI stages currently blocked):** native browser video decoding and Canvas frame sampling, with lazy FFmpeg.wasm audio compression. The browser submits bounded JPEG frames and compressed audio rather than the source video. A controlled anonymous run after the confirmed `47719c7` Render deploy produced a real 37-word Groq transcript and extractive notes. The same run still received HTTP 500 from frame classification, so the upload workflow is partial; flashcards and uploaded-job Reels exports remain unverified.
- **Transcription and study materials:** server-side Groq Whisper word timestamps, source-grounded notes, and validated flashcards with a Groq fallback. Direct Gemini YouTube analysis can produce notes when the provider's public URL input and quota are available; it does not provide the downloaded source, transcript, slides, or captions.
- **Reels Caption Studio:** editable word timing, eleven caption presets, synchronization offset, SRT/VTT downloads, and local captioned MP4 export. A guest must reselect the original video for a burned-in export; sample media has no source footage.
- **Image resizing:** local browser-side resampling and downloadable PNG output. This is conventional interpolation, not AI super-resolution.
- **Guest privacy:** signed, HttpOnly, Secure, SameSite cookie; server-side owner checks; guest-only database namespace; data TTL; idempotent stages; per-guest and global daily limits; bounded provider concurrency; provider keys remain server-side.

## Architecture

```mermaid
flowchart LR
    Visitor[Anonymous browser]
    Video[Local source video]
    Decode[HTML video + Canvas]
    Audio[Lazy FFmpeg.wasm audio compression]
    API[Vercel Node gateway\nstreaming proxy]
    Bridge[Dedicated Render Free guest API]
    Auth[Signed guest session\nowner-scoped operations]
    Store[(MongoDB Atlas\nstudysnap_public only)]
    Groq[Groq Whisper + Groq chat]
    Gemini[Gemini direct YouTube\noptional slide classification]
    Export[Browser SRT/VTT + MP4]

    Visitor --> Decode
    Video -. stays on device .-> Decode
    Decode --> Audio
    Decode -->|bounded frames + compressed audio| API
    API -->|private bridge token| Bridge
    Bridge --> Auth
    Auth --> Store
    Bridge --> Groq
    Bridge --> Gemini
    Visitor --> Export
```

The public deployment is a separate Vercel project and a dedicated Render Free guest API service. It does not share the private application's guest jobs or database credentials. Vercel streams same-origin requests to the Render service with a private gateway token; the Render service rejects direct requests that lack that token. The guest service validates a signed cookie on each data operation. Jobs and counters use a separately scoped Atlas database credential and expire. The default guest limits are three video jobs per guest per UTC day, fifty globally, two concurrent AI calls, and twenty-four-hour retention. Operators can lower these limits through server-only configuration.

## Engineering and performance notes

- The browser extracts frames and audio once, keeps source footage local, and sends bounded stages sequentially. Retries use idempotency keys and do not create a second job.
- FFmpeg.wasm and route modules are lazy-loaded. The media WASM asset is about 34.7 MB uncompressed (about 12.2 MB gzip); it is fetched only when local audio or MP4 work needs it.
- A real anonymous production check verified session creation, Atlas job create/read/delete, cross-guest list isolation, cross-guest detail returning 404, and a three-job guest limit returning 429 on the fourth create. The rate-limit test deleted all three temporary jobs.
- A controlled 12.17-second H.264/AAC speech-and-slide fixture was uploaded through the browser after the confirmed 47719c7 Render deploy. The job persisted, Groq returned 37 word records and extractive notes, but `/frames` returned HTTP 500. Flashcards and Reels were not inspected. The enriched Render exception is required to diagnose the frame stage.
- Root cause found locally against the same Mongoose 9.13.6 dependency: the quota/concurrency lease sends an aggregation update pipeline without Mongoose's required `updatePipeline: true` option. The resulting `MongooseError` occurs before provider inference. The fix preserves the atomic slot-count condition and explicitly opts into pipeline handling; an isolated temporary MongoDB integration check passed after the change. The separate transcription-lock pipeline fix was confirmed live by Render and the hosted transcription/notes path then succeeded. Frame classification remains blocked by a separate 500 whose enriched Render exception is pending.
- A real anonymous image-resize workflow converted a 640×360 PNG to a downloadable 2560×1440 PNG in 0.09 seconds in the browser (single run, local machine). This is conventional Canvas interpolation, not AI super-resolution.
- The public guest Vercel production deployment is `dpl_Ap1VsHzMCTvBLcqduQhzeMJ4sa7E`, deployed from public source commit `0817fe7`. A route-mapping defect was fixed after Vercel request logs showed nested job paths as `not_found`.
- Local guest E2E suites previously passed with controlled fixtures and mocked service responses; they do not override the failed real hosted AI result.

## Technology

React 19, Vite 7, React Router, Tailwind CSS, Node.js 26, Express, Vercel Node functions, Mongoose/MongoDB Atlas, Groq Whisper and chat models, Google Gemini, HTML video, Canvas, FFmpeg.wasm, Playwright, and Node's built-in test runner.

## Screenshots

These sanitized captures show the bundled sample, not live AI processing.

| Desktop sample | Mobile flashcards |
| --- | --- |
| ![Desktop Sample Lecture notes](qa-evidence/browser/public-demo-desktop.png) | ![Mobile sample flashcards](qa-evidence/browser/public-demo-mobile.png) |

## Local setup

Requirements: Node.js 26 and npm. Local server-side video processing additionally uses FFmpeg/FFprobe; the browser-first and sample workflows do not require a local MongoDB instance for the sample.

```sh
cp .env.example server/.env
# Set local MONGODB_URI and provider credentials in server/.env if testing AI.
npm ci
npm --prefix server ci
npm --prefix client ci
npm start
```

The Vite client runs at `http://localhost:5173`; the local API runs at `http://127.0.0.1:3001`. Never commit `server/.env` or put provider credentials in a `VITE_*` variable.

## Public guest configuration

The separate guest-only Render service requires an Atlas user restricted to the `studysnap_public` database, its own session signing secret, an internal bridge token, the exact public origin, and server-only Groq/Gemini credentials. Keep these in Render's server environment. The Vercel Production project needs only the Render service origin and the same internal bridge token. Use server-only `GUEST_*` names; Vercel treats `PUBLIC_*` names as browser-visible and rejects them as secrets. The guest service uses its own database URI and never uses the owner's production database URI.

The guest API is fail-closed when database or session configuration is missing. AI capabilities are reported unavailable if provider keys are absent; the bundled sample continues to work. Do not solve MongoDB egress restrictions by adding a broad Atlas IP allowlist. Vercel Hobby functions use dynamic outbound IPs without a published fixed range, so the public Render guest service is the database egress boundary. Add only the service's regional Render egress ranges to Atlas, and use an Atlas user restricted to `studysnap_public`.

For Vercel, configure the public project root at the repository root. `vercel.json` builds the client and deploys only `api/public/guest/[...path].mjs`, a bounded streaming gateway. For Render, create the separate guest-only service from `render.yaml`; it does not run FFmpeg or the legacy media worker. The private app's protected Vercel project and original Render service are separate and must not be repointed.

## Verification status

| Area | Evidence / status |
| --- | --- |
| Guest API/gateway security | 14/14 focused tests passed locally with mocked storage/provider adapters. This is not proof of Atlas isolation in production. |
| Backend regression | 114 passed, 3 skipped, 0 failed. |
| Client unit tests | 16/16 passed. |
| Browser tests | Guest E2E: 5/5 Chromium and 5/5 WebKit; bundled sample: 3/3 in each engine. Browser tests used controlled local fixtures/mocked service responses. |
| Production build | Public guest Vite build passed locally. |
| Real anonymous hosted processing | **Partially verified.** After Render `47719c7`, a controlled H.264/AAC upload persisted 37 Groq word records and 632 characters of extractive notes. Frame classification returned HTTP 500; flashcards and uploaded-job Reels remain unverified. |
| Guest Atlas isolation and quota | **Verified on production.** Two anonymous sessions were isolated; owner deletion succeeded; configured per-guest daily job limit was enforced. |
| Sample SRT/VTT download | **Verified on production sample.** Headless Chromium downloaded valid 1,422-byte SRT and 1,358-byte VTT files; no provider request was made. |
| Public image resizing and download | **Verified on production.** Actual 2560×1440 PNG downloaded from a 640×360 input. |
| Private application | Existing deployment is protected and was not changed by this public-demo branch. |

The guest backend deliberately reports partial completion when a real slide PDF is not generated. The bundled sample contains no slide PDF or source video. Do not claim a PDF, caption, transcript, or AI result exists unless that artifact was actually produced.

## Security

This repository is a sanitized public snapshot, not the original repository history. The original workspace/history remains private because it contains local credential material. Public guest keys and database credentials are runtime secrets only. The Vercel project is intended for anonymous traffic, so it must keep global daily quotas and concurrency caps enabled, use the separate least-privilege guest database user, and never expose private Job Library endpoints.

## License and media

Sample content and screenshots are bundled from the project and are labeled as sample material. User-selected media is not bundled or uploaded as source video. Verify rights before processing any media you do not own or have permission to use.
