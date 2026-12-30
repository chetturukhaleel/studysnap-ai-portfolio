# Public recruiter release checkpoint

Updated 2026-12-30.

## Completed

- Integrated isolated public guest API and a separate `VITE_PUBLIC_GUEST` client mode on a branch separate from the owner's private deployment.
- Added signed guest cookies, owner-hash queries, idempotency, TTL expiry, daily/global quotas, provider concurrency limits, bounded frame/audio payloads, sample fallback, local caption/image exports, and fail-closed configuration.
- Public sample is live at `https://studysnap-recruiter-demo.vercel.app/`. Anonymous Chromium and WebKit production sample suites passed 3/3 each.
- Local guest E2E passed 5/5 in Chromium and WebKit. Backend suite passed 112, with 3 skipped. Root/server/client dependency audits each reported 0 findings.
- Gitleaks 8.30.1 found no leaks in the candidate worktree, candidate history, built browser output, or the fresh sanitized source snapshot. The public repository uses a new one-commit history; the original history remains private.
- The existing owner app was not deployed or modified. Anonymous access still redirects to Vercel Authentication.
- Vercel's refusal to store secret names prefixed with `PUBLIC_` was handled by renaming server-only settings to `GUEST_*`; the unused preliminary Vercel session/origin settings were removed.
- Added a guest-only Render Free service entrypoint/Blueprint and a Vercel streaming gateway with a shared internal token. The gateway fails closed without its origin/token; the Render process accepts guest API traffic only through that token.

## Release blockers

- The dedicated Render guest service has not yet been created or configured. Real anonymous uploads, transcription, notes, cards, YouTube analysis, and durable guest jobs therefore have not been verified and must not be advertised as live.
- Vercel Hobby functions have dynamic outbound IPs with no published fixed range. The Vercel gateway now forwards to the separate Render guest service. Add only the service's regional Render outbound ranges to Atlas and use a database user scoped to `studysnap_public`; do not broaden Atlas to `0.0.0.0/0` and do not use the owner's URI.
- Public Vercel currently lacks `GUEST_BRIDGE_ORIGIN` and `GUEST_BRIDGE_TOKEN`; the Render service requires `GUEST_MONGODB_URI`, `GUEST_SESSION_SECRET`, `GUEST_ALLOWED_ORIGIN`, `GUEST_BRIDGE_TOKEN`, and guest-specific Groq/Gemini keys.
- The public guest API does not create slide PDFs. It returns a warning instead of fabricating the artifact.

## Exact next actions

1. Create the new free Render service from `render.yaml` in the sanitized public repository; do not change the existing Render bridge.
2. Create a least-privilege Atlas user restricted to database `studysnap_public`, add only the new Render service's displayed regional egress CIDRs to the Atlas access list, and enter its URI in Render.
3. Enter guest session/bridge tokens and provider keys as Render server-only secrets. Enter the new Render origin and the same bridge token as server-only Vercel Production secrets; never place provider keys in Vercel client variables.
4. Deploy the Vercel public project from the sanitized source root.
5. Run anonymous hosted Playwright tests, then process one controlled real video and inspect transcript, notes, cards, captions, SRT/VTT, and MP4 audio. Verify guest isolation with two independent browser contexts and test quota/error paths.
6. Update the matrix from measured results; leave unsupported or blocked features marked accurately.

## Rollback and protection

The live public site remains the sample-only deployment until the release gates above pass. Roll back by redeploying the current public project's existing ready deployment. The protected owner application and its production environment are unchanged.
