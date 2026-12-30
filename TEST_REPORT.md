# Test report

Run date: 2026-12-30. This report separates live anonymous evidence from local tests and provider-dependent failures.

## Live production checks

- Vercel deployment `dpl_Ap1VsHzMCTvBLcqduQhzeMJ4sa7E` is Ready and aliases `https://studysnap-recruiter-demo.vercel.app/`. Source deployed: public repository commit `0817fe7`.
- Render guest `/health`: HTTP 200, `{ "ok": true }` after the free service woke. Direct unauthenticated Render guest API request: 401.
- Anonymous Vercel guest session: 200 and Secure/HttpOnly cookie; guest capabilities reported configured provider flags. No key values were requested or displayed.
- Atlas isolation: two cookie jars. A created job and read it (201/200); B could not read it (404) and its list did not include A's job. A deleted it (200).
- Per-guest rate limit: advertised limit 3; three metadata-only creates returned 201 and the fourth returned 429. All three temporary test jobs were deleted.
- Anonymous browser-first upload: controlled 12.17-second H.264/AAC 640×360 video, generated locally using offline macOS speech and a slide image. The browser created a job; frame classification and Whisper transcription endpoints returned HTTP 500. The flow then marked the job failed. No AI result was accepted. Render service logs are required to identify the internal/provider cause.
- Anonymous image resizing: 640×360 PNG processed in 0.09 s (single browser run) to 2560×1440; downloaded output was 527,458 bytes and `sips` confirmed dimensions.
- Anonymous Chromium sample check: homepage and guest limits loaded, sample flashcard was interactive, sample caption edit saved in browser storage, and 390×844 layout had no horizontal overflow.
- Private owner URL remained protected; anonymous request returned HTTP 302 to Vercel SSO.

## Routing fix

Vercel request metadata initially showed nested guest paths such as `/api/public/guest/jobs/:id` as `pathType=not_found`, even though `/session` and `/jobs` worked. The source now rewrites `/api/public/guest/:path*` to a single gateway function with a validated captured path. The production build manifest contains the nested catch-all rewrite, and live request metadata after deployment showed nested GET/DELETE paths reaching the streaming function. Regression verifies the rewrite path and replaces Render HTML 5xx pages with safe JSON.

## Local regression

- Backend: 120 passed, 3 skipped, 0 failed (123 tests). The first sandboxed run was interrupted because tests that bind localhost received `EPERM`; the successful run was authorized outside the restricted network sandbox.
- Client unit tests: 16 passed, 0 failed.
- Focused public gateway tests: 4 passed, 0 failed.
- Public guest Vite build: passed. Vercel production build: passed and packaged `api/public-guest` with the explicit rewrite.
- `git diff --check`: passed before the latest documentation reconciliation.
- Previously recorded controlled/mock guest E2E: Chromium 5/5 and WebKit 5/5; these are not evidence of successful hosted AI processing.
- Previous dependency audits and Gitleaks scans on the sanitized repository reported zero findings. A fresh scan is required after current documentation and gateway changes.

## Not verified or blocked

- Real Groq transcription, notes, flashcards, Gemini YouTube analysis, slide classification, and uploaded-job caption exports are not production-verified. The single real hosted upload against confirmed `d249d84` failed at frame and transcription stages with 500; no AI output was accepted.
- No live PDF artifact was generated; the guest API does not implement slide PDFs.
- Render request-level error logs are not available to the current CLI identity. No second AI upload was attempted after the valid speech fixture failed.
- Cold-start timing and full media export on the hosted guest service were not measured.

## Mongoose guest pipeline fixes

- Reproduced the exception using Mongoose `9.13.6` and the real guest schema against an isolated temporary local Mongo database: passing an array update pipeline to `Model.updateOne()` without `{ updatePipeline: true }` throws `MongooseError: Cannot pass an array to query updates unless the updatePipeline option is set.`
- Added the Mongoose option while retaining a single atomic conditional update for the AI concurrency slot. Added regression tests for explicit pipeline mode and a full-slot 429.
- Re-ran the same lease, counter, schema, and index operations against the temporary database after the fix: lease persisted, concurrency cap held, quota counter incremented, and job schema create passed. The isolated database was dropped.
- Focused guest tests: 19/19 passed. Full backend: 119 passed, 3 skipped, 0 failed. Client unit tests: 16/16 passed.
- Owner confirmed `d249d84c7438104b89ab8c36e6f7080ce33889ee` is live on Render. One controlled anonymous 12.17-second H.264/AAC upload then created a job (201), but `/frames` and `/transcription/0` returned 500; the browser marked the job failed. No transcript, notes, flashcards, or Reels output was produced. The enriched frame-stage diagnostic is still required; do not retry Gemini until its exception is understood.
- Code review found a second array update in the transcription lock using Mongoose 9 without `{ updatePipeline: true }`. The transcription route now calls a helper that supplies the option, with a focused regression test. This fix is locally verified but not yet deployed; it is not evidence that frame classification is fixed.
- Focused pipeline tests: 3/3 passed. Backend suite: 120 passed, 3 skipped, 0 failed (123 total). Client unit tests: 16/16 passed. A preceding restricted-sandbox full-suite attempt hit `EPERM` on loopback tests and was interrupted; the successful backend run used the authorized loopback test command.
