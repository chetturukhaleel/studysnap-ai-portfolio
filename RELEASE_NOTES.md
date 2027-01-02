# Release notes

## V1 final — 2027-01-02

A responsive, keyboard-accessible welcome offers immediate entry or the bundled sample while guest initialization starts in the background. A single bounded `no-cors` GET to the public Render health URL may wake the service; its opaque result is ignored. The existing same-origin readiness check and secure guest session remain authoritative. Retries remain bounded to 180 seconds and do not retry jobs or AI operations. No hosting plan, dependencies, guest quotas, database records, or private owner deployment were changed.

Production app code is commit `a906a1f2439d4c72026c5b518321d408893614df`, deployed to public Vercel deployment `dpl_GAQKkvk9bjUdsLAbruZ4v5seGsYP`. After at least 23 minutes 57 seconds without test traffic, the production browser saw three readiness 503s followed by readiness 200, session 200 and upload controls at 19.711 seconds from browser start, without refresh. The direct wake request was opaque to app code. Render sleep state was not independently verified, so this is an idle-start recovery rather than a confirmed cold start. An earlier attempt failed after 180 seconds. The scoped V1 release is frozen with that free-hosting limitation. See `TEST_REPORT.md` for details.


## V1.0.1 — public guest cold-start reliability (2027-01-01)

The public guest home page now shows “Waking up AI services” while it establishes a session. Temporary gateway and network failures trigger bounded backoff; once the session succeeds, the page restores guest limits and the upload interface without a refresh. If recovery expires, visitors can retry manually. The bundled sample remains available during recovery. Authentication, configuration and rate-limit errors are surfaced rather than automatically retried. This recovery flow does not retry job creation or AI operations.

The change retains the existing guest cookie, quotas, completed jobs and security controls. It adds no hosting, dependencies or keep-alive traffic. The private owner application was not deployed or modified.

Verification for public Vercel deployment `dpl_3pURrq4o3BWMQrBhj3CbBXh4MHsx`:

- Client unit tests: 20 passed, including simulated temporary failures, backoff, recovery, timeout, cancellation, and non-retryable errors. Gateway tests: 5 passed. Client lint and public build passed.
- Browser tests: 2 passed locally and against the deployed public app using simulated gateway responses, including automatic recovery and manual retry after a configuration error.
- A live public guest session displayed the upload interface and limits (120 MB, 1,200 seconds, 3 jobs per day); the bundled sample opened. No job or AI request was created during this check. The owner URL returned its authentication redirect.
- **Actual recovery from a Render Free cold start was not observed.** The recovery behavior was verified with simulated failures, and the real session was verified separately.
- The deployment source manifest matches the V1.0.1 application patch and tests. This release's documentation was updated after that deployment.
