# Public StudySnap release checkpoint

Updated: 2026-12-30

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
- The transcription fix `47719c7` was confirmed live before this run; Render `/health` returns 200 but does not expose the revision. Public `main` currently has a documentation checkpoint after the code commit.
- Review the enriched Render diagnostic for the frame-stage error from the post-8:24 PM IST upload (controlled job `53f6da4b-cf05-4c04-a50a-6171304c509d`).
- Fix the frame-stage root cause from its logged exception; do not repeat Gemini calls before review.
- Verify flashcards and Reels in the same guest session where possible, then run a targeted hosted retest after the frame fix and inspect outputs.
- Keep AI workflows blocked in `FEATURE_MATRIX.md` until the hosted outputs are inspected; stop on quota errors.
- Refresh the final QA/security evidence and reconcile docs after hosted acceptance.

## Security and hosting

- Public Vercel Hobby, dedicated Render Free service, Atlas guest-only database user. No hosting change, purchase, or private-app deployment occurred.
- Public site has anonymous access; signed Secure/HttpOnly guest cookies and server ownership checks separate visitors.
- The bridge token and AI keys remain server-side. Direct guest Render routes reject requests without the bridge token.
- Guest daily job and AI quotas, upload/audio/frame bounds, bounded provider concurrency, and 24-hour data expiry remain enabled.
- Public guest API does not generate slide PDFs; do not advertise this capability.
