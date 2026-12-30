# Public feature acceptance matrix

Snapshot date: 2026-12-30. Statuses describe the anonymous recruiter application at [studysnap-recruiter-demo.vercel.app](https://studysnap-recruiter-demo.vercel.app/). The owner application is separate.

| Feature | Intended behavior | Current status | Actual evidence / limitation |
| --- | --- | --- | --- |
| Public homepage and anonymous session | Load without Vercel login and establish an isolated guest cookie | **VERIFIED WORKING** | Production homepage returned 200; Vercel guest session returned 200 with an HttpOnly cookie. |
| Sample lecture notes and flashcards | Browse clearly labeled sample results without provider calls | **VERIFIED WORKING** | Anonymous Chromium opened the sample flashcard route and flipped a card; sample code contains no external provider call. |
| Sample caption editing | Edit a sample word and retain the edit in the current browser | **VERIFIED WORKING** | Headless Chromium changed “Welcome” to “Hello”; local draft existed and mobile document width did not overflow. |
| Direct video upload | Prepare video locally, submit bounded frames/audio, then persist results | **PARTIALLY WORKING** | A controlled 12.17-second H.264/AAC fixture created a guest job; `/frames` and `/transcription/0` each returned 500. No transcript or notes were accepted. |
| Browser frame extraction | Decode the source locally and send only JPEG frames | **VERIFIED WORKING** | The hosted browser reached the frame endpoint from the controlled fixture. Server-side classification failed with 500. |
| Audio extraction and compression | Extract compressed audio locally without sending source video | **PARTIALLY WORKING** | The controlled MP4 contains AAC. Browser submitted `/transcription/0`, but the guest API returned 500; actual model output was not verified. |
| Groq word-level transcription | Return accurate text and word timestamps from uploaded audio | **BLOCKED** | Actual hosted transcription request returned 500. Render logs needed to distinguish internal database/counter failure from provider egress/authentication. |
| Structured notes | Generate grounded notes from the persisted transcript | **BLOCKED** | Transcript stage failed first, so notes were not generated or inspected. |
| Flashcards and regeneration | Generate source-grounded cards with fallback and cache | **BLOCKED** | The hosted video run had no transcript for cards. Local adapter/unit coverage exists; no genuine anonymous output verified. |
| Gemini YouTube analysis | Analyze a supported public YouTube URL directly | **NOT TESTED ON THIS PUBLIC DEPLOYMENT** | Session reports Gemini capability configured, but no real YouTube request was made in this release. |
| Gemini slide classification | Select actual educational slides from uploaded frames | **BLOCKED** | `/frames` returned 500, so classification was not verified. The test fixture showed a slide but no result was accepted. |
| Guest job persistence and isolation | Persist jobs per guest and reject access across sessions | **VERIFIED WORKING** | Two independent production sessions: owner detail 200, other guest detail 404, other guest list excluded the job. Owner deletion returned 200. |
| Guest daily job limits | Enforce per-guest daily job ceiling | **VERIFIED WORKING** | Session advertised a limit of 3; 3 metadata-only creates returned 201 and the fourth returned 429; all temporary jobs were deleted. |
| Render bridge protection | Reject direct guest API calls lacking private Vercel token | **VERIFIED WORKING** | Direct anonymous request to Render `/api/public/guest/session` returned 401; Vercel gateway session returned 200. |
| Reels editor on uploaded jobs | Edit timed words/styles, sync, and use source media | **NOT VERIFIED ON HOSTED UPLOAD** | Hosted upload processing failed before captions were available. The local controlled export/E2E evidence remains separate. |
| SRT/VTT downloads | Download valid subtitles from real transcript timing | **VERIFIED LOCALLY ONLY** | Unit tests validate timestamp formatting and offset. No real hosted transcript was produced in this release. |
| Captioned MP4 export | Export source video with synchronized captions and audio | **VERIFIED LOCALLY ONLY** | Existing controlled local fixture evidence remains; hosted export requires a successful uploaded-job transcript and source reselection. |
| Slide PDF | Produce a real PDF from selected slide images | **NOT PROVIDED IN GUEST API** | Guest API does not generate slide PDFs and does not claim one. |
| Image resizing | Resize locally and download a PNG | **VERIFIED WORKING** | Anonymous hosted Chromium downloaded a 527,458-byte 2560×1440 PNG from a 640×360 fixture; Canvas reported 0.09 s. |
| Responsive layout | Keep key public workflows usable on mobile | **PARTIALLY VERIFIED** | Headless Chromium at 390×844 verified sample caption UI without horizontal overflow and the sample flashcard route. Full device/browser matrix not rerun. |
| Owner application isolation | Keep owner deployment private and unchanged | **VERIFIED ACCESS BOUNDARY** | The protected owner URL still redirects unauthenticated requests to Vercel SSO (HTTP 302); no deployment was made to that project. |

## Release gate

Public sample, guest persistence isolation, job limits, bridge protection, and image download pass. Anonymous AI media processing remains blocked by service-side HTTP 500 responses. Do not describe transcription, notes, cards, Gemini YouTube analysis, slide classification, or uploaded-job caption exports as production-verified until a real hosted run succeeds and its outputs are inspected.
