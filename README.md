# StudySnap

## V1 final release — 2027-01-02

The public guest app opens with a lightweight welcome and starts a single, credential-free Render wake request while the visitor can enter or explore the sample immediately. An opaque wake response is never considered readiness: the same-origin gateway must confirm health before a guest session starts. The recovery window is capped at 180 seconds, with a manual Retry fallback. Render Free can remain unavailable past that limit; the sample does not require a working guest session. The prior 2027-01-01 production attempt returned 503 throughout and did not recover automatically. In the final production idle-start test, three readiness 503s were followed by a successful session and upload controls in 19.711 seconds from browser start, with no refresh. The service sleep state was not independently verified; an earlier attempt timed out. V1 is frozen with this free-hosting limitation. Details are in [TEST_REPORT.md](TEST_REPORT.md).


> **V1.0.1 reliability patch (2027-01-01):** The public guest app automatically attempts bounded session recovery during Render startup and keeps the bundled sample available. Simulated recovery passed; recovery from an actual Render cold start has not yet been observed. See [release notes](RELEASE_NOTES.md).

> **V1 complete (2026-12-30):** Anonymous production workflows have evidence for Groq transcription, extractive notes, Groq-fallback flashcards, guest isolation, quotas, persistence, caption settings, SRT/VTT, captioned MP4 audio, and image resizing. The final caption round trip persisted words plus style, color, size, position, and sync offset. Slide classification and slide PDFs are explicitly deferred to V2; Gemini YouTube is provider-dependent.

StudySnap turns a lecture video into study notes and flashcards, and turns spoken audio into editable, synchronized social-video captions. It is a browser-first portfolio project: the source video stays on the visitor's device while the browser prepares bounded audio and frame requests.

## Try it

- **Public recruiter app:** [studysnap-recruiter-demo.vercel.app](https://studysnap-recruiter-demo.vercel.app/) — anonymous guest sessions, isolated job persistence, the bundled Sample Lecture, and browser-local image resizing are live. Real anonymous upload testing persisted Groq transcription, extractive notes, and six Groq fallback flashcards. Reels generated SRT/VTT and an H.264/AAC MP4 with decoded audio. A final production read confirmed that words, style, custom color, size, position, and sync offset persist.
- **Owner application:** [studysnap-ai-wheat.vercel.app](https://studysnap-ai-wheat.vercel.app/) — private and protected by Vercel Authentication.

The public guest API uses a separate Render service and Atlas database credential. A server-side gateway token is held in Vercel and Render only. The protected owner application remains a separate Vercel project.

## Features

- **Sample lecture:** bundled notes and flashcards; explore the study and caption interfaces without an account or provider quota; the guest home page may start its bounded backend initialization in the background. Sample data is clearly labeled and is not represented as generated output.
- **Browser-first video study workflow:** native browser video decoding and Canvas frame sampling, with lazy FFmpeg.wasm audio compression. The browser submits bounded JPEG frames and compressed audio rather than the source video. A controlled anonymous run persisted 37 Groq word records, extractive notes, and six source-grounded Groq flashcards. Frame classification and slide PDFs are deferred to V2; the optional frame stage is not represented as successful.
- **Transcription and study materials:** server-side Groq Whisper word timestamps, source-grounded notes, and validated flashcards with a Groq fallback. Direct Gemini YouTube analysis can produce notes when the provider's public URL input and quota are available; it does not provide the downloaded source, transcript, slides, or captions.
- **Reels Caption Studio:** editable word timing, eleven caption presets, synchronization offset, real SRT/VTT downloads, and browser-side captioned MP4 export. Hosted export preserved audible audio (decoded RMS 0.164775 source vs 0.162777 output), used H.264/AAC at 640×360, and measured 12.167 s output duration. Hosted persistence check retained `neon`, `#12AB34`, size 44, y-position 71, and +0.25s offset after reload.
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

- The browser extracts frames and audio once, keeps source footage local, and sends bounded stages sequentially. Guest session startup uses bounded backoff for temporary gateway or network failures; job creation and AI requests are not automatically retried by the recovery flow. Existing idempotency protections remain in place.
- FFmpeg.wasm and route modules are lazy-loaded. The media WASM asset is about 34.7 MB uncompressed (about 12.2 MB gzip); it is fetched only when local audio or MP4 work needs it.
- A real anonymous production check verified session creation, Atlas job create/read/delete, cross-guest list isolation, cross-guest detail returning 404, and a three-job guest limit returning 429 on the fourth create. The rate-limit test deleted all three temporary jobs.
- A controlled 11.94-second audio fixture produced 37 Groq word records, 265 characters of extractive notes, and six Groq fallback flashcards. Reels persisted edited words and produced SRT (641 bytes), VTT (619 bytes), and a playable MP4 with H.264/AAC and audible decoded audio. A final no-AI Atlas read-after-write confirmed all caption settings.
- Root cause found locally against Mongoose 9.13.6: two quota/concurrency updates send aggregation pipelines and require `{ updatePipeline: true }`. Without that option, Mongoose throws before a command reaches MongoDB. The fixes preserve atomic slot-count conditions. An isolated temporary MongoDB integration check passed. Frame classification still has a hosted error, but frame classification and PDFs are deferred to V2, so this is not a V1 blocker.
- A real anonymous image-resize workflow converted a 640×360 PNG to a downloadable 2560×1440 PNG in 0.09 seconds in the browser (single run, local machine). This is conventional Canvas interpolation, not AI super-resolution.
- The public guest V1.0.1 Vercel production deployment is `dpl_3pURrq4o3BWMQrBhj3CbBXh4MHsx`. Its application patch and test files match the published source; documentation was updated after deployment. The preceding release fixed a nested guest route-mapping defect.
- V1.0.1 verification passed 20 client unit tests, 5 gateway tests, client lint and public build, plus 2 simulated browser recovery tests both locally and on the deployed public app. A live guest session displayed limits and upload controls, and the bundled sample opened. No actual cold-start recovery was observed during that live check. Earlier hosted upload, Atlas, provider, and artifact checks are recorded in `TEST_REPORT.md`.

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
| Guest API/gateway security | Focused tests passed locally; hosted owner isolation, quotas, bridge rejection, and caption validation/read-after-write passed. |
| Backend regression | 121 passed, 3 skipped, 0 failed (124 total). |
| Client unit tests | 16/16 passed. |
| Browser tests | Guest E2E: 5/5 Chromium and 5/5 WebKit; bundled sample: 3/3 in each engine. Browser tests used controlled local fixtures/mocked service responses. |
| Production build | Public guest Vite build passed locally. |
| Real anonymous hosted processing | **Verified for V1 core.** Controlled upload persisted 37 Groq word records, extractive notes, and six Groq fallback cards. Slide workflow is deferred to V2. Reels exported SRT/VTT and audio-preserving H.264/AAC MP4. Caption settings persisted in a final Atlas-backed round trip. |
| Guest Atlas isolation and quota | **Verified on production.** Two anonymous sessions were isolated; owner deletion succeeded; configured per-guest daily job limit was enforced. |
| Sample SRT/VTT download | **Verified on production sample.** Headless Chromium downloaded valid 1,422-byte SRT and 1,358-byte VTT files; no provider request was made. |
| Public image resizing and download | **Verified on production.** Actual 2560×1440 PNG downloaded from a 640×360 input. |
| Private application | Existing deployment is protected and was not changed by this public-demo branch. |

The guest backend may report partial completion when the optional V2 slide stage cannot produce a real PDF. The bundled sample contains no slide PDF or source video. Do not claim a PDF, caption, transcript, or AI result exists unless that artifact was actually produced. Render Free cold-starts can delay the first API request; no keep-alive traffic is used.

## Security

This repository is a sanitized public snapshot, not the original repository history. The original workspace/history remains private because it contains local credential material. Public guest keys and database credentials are runtime secrets only. The Vercel project is intended for anonymous traffic, so it must keep global daily quotas and concurrency caps enabled, use the separate least-privilege guest database user, and never expose private Job Library endpoints.

## License and media

Sample content and screenshots are bundled from the project and are labeled as sample material. User-selected media is not bundled or uploaded as source video. Verify rights before processing any media you do not own or have permission to use.
