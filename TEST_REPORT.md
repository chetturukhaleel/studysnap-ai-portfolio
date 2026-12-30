# Test report

Run date: 2026-12-30. This report separates live anonymous evidence from local tests and provider-dependent failures.

## Final caption persistence check

- Source commit `75c2685de17b5dcffe123798a28abc73cd1a4d0a` is on public `main`. Backend regression: 121 passed, 3 skipped, 0 failed; focused caption settings persistence: 1/1 passed.
- Hosted no-AI round trips used fresh anonymous sessions and disposable metadata jobs, and deleted each test job. Session/create/save/read/delete returned 200/201/200/200/200, but GET still returned only the legacy array of words, without style/color/layout/sync fields. Repeating after waiting did not change the response. Treat this as evidence that the Render guest bridge has not deployed the source fix, not as verified production behavior.
- Render `/health` remains HTTP 200 but does not identify a revision. A service deploy of `75c2685` and one successful hosted save/read verification remain required. No provider quota was consumed.
- V1 scope decision: slide classification and PDF generation are deferred to V2 per release instructions. Gemini YouTube remains provider-dependent. Neither is a V1 release gate.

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

- Backend: 120 passed, 3 skipped, 0 failed (123 tests). The first sandboxed run was interrupted because tests that bind localhost received `EPERM`; the successful run was authorized outside the restricted network sandbox.
- Client unit tests: 16 passed, 0 failed.
- Focused public gateway tests: 4 passed, 0 failed.
- Public guest Vite build: passed. Vercel production build: passed and packaged `api/public-guest` with the explicit rewrite.
- `git diff --check`: passed before the latest documentation reconciliation.
- Previously recorded controlled/mock guest E2E: Chromium 5/5 and WebKit 5/5; these are not evidence of successful hosted AI processing.
- Previous dependency audits and Gitleaks scans on the sanitized repository reported zero findings. A fresh scan is required after current documentation and gateway changes.

## Not verified or blocked

- One controlled anonymous upload persisted 37 Groq word records, 265 characters of extractive notes, and 6 Groq fallback flashcards. Uploaded-job SRT/VTT downloads were 641/619 bytes. The actual captioned MP4 probed H.264/AAC at 640×360 and 12.167 s; decoded audio RMS was 0.164775 source vs 0.162777 output. Hosted caption style/color/layout/sync persistence remains unverified as described below. Gemini was not called in this closure run. Frame classification and PDF are deferred to V2.
- No live PDF artifact was generated; the guest API does not implement slide PDFs.
- Render request-level error logs are not available to the current CLI identity. One post-`47719c7` run was completed; no further provider request is warranted until the frame-stage diagnostic is reviewed.
- Cold-start timing and full media export on the hosted guest service were not measured.

## Mongoose guest pipeline fixes and post-fix run

- Audited server update operations and all aggregation expressions. The two array update pipelines in guest processing are the AI lease pipeline and transcription lock pipeline; both now pass `{ updatePipeline: true }`. Other `updateOne`, `updateMany`, and `findOneAndUpdate` operations use ordinary update documents. No other aggregation update pipeline was found under `server/src`.
- The first pipeline exception was reproduced with Mongoose `9.13.6` and the exact GuestCounter schema. Explicit pipeline mode fixed lease acquisition; an isolated temporary Mongo database verified indexes, lease persistence, daily counters, and the concurrency cap.
- The transcription lock had the same missing Mongoose option. Commit `47719c7` fixed it. After the owner confirmed this commit live, one anonymous browser upload created a job (201), frame classification returned 500, Groq transcription returned 200, completion and job reads returned 200. Groq produced 37 word records and 208 transcript characters; the extractive notes stage persisted 632 characters. The controlled fixture transcript matched its spoken reference. This is narrow fixture evidence, not a human-lecture accuracy or timestamp benchmark.
- One-run timing: 29.9 seconds end-to-end in headless Chromium, including browser media preparation; Groq transcription stage metric 1,647 ms. This is a single run, not a performance benchmark. No flashcard route appeared before inspection, and no flashcard, slide, PDF, uploaded-job Reels, or MP4 artifact is claimed from this run.
- The remaining frame response is generic HTTP 500. The enriched Render error text was not present in the user's message or available to this CLI; inspect the diagnostic for controlled job `53f6da4b-cf05-4c04-a50a-6171304c509d` before another Gemini request.
- Regression results: pipeline 3/3; backend 120 passed, 3 skipped, 0 failed; client 16/16. `git diff --check` passed. The restricted-sandbox backend attempt was interrupted after loopback `EPERM`; the successful full run used the authorized loopback test command.
