# Public StudySnap release checkpoint

## V1 final release — 2027-01-02

Public Vercel deployment `dpl_GAQKkvk9bjUdsLAbruZ4v5seGsYP` is Ready on the public alias and records application commit `a906a1f2439d4c72026c5b518321d408893614df`. The public welcome, one-shot wake, same-origin readiness, existing session/security/quota controls and manual Retry are in scope. Provider-dependent behavior and Render Free availability remain limitations. The private owner app remains separate and protected. After at least 23 minutes 57 seconds without test-generated backend traffic, production readiness recovered from three 503s to 200, session returned 200 and the upload control appeared in 19.711 seconds from browser start without refresh. Render sleep state was not verified; a previous production attempt failed after 180 seconds. V1 is frozen with this documented hosting limitation. Final test observations are in `TEST_REPORT.md`; historical checkpoints below describe earlier versions.


Updated: 2026-12-30

## Final V1 closure — complete

- Public GitHub `main` is at `ab136f9ab2bc537ab3dc6f5fa5180bf825e1f951`; application fix `75c2685de17b5dcffe123798a28abc73cd1a4d0a` is confirmed live on Render. No further production changes are planned for V1.
- Anonymous production caption round trip passed: session/create/save/read/delete returned 200/201/200/200/200. Saved `style=neon`, `textColor=#12AB34`, `fontSize=44`, `yPos=71`, `syncOffset=0.25`, and two edited words survived the read. Temporary job was deleted.
- A production validation probe with unsupported style returned HTTP 400. Owner app remained behind Vercel SSO (302); direct unauthenticated request to Render guest API returned 401 after cold-start wake; guest health returned 200. No secrets were printed.
- Backend regression: 121 passed, 3 skipped, 0 failed; caption persistence focused test passed 1/1. Root, server, and client dependency audits previously reported zero vulnerabilities. Existing guest isolation, quota, expiration, bridge-token, real Groq, notes, flashcards, SRT/VTT, and audio-preserving MP4 evidence is retained below and in `TEST_REPORT.md`.
- V1 is closed. Slide classification and slide PDF generation are deferred to V2; Gemini YouTube remains quota/provider-dependent. Neither was called in final verification.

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

Earlier frame-stage HTTP 500 evidence is retained as historical evidence only. The release scope explicitly defers frame classification and slide PDFs to V2; they are not V1 blockers. The final controlled audio upload independently verified notes and Groq fallback flashcards, and hosted Reels output was inspected for audio codec and decoded RMS.

## Worktree and next actions

- Sanitized public candidate: `/private/tmp/studysnap-public-source-release`; original workspace and protected owner application remain untouched.
- Public `main` and local checkout are clean at `ab136f9ab2bc537ab3dc6f5fa5180bf825e1f951`; the latest source and docs are published.
- Final no-AI caption persistence and production security checks passed. V1 is frozen; do not start V2 or edit production without a new user request.

## Security and hosting

- Public Vercel Hobby, dedicated Render Free service, Atlas guest-only database user. No hosting change, purchase, or private-app deployment occurred.
- Public site has anonymous access; signed Secure/HttpOnly guest cookies and server ownership checks separate visitors.
- The bridge token and AI keys remain server-side. Direct guest Render routes reject requests without the bridge token.
- Guest daily job and AI quotas, upload/audio/frame bounds, bounded provider concurrency, and 24-hour data expiry remain enabled.
- Public guest API does not generate slide PDFs; do not advertise this capability.

## Cold-start readiness follow-up — verification pending

- Added a same-origin guest readiness probe backed by the configured Render health endpoint before guest session creation. The browser retries transient wake failures with bounded backoff, cancellation, and a 180-second overall deadline; manual Retry remains available. The gateway exposes only a sanitized readiness result. No job or AI request is retried by this flow.
- Local validation: client unit suite 22 passed; focused recovery and gateway tests 12 passed; lint and public-guest build passed; two browser tests passed, including simulated 503-to-ready recovery without refresh and manual Retry after configuration failure.
- Production idle-to-ready automatic recovery has not yet been verified. Do not treat this follow-up as V1 closure until the deployed browser is observed recovering from a genuine idle start without a refresh.
- Deployment attempt: the committed fix was pushed as `2faed54`; the Vercel CLI's first production upload failed with `fetch failed`, and a second upload did not complete. A production readiness probe before these attempts returned HTTP 401, so the new deployment was not confirmed. The genuine idle-to-ready browser test remains unrun and V1 remains open for this issue.
