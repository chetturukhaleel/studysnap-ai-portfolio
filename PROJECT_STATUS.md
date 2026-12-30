# Public StudySnap release checkpoint

Updated: 2026-12-30

## Current release

- Public app: `https://studysnap-recruiter-demo.vercel.app/`
- Protected owner app: `https://studysnap-ai-wheat.vercel.app/` (not changed; anonymous access still redirects to Vercel SSO).
- Public source repository: `https://github.com/chetturukhaleel/studysnap-ai-portfolio`
- Public source branch `main`: commit `35519f7` (full SHA in `git rev-parse HEAD`).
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
- Backend test suite: 116 passed, 3 skipped. Client unit tests: 16 passed. Focused gateway tests: 4 passed. Production builds pass.

## Media pipeline root cause and current status

A real anonymous browser-first upload created a job but returned HTTP 500 from frame classification and transcription. The Render log named `MongooseError` (no numeric code). Local reproduction against Mongoose 9.13.6 and the exact guest counter schema exposed the cause: `Cannot pass an array to query updates unless the updatePipeline option is set.` `acquireLease()` passed the Mongo aggregation pipeline without `{ updatePipeline: true }`, so both AI stages failed while acquiring a concurrency lease before provider inference.

The fix adds the explicit Mongoose option and a regression test. An isolated temporary local Mongo database (dropped after the run) verified index creation, lease acquisition, persisted slot, concurrency cap, daily counter increment, and job schema create. Full local backend/client regressions pass. The production fix is not yet deployed; after Render synchronizes the next commit, run one anonymous controlled upload and inspect real outputs. No further AI request is needed until deployment is confirmed.

## Worktree / files

- Current project is the sanitized public candidate at `/private/tmp/studysnap-public-source-release`; original workspace/repositories remain untouched.
- Latest release commit `35519f7cfc32f1a6b57d7381d917850c9feba227` was pushed to the public repo. Current documentation edits after that commit are uncommitted and should be committed after final QA response.
- Gateway fix moved `api/public/guest/[...path].mjs` to `api/public-guest.mjs`, updated `vercel.json`, and added rewrite/error regression tests.
- No credentials, private media, or downloaded models were added. Controlled local upload fixture lives only under `/tmp`.

## Exact next actions

1. Commit and push the Mongoose pipeline option, lease regression, and precise root-cause documentation to public `main`.
2. Wait for the existing Render Blueprint service to deploy the pushed commit; verify health.
3. Run one controlled anonymous H.264/AAC upload and inspect actual transcript, notes, flashcards, and any slide results. Stop on provider quota failure; never blind-retry.
4. Verify refresh persistence and, after a successful transcript, caption edit, SRT/VTT and captioned MP4 playback/audio.
5. Run a sanitized-history/source/bundle secret scan and reconcile README, FEATURE_MATRIX, TEST_REPORT, and LEARNING_GUIDE with production evidence.

## Security and hosting

- Public Vercel Hobby, dedicated Render Free service, Atlas guest-only database user. No hosting change, purchase, or private-app deployment occurred.
- Public site has anonymous access; signed Secure/HttpOnly guest cookies and server ownership checks separate visitors.
- The bridge token and AI keys remain server-side. Direct guest Render routes reject requests without the bridge token.
- Guest daily job and AI quotas, upload/audio/frame bounds, bounded provider concurrency, and 24-hour data expiry remain enabled.
- Public guest API does not generate slide PDFs; do not advertise this capability.
