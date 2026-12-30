# Public StudySnap release checkpoint

Updated: 2026-12-30

## Current release

- Public app: `https://studysnap-recruiter-demo.vercel.app/`
- Protected owner app: `https://studysnap-ai-wheat.vercel.app/` (not changed; anonymous access still redirects to Vercel SSO).
- Public source repository: `https://github.com/chetturukhaleel/studysnap-ai-portfolio`
- Public source branch `main`: commit `47719c729e2cde2a12dbc18f9faf3aaec0b5e654` (push verified; Render deployment not yet confirmed).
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

The owner confirmed Render was running `d249d84c7438104b89ab8c36e6f7080ce33889ee`, which fixes the first Mongoose 9 aggregation-pipeline option error in AI concurrency lease acquisition. One anonymous production upload of the controlled 12.17-second H.264/AAC speech-and-slide fixture created a job, but `/frames` and `/transcription/0` returned HTTP 500. The browser marked the job failed; no transcript, notes, flashcards, or Reels output was generated.

Code inspection found a second Mongoose 9 pipeline update in the transcription lock. It also lacked `{ updatePipeline: true }`. The route now uses that explicit option; the focused regression and full local suites pass. This fix is pushed in `47719c729e2cde2a12dbc18f9faf3aaec0b5e654`; its Render deployment is not yet verified. It explains the transcription-path failure, but not the frame-stage 500. The enriched diagnostic from the one production reproduction is required before another provider call.

## Worktree and next actions

- Sanitized public candidate: `/private/tmp/studysnap-public-source-release`; original workspace and protected owner application remain untouched.
- Public source `main` push is confirmed at `47719c729e2cde2a12dbc18f9faf3aaec0b5e654`; working tree was clean at that push. Render `/health` still returns 200, but that endpoint does not report a revision.
- Review the enriched Render diagnostic for the frame-stage error, then confirm Render has deployed `47719c7`.
- Fix the frame-stage root cause from its logged exception. Do not repeat the AI upload before that review.
- After Render deploys the fix, perform a targeted hosted upload and inspect real transcript, notes, flashcards, persistence, Reels edits, subtitle files, and MP4 audio/video.
- Keep AI workflows blocked in `FEATURE_MATRIX.md` until the hosted outputs are inspected; stop on quota errors.
- Refresh the final QA/security evidence and reconcile docs after hosted acceptance.

## Security and hosting

- Public Vercel Hobby, dedicated Render Free service, Atlas guest-only database user. No hosting change, purchase, or private-app deployment occurred.
- Public site has anonymous access; signed Secure/HttpOnly guest cookies and server ownership checks separate visitors.
- The bridge token and AI keys remain server-side. Direct guest Render routes reject requests without the bridge token.
- Guest daily job and AI quotas, upload/audio/frame bounds, bounded provider concurrency, and 24-hour data expiry remain enabled.
- Public guest API does not generate slide PDFs; do not advertise this capability.
