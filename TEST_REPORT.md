# Test report

Run date: 2026-12-30. This report separates live anonymous evidence from local tests and provider-dependent failures.

## Final caption persistence and security checks

- Render `75c2685` is confirmed live. Fresh guest session/create/save/read/delete returned 200/201/200/200/200. The read preserved two words, neon style, custom color `#12AB34`, font size 44, y-position 71, and +0.25s sync offset. The disposable metadata job was deleted. No provider call was made.
- A separate invalid-style request returned 400 with the structured caption-settings validation error; its job was also deleted.
- Protected owner root returned 302 to Vercel Authentication. Direct anonymous request to the Render guest route returned 401. Guest `/health` returned 200 after service wake. No credential values were retrieved or displayed.
- Backend regression: 121 passed, 3 skipped, 0 failed; focused caption persistence: 1/1. Dependency audits previously returned zero findings in root, server, and client. Existing isolation, daily quota, TTL, bridge authentication, real AI, and artifact evidence remains in this report.
- V1 scope: slide classification and PDF generation deferred to V2; Gemini YouTube remains provider-dependent and was not called during closure.

## Live production checks

- Vercel deployment `dpl_Ap1VsHzMCTvBLcqduQhzeMJ4sa7E` is Ready and aliases `https://studysnap-recruiter-demo.vercel.app/`. Source deployed: public repository commit `0817fe7`.
- Render guest `/health`: HTTP 200, `{ "ok": true }` after the free service woke. Direct unauthenticated Render guest API request: 401.
- Anonymous Vercel guest session: 200 and Secure/HttpOnly cookie; guest capabilities reported configured provider flags. No key values were requested or displayed.
- Atlas isolation: two cookie jars. A created job and read it (201/200); B could not read it (404) and its list did not include A's job. A deleted it (200).
- Per-guest rate limit: advertised limit 3; three metadata-only creates returned 201 and the fourth returned 429. All three temporary test jobs were deleted.
- Anonymous browser-first upload after the owner confirmed Render commit `47719c7` live: controlled 12.17-second H.264/AAC 640×360 fixture. Session 200; job create 201; `/frames` 500; `/transcription/0` 200; completion and job reads 200. Groq returned a 208-character transcript with 37 word records; extractive notes persisted (632 characters). Total browser workflow elapsed about 29.9 s in this single local headless Chromium run; the transcription stage metric was 1,647 ms. No flashcard request appeared before inspection; no cards, classified slides, PDF, or Reels export are claimed. The frame response was generic 500 and needs the enriched Render exception.
- Anonymous image resizing: 640×360 PNG processed in 0.09 s (single browser run) to 2560×1440; downloaded output was 527,458 bytes and `sips` confirmed dimensions.
- Anonymous Chromium sample checks: sample flashcard flipped; sample caption edit saved in browser storage; at 390×844, the sample Reels route downloaded valid SRT (1,422 bytes) and VTT (1,358 bytes), with no horizontal overflow. The sample workflow made no Groq, Gemini, or Render requests.
- Private owner URL remained protected; anonymous request returned HTTP 302 to Vercel SSO.

## Routing fix

Vercel request metadata initially showed nested guest paths such as `/api/public/guest/jobs/:id` as `pathType=not_found`, even though `/session` and `/jobs` worked. The source now rewrites `/api/public/guest/:path*` to a single gateway function with a validated captured path. The production build manifest contains the nested catch-all rewrite, and live request metadata after deployment showed nested GET/DELETE paths reaching the streaming function. Regression verifies the rewrite path and replaces Render HTML 5xx pages with safe JSON.

## Local regression

- Backend: 121 passed, 3 skipped, 0 failed (124 tests). The first sandboxed run was interrupted because tests that bind localhost received `EPERM`; the successful run was authorized for loopback-only test servers.
- Client unit tests: 16 passed, 0 failed.
- Focused public gateway tests: 4 passed, 0 failed.
- Public guest Vite build: passed. Vercel production build: passed and packaged `api/public-guest` with the explicit rewrite.
- `git diff --check`: passed on the final release candidate after documentation reconciliation.
- Previously recorded controlled/mock guest E2E: Chromium 5/5 and WebKit 5/5; these are not evidence of successful hosted AI processing.
- Root, server, and client dependency audits reported zero vulnerabilities. A high-confidence heuristic scan inspected all 187 tracked paths and reachable commit patches: no current source secret matches and no tracked private media/database/key files; it found one placeholder-shaped Mongo URI in historical test commit `35519f7cfc32`, not a credential. Gitleaks CLI is not installed in this environment; a previous sanitized-history Gitleaks scan reported zero. No credential values were printed.

## V1 limits and V2 deferrals

- One controlled anonymous upload persisted 37 Groq word records, 265 characters of extractive notes, and 6 Groq fallback flashcards. Uploaded-job SRT/VTT downloads were 641/619 bytes. The actual captioned MP4 probed H.264/AAC at 640×360 and 12.167 s; decoded audio RMS was 0.164775 source vs 0.162777 output. Final hosted caption settings persistence passed. Gemini was not called in this closure run. Frame classification and PDF are deferred to V2.
- No live PDF artifact was generated; the guest API does not implement slide PDFs.
- The earlier frame-stage HTTP 500 remains without a detailed hosted log, but this stage is deferred to V2. It does not invalidate the independently persisted V1 transcript, notes, flashcards, or Reels artifacts.
- Cold-start timing and full media export on the hosted guest service were not measured. A read-only direct Render request timed out during wake-up at 20 seconds; a health request then returned 200 and the direct route returned 401. The service is expected to cold-start on free infrastructure.

## Mongoose guest pipeline fixes and post-fix run

- Audited server update operations and all aggregation expressions. The two array update pipelines in guest processing are the AI lease pipeline and transcription lock pipeline; both now pass `{ updatePipeline: true }`. Other `updateOne`, `updateMany`, and `findOneAndUpdate` operations use ordinary update documents. No other aggregation update pipeline was found under `server/src`.
- The first pipeline exception was reproduced with Mongoose `9.13.6` and the exact GuestCounter schema. Explicit pipeline mode fixed lease acquisition; an isolated temporary Mongo database verified indexes, lease persistence, daily counters, and the concurrency cap.
- The transcription lock had the same missing Mongoose option. Commit `47719c7` fixed it. After the owner confirmed this commit live, one anonymous browser upload created a job (201), frame classification returned 500, Groq transcription returned 200, completion and job reads returned 200. Groq produced 37 word records and 208 transcript characters; the extractive notes stage persisted 632 characters. The controlled fixture transcript matched its spoken reference. This is narrow fixture evidence, not a human-lecture accuracy or timestamp benchmark.
- One-run timing: 29.9 seconds end-to-end in headless Chromium, including browser media preparation; Groq transcription stage metric 1,647 ms. This is a single run, not a performance benchmark. No flashcard route appeared before inspection, and no flashcard, slide, PDF, uploaded-job Reels, or MP4 artifact is claimed from this run.
- Frame-stage errors from the earlier job `53f6da4b-cf05-4c04-a50a-6171304c509d` are historical V2 evidence; no Gemini retry was performed during V1 closure.
- Regression results: pipeline 3/3; backend 120 passed, 3 skipped, 0 failed; client 16/16. `git diff --check` passed. The restricted-sandbox backend attempt was interrupted after loopback `EPERM`; the successful full run used the authorized loopback test command.
