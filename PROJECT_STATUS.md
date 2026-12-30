# Public StudySnap release checkpoint

Updated: 2026-12-30

## Final V1 closure update

- Commit `75c2685de17b5dcffe123798a28abc73cd1a4d0a` is pushed to public GitHub `main`. It changes guest caption storage from a bare word array to a validated object containing words, style, color, font size, position, and sync offset. Existing word-array records are normalized on read.
- Backend regression after the fix: 124 tests, 121 passed, 3 skipped, 0 failed. The focused caption persistence test passed. Root, server, and client dependency audits previously returned 0 vulnerabilities. The current focused security regression covers invalid color input and ownership-scoped caption save/read; existing guest isolation/rate-limit evidence remains valid.
- Hosted test after the push: anonymous session/create/save/read/delete returned 200/201/200/200/200. The read returned the legacy caption word array only, so production did **not** demonstrate the new settings object. A second attempt after a wait returned the same legacy shape. No AI calls were made. The app/API may be on a newer Vercel deployment while the Render bridge is still on an older revision; `/health` gives only `{ok:true}` and does not expose a commit SHA.
- **Release blocker:** Render guest service must deploy commit `75c2685` (or a later commit containing it). Then rerun one metadata-only caption save/read test and confirm `style`, `textColor`, `fontSize`, `yPos`, and `syncOffset` survive. Do not declare V1 complete before this passes.
- Previously verified V1 evidence is retained: Groq transcription and extractive notes persisted from a controlled upload; fresh flashcards used Groq fallback and were persisted; sample downloads/image resizing and Reels audio-preserving export were verified as recorded in `TEST_REPORT.md`. Slide classification and slide PDF are deferred to V2 and are not release blockers.

## Current release

- Public app: `https://studysnap-recruiter-demo.vercel.app/`
- Protected owner app: `https://studysnap-ai-wheat.vercel.app/` (not changed; anonymous access still redirects to Vercel SSO).
- Public source repository: `https://github.com/chetturukhaleel/studysnap-ai-portfolio`
- Public source code fix `47719c729e2cde2a12dbc18f9faf3aaec0b5e654` is confirmed live on Render. Documentation checkpoint is now being reconciled on public `main`.
- Public Vercel deployment: `dpl_Ap1VsHzMCTvBLcqduQhzeMJ4sa7E`, Ready, Production alias assigned. This Vercel deployment is based on `0817fe7`; the later `35519f7` change is Render server logging, tests, and documentation.
- Guest Render service health is HTTP 200 and Atlas connectivity works.

## Verified in this continuation

- Vercel production environment contains `GUEST_BRIDGE_ORIGIN` and secret `GUEST_BRIDGE_TOKEN` in Production scope; values were never printed. A local validation confirmed the origin is HTTPS on the expected Render domain and the secret is not pullable.
- Anonymous session creation works. Direct Render calls without the private bridge token return 401.
- Production Atlas isolation works: owner-created job detail is visible only to that cookie session (other guest receives 404 and its list excludes the record); owner delete returns 200.
- Live per-guest daily job limit is 3; fourth metadata-only create returns 429; all temporary rate-test records were deleted.
- Public browser-native image resizing and PNG download works: 640×360 to 2560×1440, 0.09s single run, 527,458-byte output.
- Anonymous Chromium checked sample navigation/flashcard interaction, sample caption editing in browser storage, and 390×844 no-overflow.
- Vercel nested-path routing was fixed via an explicit rewrite to one function; Vercel request metadata confirms nested reads/deletes now route to the function.
- Backend test suite: 120 passed, 3 skipped. Client unit tests: 16 passed. Focused Mongoose pipeline tests: 3 passed.

## Media pipeline root cause and current status

The owner confirmed Render commit `d249d84` live, then later confirmed `47719c7` live at 8:24 PM IST. A controlled anonymous H.264/AAC speech-and-slide upload run after that confirmation created a job; frame classification still returned HTTP 500. The transcription lock fix worked: Groq returned a 208-character transcript with 37 word records, and the notes stage persisted 632 characters of extractive notes. The job was retrievable afterward (200). This single fixture confirms the narrow transcription/notes path, not general accuracy or human-lecture quality. No slide results, flashcards, PDF, or uploaded-job Reels output were inspected. Separately, the public bundled sample route downloaded valid SRT and VTT files (1,422 and 1,358 bytes) in mobile headless Chromium without provider requests. The full production run took about 29.9 seconds; the Groq transcription metric was 1,647 ms.

The frame-stage failure remains a release blocker. The Vercel response only exposes a generic error; the credential-safe enriched Render message/stack from the run is required to identify its cause. Do not repeat Gemini/provider calls until that frame exception is reviewed.

## Worktree and next actions

- Sanitized public candidate: `/private/tmp/studysnap-public-source-release`; original workspace and protected owner application remain untouched.
- Public `main` has source commit `75c2685de17b5dcffe123798a28abc73cd1a4d0a`. Backend tests pass (121, 3 skipped); the production bridge has not yet been behaviorally confirmed on this source revision.
- Do not reopen the `/frames` error: frame classification and slide PDF generation are explicitly deferred to V2.
- Next action is to deploy the public Render guest bridge from commit `75c2685` and run one no-AI, disposable guest metadata save/read for caption style/color/size/position/sync offset; delete the test job afterward.
- Once settings survive the hosted read, record the Render revision if available, rerun the focused and essential regression checks, and close V1. If the service still returns the legacy word-array shape, leave V1 open and report the deployment blocker.

## Security and hosting

- Public Vercel Hobby, dedicated Render Free service, Atlas guest-only database user. No hosting change, purchase, or private-app deployment occurred.
- Public site has anonymous access; signed Secure/HttpOnly guest cookies and server ownership checks separate visitors.
- The bridge token and AI keys remain server-side. Direct guest Render routes reject requests without the bridge token.
- Guest daily job and AI quotas, upload/audio/frame bounds, bounded provider concurrency, and 24-hour data expiry remain enabled.
- Public guest API does not generate slide PDFs; do not advertise this capability.
