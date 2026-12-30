# Public StudySnap release checkpoint

Updated: 2026-12-30

## Current release

- Public app: `https://studysnap-recruiter-demo.vercel.app/`
- Protected owner app: `https://studysnap-ai-wheat.vercel.app/` (not changed; anonymous access still redirects to Vercel SSO).
- Public source repository: `https://github.com/chetturukhaleel/studysnap-ai-portfolio`
- Public source branch `main`: commit `d249d84c7438104b89ab8c36e6f7080ce33889ee`.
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

The first fix adds the explicit Mongoose option to the AI lease and is confirmed live by the owner. The single hosted H.264/AAC upload against that revision created a guest job but still got HTTP 500 from frame classification and transcription; the browser then marked the job failed. No transcript, notes, flashcards, or Reels output was generated. Static inspection found a second Mongoose 9 pipeline update in the transcription lock that also lacked `{ updatePipeline: true }`. That fix and regression test are implemented and pass locally. It explains the transcription-stage exception but not the frame-stage HTTP 500; review the enriched Render log from this reproduction before another provider call.

## Worktree / files

- Current project is the sanitized public candidate at `/private/tmp/studysnap-public-source-release`; original workspace/repositories remain untouched.
- Diagnostic commit `35519f7cfc32f1a6b57d7381d917850c9feba227` was deployed to Render by the owner at 8:01 PM IST. The Mongoose lease fix and regression tests are pushed in `d249d84c7438104b89ab8c36e6f7080ce33889ee`. A single controlled hosted upload made after that push still returned 500 from frame and transcription stages, but the Render revision serving that request has not been confirmed; this does not yet establish whether the fix was live.
- Current uncommitted changes are documentation reconciliation in `PROJECT_STATUS.md` and `TEST_REPORT.md`; no credentials or media are included.
- Gateway fix moved `api/public/guest/[...path].mjs` to `api/public-guest.mjs`, updated `vercel.json`, and added rewrite/error regression tests.
- No credentials, private media, or downloaded models were added. Controlled local upload fixture lives only under `/tmp`.

## Exact next actions

1. Review the enriched Render diagnostic line from the single reproduction and confirm the deployed Render revision.
2. If it is still on `35519f7`, trigger/await the existing Blueprint sync for `d249d84`; if it is on `d249d84`, diagnose the sanitized message and stack before another provider call.
3. After the revision/root cause is confirmed, run one controlled anonymous H.264/AAC upload and inspect actual transcript, notes, flashcards, and any slide results. Stop on provider quota failure; never blind-retry.
4. Verify refresh persistence and, after a successful transcript, caption edit, SRT/VTT and captioned MP4 playback/audio.
5. Run a sanitized-history/source/bundle secret scan and reconcile README, FEATURE_MATRIX, TEST_REPORT, and LEARNING_GUIDE with production evidence.

## Security and hosting

- Public Vercel Hobby, dedicated Render Free service, Atlas guest-only database user. No hosting change, purchase, or private-app deployment occurred.
- Public site has anonymous access; signed Secure/HttpOnly guest cookies and server ownership checks separate visitors.
- The bridge token and AI keys remain server-side. Direct guest Render routes reject requests without the bridge token.
- Guest daily job and AI quotas, upload/audio/frame bounds, bounded provider concurrency, and 24-hour data expiry remain enabled.
- Public guest API does not generate slide PDFs; do not advertise this capability.
