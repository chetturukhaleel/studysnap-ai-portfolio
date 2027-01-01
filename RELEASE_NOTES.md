# Release notes

## V1.0.1 — public guest cold-start reliability (2027-01-01)

The public guest home page now shows “Waking up AI services” while it establishes a session. Temporary gateway and network failures trigger bounded backoff; once the session succeeds, the page restores guest limits and the upload interface without a refresh. If recovery expires, visitors can retry manually. The bundled sample remains available during recovery. Authentication, configuration and rate-limit errors are surfaced rather than automatically retried. This recovery flow does not retry job creation or AI operations.

The change retains the existing guest cookie, quotas, completed jobs and security controls. It adds no hosting, dependencies or keep-alive traffic. The private owner application was not deployed or modified.

Verification for public Vercel deployment `dpl_3pURrq4o3BWMQrBhj3CbBXh4MHsx`:

- Client unit tests: 20 passed, including simulated temporary failures, backoff, recovery, timeout, cancellation, and non-retryable errors. Gateway tests: 5 passed. Client lint and public build passed.
- Browser tests: 2 passed locally and against the deployed public app using simulated gateway responses, including automatic recovery and manual retry after a configuration error.
- A live public guest session displayed the upload interface and limits (120 MB, 1,200 seconds, 3 jobs per day); the bundled sample opened. No job or AI request was created during this check. The owner URL returned its authentication redirect.
- **Actual recovery from a Render Free cold start was not observed.** The recovery behavior was verified with simulated failures, and the real session was verified separately.
- The deployment source manifest matches the V1.0.1 application patch and tests. This release's documentation was updated after that deployment.
