# Public feature acceptance matrix

Snapshot date: 2026-12-30. Statuses describe the anonymous recruiter application at [studysnap-recruiter-demo.vercel.app](https://studysnap-recruiter-demo.vercel.app/). The owner application is separate.

| Feature | Intended behavior | Current status | Actual evidence / limitation |
| --- | --- | --- | --- |
| Public homepage and anonymous session | Load without Vercel login and establish an isolated guest cookie | **VERIFIED WORKING** | Production homepage returned 200; Vercel guest session returned 200 with an HttpOnly cookie. |
| Sample lecture notes and flashcards | Browse clearly labeled sample results without provider calls | **VERIFIED WORKING** | Anonymous Chromium opened the sample flashcard route and flipped a card; sample code contains no external provider call. |
| Sample caption editing | Edit a sample word and retain the edit in the current browser | **VERIFIED WORKING** | Headless Chromium changed “Welcome” to “Hello”; local draft existed and mobile document width did not overflow. |
| Direct video upload | Prepare video locally, submit bounded frames/audio, then persist results | **PARTIALLY WORKING** | On the confirmed `47719c7` Render deployment, a controlled 12.17-second H.264/AAC upload created a job; frames returned 500 while audio transcription and notes completed and persisted. |
| Browser frame extraction | Decode the source locally and send only JPEG frames | **PARTIALLY WORKING** | The browser sent the derived frame batch and reached `/frames`; the hosted stage returned 500, so successful classification is blocked. |
| Audio extraction and compression | Extract compressed audio locally without sending source video | **VERIFIED WORKING** | The browser submitted a bounded `audio/mpeg` segment; Groq returned and persisted a transcript in the confirmed post-fix hosted run. |
| Groq word-level transcription | Return accurate text and word timestamps from uploaded audio | **PARTIALLY WORKING** | Real Groq transcription returned 208 characters and 37 words for the controlled fixture; word records persisted. Timing accuracy and human-speech accuracy remain unmeasured. |
| Structured notes | Generate grounded notes from the persisted transcript | **VERIFIED WORKING** | Anonymous production upload persisted extractive notes (265 characters) from its 37-word Groq transcript. Notes regeneration also passed a local persisted-result regression without retranscription. |
| Flashcards and regeneration | Generate source-grounded cards with fallback and cache | **VERIFIED WORKING** | Anonymous production returned and persisted 6 cards using Groq fallback; saved cards were readable from the guest job. Provider quota fallback also passed local regression. |
| Gemini YouTube analysis | Analyze a supported public YouTube URL directly | **NOT TESTED ON THIS PUBLIC DEPLOYMENT** | Session reports Gemini capability configured, but no real YouTube request was made in this release. |
| Gemini slide classification | Select actual educational slides from uploaded frames | **NOT TESTED** | Deferred to V2 by release scope; not a V1 blocker. |
| Guest job persistence and isolation | Persist jobs per guest and reject access across sessions | **VERIFIED WORKING** | Two independent production sessions: owner detail 200, other guest detail 404, other guest list excluded the job. Owner deletion returned 200. |
| Guest daily job limits | Enforce per-guest daily job ceiling | **VERIFIED WORKING** | Session advertised a limit of 3; 3 metadata-only creates returned 201 and the fourth returned 429; all temporary jobs were deleted. |
| Render bridge protection | Reject direct guest API calls lacking private Vercel token | **VERIFIED WORKING** | Direct anonymous request to Render `/api/public/guest/session` returned 401; Vercel gateway session returned 200. |
| Reels editor on uploaded jobs | Edit timed words/styles, sync, and use source media | **PARTIALLY WORKING** | Hosted edited words persist; style/color/size/position/sync offset did not survive hosted reload. Fix is pushed in `75c2685` but the Render bridge still returns the legacy array. |
| SRT/VTT downloads | Download valid subtitles from synchronized word timing | **VERIFIED WORKING** | Uploaded guest job produced real SRT (641 bytes) and VTT (619 bytes); the sample also produced 1,422/1,358-byte downloads. |
| Captioned MP4 export | Export source video with synchronized captions and audio | **VERIFIED WORKING** | Hosted output probed as H.264/AAC, 640×360, 12.167 s; decoded audio RMS 0.164775 source vs 0.162777 output, with output peak 0.764. Local tests additionally covered 16:9, 9:16, 4:3, and 1:1. |
| Slide PDF | Produce a real PDF from selected slide images | **NOT TESTED** | Explicitly deferred to V2; no fake artifact is produced. |
| Image resizing | Resize locally and download a PNG | **VERIFIED WORKING** | Anonymous hosted Chromium downloaded a 527,458-byte 2560×1440 PNG from a 640×360 fixture; Canvas reported 0.09 s. |
| Responsive layout | Keep key public workflows usable on mobile | **PARTIALLY VERIFIED** | Headless Chromium at 390×844 verified sample caption UI without horizontal overflow and the sample flashcard route. Full device/browser matrix not rerun. |
| Owner application isolation | Keep owner deployment private and unchanged | **VERIFIED ACCESS BOUNDARY** | The protected owner URL still redirects unauthenticated requests to Vercel SSO (HTTP 302); no deployment was made to that project. |

## Release gate

**Current V1 gate:** Caption word edits, SRT/VTT, and MP4 export pass on hosted workflows, but production persistence of caption style/color/size/position/sync offset is not verified. Commit `75c2685` fixes the guest schema and endpoint locally/on GitHub; two hosted round trips still returned the old word-array shape. Keep this row partial until Render deploys that commit and a save/read passes. Slide classification/PDF are deferred to V2.

Public sample, guest persistence isolation, job limits, bridge protection, image download, Groq transcription/notes/flashcards, subtitles, and an audio-preserving MP4 export have hosted evidence. Caption setting persistence is the remaining actionable V1 release blocker. Slide classification and slide PDFs are deferred to V2; Gemini YouTube remains provider-dependent.
