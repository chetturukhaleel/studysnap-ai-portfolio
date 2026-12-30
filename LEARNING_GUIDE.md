# Learning guide

## Caption settings persistence and release verification

The guest Reels save route originally stored only the timed words, so style, custom color, size, vertical position, and sync offset disappeared after reload. The fix stores a bounded object in MongoDB and normalizes legacy word-array values on reads. The unit/integration regression passes, but hosted verification must confirm the Render process is actually running the commit: an HTTP 200 save is insufficient when a subsequent GET still returns only the old array shape. This is a useful deployment lesson: distinguish source correctness from deployed-revision correctness, and use a behavior that uniquely fingerprints the new implementation when the health endpoint has no revision field.

## Browser-first media processing

The upload path is in `client/src/api/client.js` and the media helpers under `client/src/media/`. Instead of posting a large MP4 to a small serverless function, the browser reads the video locally, samples frames with native `<video>` decoding and Canvas, and extracts compressed audio only when the lazy FFmpeg.wasm module is needed. The API receives only bounded intermediate artifacts. This reduces upload bytes and prevents the original video from being copied into guest storage.

Interview explanation: “I moved CPU-heavy source decoding to the browser while keeping provider credentials and persistence on the server. I added request budgets, cancellation, idempotency, and limits so the client optimization did not create an unbounded public API.”

## Guest ownership

`server/src/publicGuest.js` validates the signed cookie on every operation. Mongo queries include the derived `ownerHash`; a random job ID is only an identifier, not authorization. HMAC signatures prevent clients from changing ownership claims. The browser cannot read the HttpOnly token. TTL indexes remove old jobs and counters automatically.

Interview explanation: “I used capability-like session cookies plus database-level owner filters. The trust decision is made on the server for each request; possession of a job ID alone does not grant access.”

## AI output validation

Provider responses are treated as untrusted input. Notes are rendered only from transcript excerpts, and flashcards are validated against quoted source evidence. Retries are bounded and idempotent so a timeout does not blindly create duplicate jobs or provider usage.

Interview explanation: “A 200 response is not enough for generated content. I validate the schema and evidence, distinguish provider failure from invalid output, and retain successful transcript work if notes or cards fail.”

## Local exports

The caption editor's browser code stores word timing and style edits locally for the sample. Subtitle exports are plain browser-generated SRT/VTT blobs. Burned-in MP4 export uses the user's reselected source, keeping source footage out of the API. Image resize similarly uses a browser canvas and is explicitly described as interpolation rather than super-resolution.

## Current production trade-off

Free Vercel Hobby functions have dynamic outbound IPs. MongoDB Atlas cannot target a fixed Vercel Hobby address range. The Vercel route therefore acts as a streaming gateway with a server-only token to a separate Render Free guest service. That Render service is the only database client, uses a least-privilege Atlas user for `studysnap_public`, and has no FFmpeg/media-worker capability. Atlas should allow only the service's regional Render egress ranges, never `0.0.0.0/0`. Public AI remains disabled until this configuration and real hosted acceptance are complete.
# Public deployment incident: nested Vercel API routes

The anonymous Vercel session route worked, but job detail operations returned a platform 404 before reaching Express. Vercel request metadata identified those URLs as `pathType=not_found`; the failure was in edge routing, not MongoDB ownership logic.

The fix rewrites `/api/public/guest/:path*` to one root-level function and carries the captured, validated suffix as a query parameter. The gateway restores only the fixed `/api/public/guest` prefix before contacting Render. This keeps all guest endpoints on one function and avoids exposing an arbitrary upstream path. A regression test checks the reconstructed URL. The same release also converts upstream HTML 5xx pages into safe JSON so infrastructure markup cannot appear in the app.

For interviews: this is an example of using production request evidence to separate routing failure from application failure. After the fix, the same nested job request reached the guest API, and live tests verified create/read/delete plus cross-session 404 isolation.

# Hosted verification versus local tests

Mocks prove contract handling; they do not prove credentials, DNS, Atlas permissions, provider egress, or serverless routing. This release marks the public guest persistence path as verified after real Atlas operations. One post-fix browser upload produced persisted Groq transcription and extractive notes, while frame classification still returned 500. That narrow workflow is partial evidence; the enriched Render log is needed before another provider call.

The local image resizer is not super-resolution. It uses browser image decode and Canvas interpolation, reports actual output dimensions and elapsed time, and never uploads the image. The public production check downloaded the actual PNG, rather than inferring success from a green UI state.

# Mongoose update pipeline failure

The guest AI limiter acquires a bounded concurrency lease in MongoDB. It first ensures a counter document exists, then uses one conditional update pipeline to prune expired slots and append the new slot only while the count is under the configured cap. That final update was passed as an array to Mongoose 9 without opting into pipeline handling. Mongoose threw before sending the update to MongoDB, so both Gemini slide classification and Groq transcription failed while acquiring the limiter; provider credentials and Atlas permissions were not the cause.

The fix adds `{ updatePipeline: true }` to the `updateOne()` call. The database condition and slot append remain one atomic operation, so concurrent callers cannot exceed the cap. A local temporary Mongo database verified index creation, job schema writes, quota increments, lease persistence, and rejection after the cap. The database was dropped after the test. After Render confirmed the second fix, the real upload verified transcription and notes; its frame stage still failed. The remaining frame exception needs its safe Render diagnostic before V1 can pass.

Interview takeaway: distinguish an application driver error from a database server error. Here the MongooseError happened before a command reached MongoDB. Testing the exact model operation against the installed Mongoose version reproduced the exception immediately and ruled out a need to broaden Atlas roles or change indexes.
