# Feature acceptance matrix

Snapshot date: 2026-12-30. Status refers to the anonymous recruiter deployment at [studysnap-recruiter-demo.vercel.app](https://studysnap-recruiter-demo.vercel.app), not to the separately protected owner application.

| Feature | Expected behavior | Current public status | Evidence / limitation |
| --- | --- | --- | --- |
| Bundled Sample Lecture | Open sample notes, flashcards, caption preview, and sample-only Job Library without an account or API call | **VERIFIED WORKING** | Actual public deployment passed 3/3 Chromium and 3/3 WebKit anonymous tests. |
| Direct local video upload | Browser decodes frames/audio; guest sees size and duration limits; source stays local | **VERIFIED LOCALLY ONLY** | Guest browser E2E exercises preparation and bounded request behavior. Real hosted processing awaits isolated guest database connectivity and provider configuration. |
| Groq speech transcription | Submit compressed audio and receive word-level Whisper timing | **BLOCKED** | No guest Groq key is configured in public Production; no real anonymous provider call was made. |
| Structured notes | Produce source-grounded notes from saved transcript and retain transcript if notes fail | **BLOCKED** | Public server implementation has bounded exact-excerpt fallback; hosted Groq generation is unverified because guest provider configuration is absent. |
| Flashcards | Generate validated cards from source; use bounded Groq fallback if Gemini fails | **VERIFIED LOCALLY ONLY** | API tests cover source validation, malformed results, provider fallback, and caching using test adapters. No real anonymous public generation yet. |
| Gemini YouTube analysis | Analyze a supported public video URL and save genuine notes | **BLOCKED** | No guest Gemini key is configured. The sample does not make an AI request. Reels captions from YouTube are unsupported without authorized source audio. |
| Slide classification | Select real slide frames from browser-extracted candidates | **BLOCKED** | Gemini guest credential absent. Non-slide media is not treated as evidence of a slide failure. |
| Slide PDF | Generate and download a PDF containing actual selected slide images | **NOT PROVIDED IN GUEST API** | Guest API deliberately stores slide indexes only and returns a warning. It does not claim a PDF artifact exists. |
| Reels caption editor | Edit words/timing, choose any of 11 templates, adjust sync offset, and seek preview | **VERIFIED LOCALLY ONLY** | Local Chromium/WebKit guest tests and bundled sample tests pass. Real uploaded-media captions need the hosted guest backend. |
| SRT/VTT export | Download valid offset-adjusted subtitle files | **VERIFIED LOCALLY ONLY** | Client unit tests validate format, timestamps, offset, and negative-time clamping; sample export runs in the browser. |
| Captioned MP4 export | Re-select the source and download playable video with captions and original audio | **VERIFIED LOCALLY ONLY** | Controlled local export fixture verified. No hosted user upload is available until guest AI configuration is complete. |
| Image resizing | Resample an image locally and download the PNG | **VERIFIED LOCALLY ONLY** | Client tests cover aspect ratio, 4K bounds, memory cleanup, unsupported decode options, and cancellation. This is interpolation, not AI super-resolution. |
| Guest job ownership and persistence | Jobs are scoped to an opaque signed guest cookie, expire, and cannot read another guest's records | **PARTIALLY VERIFIED** | 14/14 focused API/gateway security tests pass with mocked storage. Production Atlas ownership isolation is not proven until the dedicated service and database user are connected. |
| Daily quotas, request caps, and concurrency | Bound guest and global consumption and reject oversized requests | **PARTIALLY VERIFIED** | API unit tests exercise limits and ownership; live counters have not run against the public guest database. |
| Protected owner application | Keep owner-only production separate from anonymous public demo | **VERIFIED ACCESS BOUNDARY** | Anonymous request to the protected URL redirected to Vercel SSO (HTTP 302); no private deployment change was made. Authenticated owner workflows were not retested in this release. |

## Release gate

The existing public site is still a sample-only deployment. A Vercel gateway and a guest-only Render service are implemented in source, but the Render service and its isolated credentials are not configured yet. Do not describe public AI or guest persistence as live until the service, database network path, and provider configuration are in place, the new deployment is verified anonymously, and real outputs are inspected.
