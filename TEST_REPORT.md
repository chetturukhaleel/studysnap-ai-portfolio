# Test report

Run date: 2026-12-30. Tests are separated by whether they used the real public deployment, a local fixture, or test adapters.

## Anonymous hosted sample

Against `https://studysnap-recruiter-demo.vercel.app/`, with no Vercel login:

- Chromium: 3/3 Playwright tests passed in 9.9 s.
- WebKit: 3/3 passed in 9.0 s.
- Covered sample notes and library, mobile flashcard flip/readability, browser-local caption edits after refresh, unknown sample IDs, and absence of requests to AI providers, Render, or app API routes.
- HTTP response for the homepage: 200. This is evidence for the existing sample-only deployment, not guest AI processing.

## Candidate build and local tests

- Public guest Vite build: passed; client build completed in 2.17 s before the server-only direct-Atlas implementation was replaced by a streaming gateway. The client source is unchanged by that gateway change.
- Client unit tests: 16/16 passed.
- Guest API and gateway security tests: 14/14 passed with storage/provider adapters and local test requests.
- Backend regression after adding the guest-only Render server and Vercel gateway: 114 passed, 3 skipped, 0 failed.
- Guest Playwright E2E with controlled/mock API: Chromium 5/5 (14.1 s), WebKit 5/5 (11.9 s).
- Local public sample Playwright: Chromium 3/3 (8.5 s), WebKit 3/3 (6.7 s), before the anonymous hosted run.
- Vercel Production build of public GitHub `main` at `71e2d99`: passed with `vercel build --prod`; Vite completed in 2.43 s and the complete Vercel build reported success. This was build-only validation.
- `npm audit --audit-level=low`: root, server, and client each reported 0 vulnerabilities.
- Official Gitleaks 8.30.1: the sanitized source history, source tree, selected screenshots, Vercel build output, and generated assets reported no findings. The public repo uses a new short history so previous author metadata and QA media are not carried forward.
- `git diff --check`: passed after removing two trailing blank lines.

## Current hosted deployment

- Vercel public Production remains the pre-existing sample deployment `dpl_GxrJbRsBvaoqG5dzVHhXQLRrC7uB`, Ready and created on 2026-12-30 at 13:04 IST. It is not the gateway commit; the project currently has no Production environment variables.
- The anonymous owner URL still returned HTTP 302 to Vercel SSO. The private deployment was not changed.
- The public Render guest service has not been created. No guest database credential, provider keys, egress allowlist, or bridge token were provisioned.

## Measured browser performance

One anonymous headless Chromium measurement of the current sample-only Production homepage:

| Pass | HTTP | DOMContentLoaded | load event | LCP | transferred resources |
| --- | ---: | ---: | ---: | ---: | ---: |
| First visit in this browser context | 200 | 1,183 ms | 1,199 ms | 1,612 ms | 146,958 bytes across 11 resources |
| Immediate repeat navigation | 200 | 208 ms | 209 ms | 552 ms | 3,000 bytes across 11 resources |

This is a single machine/network observation, not a percentile or a benchmark for guest AI requests.

## Not yet verified

Real anonymous Groq/Gemini requests, Atlas writes, guest isolation under a real database credential, direct uploaded-video outputs, and production captioned MP4 exports are not claimed. The public Render guest service is not yet created or configured, and Vercel's gateway origin/token are not set. API security tests use test adapters rather than production services.
