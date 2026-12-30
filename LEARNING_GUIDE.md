# Learning guide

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
