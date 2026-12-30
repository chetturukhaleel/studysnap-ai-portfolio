# Public StudySnap release checkpoint

Updated: 2026-12-30

## Current release

- Public app: `https://studysnap-recruiter-demo.vercel.app/`
- Protected owner app: `https://studysnap-ai-wheat.vercel.app/` (not changed; anonymous access still redirects to Vercel SSO).
- Public source repository: `https://github.com/chetturukhaleel/studysnap-ai-portfolio`
- Public source branch `main`: commit `0817fe7` (full SHA in `git rev-parse HEAD`).
- Public Vercel deployment: `dpl_Ap1VsHzMCTvBLcqduQhzeMJ4sa7E`, Ready, Production alias assigned.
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

## Unresolved release blocker

A real anonymous browser-first upload of a controlled 12.17-second H.264/AAC clip created a job but returned HTTP 500 from both frame classification and transcription. The UI marked the operation failed. No transcript, notes, flashcards, or slide result is claimed. The one valid-speech test was not repeated to avoid blind provider retries.

The service health and database CRUD are healthy, and the public session reports provider capabilities configured. The exact cause cannot be identified from available access: Render application logs require dashboard access not available to this session. The user has been asked for the matching redacted `Public guest stage failed` log entries. Do not expose keys, URIs, tokens, or personal values from those logs.

## Worktree / files

- Current project is the sanitized public candidate at `/private/tmp/studysnap-public-source-release`; original workspace/repositories remain untouched.
- Latest release commit was pushed to the public repo. Documentation edits after `0817fe7` are uncommitted and should be committed after final QA response.
- Gateway fix moved `api/public/guest/[...path].mjs` to `api/public-guest.mjs`, updated `vercel.json`, and added rewrite/error regression tests.
- No credentials, private media, or downloaded models were added. Controlled local upload fixture lives only under `/tmp`.

## Exact next actions

1. Review the user's redacted Render log entries. Diagnose the cause of the 500s before another provider-backed upload.
2. Apply the smallest correction to the guest service, run targeted gateway/guest tests and backend regression, push to public `main`, and wait for Blueprint synchronization if needed.
3. Deploy one validated public Vercel Production revision; verify `vercel inspect` and the alias.
4. Run one controlled anonymous H.264/AAC upload. Inspect actual transcript, notes, flashcards, and any slide results; do not call Gemini again if quota exhausted. Test persistence/refresh and only then caption/SRT/VTT/MP4.
5. Run a sanitized-history/source/bundle secret scan and reconcile README, FEATURE_MATRIX, TEST_REPORT, and LEARNING_GUIDE after evidence.

## Security and hosting

- Public Vercel Hobby, dedicated Render Free service, Atlas guest-only database user. No hosting change, purchase, or private-app deployment occurred.
- Public site has anonymous access; signed Secure/HttpOnly guest cookies and server ownership checks separate visitors.
- The bridge token and AI keys remain server-side. Direct guest Render routes reject requests without the bridge token.
- Guest daily job and AI quotas, upload/audio/frame bounds, bounded provider concurrency, and 24-hour data expiry remain enabled.
- Public guest API does not generate slide PDFs; do not advertise this capability.
