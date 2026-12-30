# Public recruiter release checkpoint

Updated 2026-12-30.

## Completed

- Integrated isolated public guest API and a separate `VITE_PUBLIC_GUEST` client mode on a branch separate from the owner's private deployment.
- Added signed guest cookies, owner-hash queries, idempotency, TTL expiry, daily/global quotas, provider concurrency limits, bounded frame/audio payloads, sample fallback, local caption/image exports, and fail-closed configuration.
- Public sample is live at `https://studysnap-recruiter-demo.vercel.app/`. Anonymous Chromium and WebKit production sample suites passed 3/3 each.
- Local guest E2E passed 5/5 in Chromium and WebKit. Backend suite passed 112, with 3 skipped. Root/server/client dependency audits each reported 0 findings.
- Gitleaks 8.30.1 found no leaks in the candidate worktree, candidate history, built browser output, or the fresh sanitized source snapshot. The public repository uses a new one-commit history; the original history remains private.
- Added a production session secret and exact allowed origin as server-side Production variables in the separate public Vercel project. Their values were not printed or written to Git.
- The existing owner app was not deployed or modified. Anonymous access still redirects to Vercel Authentication.

## Release blockers

- The separate public Vercel project has no `GUEST_MONGODB_URI`, `GUEST_GROQ_API_KEY`, or `GUEST_GEMINI_API_KEY`. Real anonymous uploads, transcription, notes, cards, YouTube analysis, and durable guest jobs therefore have not been verified and must not be advertised as live.
- Vercel Hobby functions use dynamic outbound IPs without a published fixed range. Do not widen the Atlas allowlist. Confirm an approved path for a guest-only Atlas database credential; if the current network policy cannot allow Vercel egress narrowly, place the guest persistence operation behind a separately authenticated narrow bridge.
- The public guest API does not create slide PDFs. It returns a warning instead of fabricating the artifact.

## Exact next actions

1. Obtain a dedicated Atlas user/URI limited to database `studysnap_public` and determine a non-broad network path. Do not reuse the owner's production URI.
2. Add the URI and isolated provider keys as server-only `GUEST_*` secrets to the public Vercel project's Production scope. Never add `VITE_*` provider credentials.
3. Deploy only the public recruiter project from this sanitized source branch/repository.
4. Run anonymous hosted Playwright tests, then process one controlled real video and inspect transcript, notes, cards, captions, SRT/VTT and MP4 audio. Verify guest isolation with two independent browser contexts and verify quota/error paths.
5. Update the matrix from measured results; leave any unsupported/blocked feature marked accurately.

## Rollback and protection

The live public site remains the sample-only deployment until the release gates above pass. Roll back by redeploying the current public project's existing ready deployment. The protected owner application and its production environment are unchanged.
