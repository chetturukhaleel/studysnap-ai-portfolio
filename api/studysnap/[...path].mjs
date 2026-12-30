// Vercel's root API catch-all does not own nested /api/studysnap/* routes in
// every generated routing table. Keep the same stateless handler behind this
// explicit nested entry so the frontend's same-origin API base is routable.
export { default, maxDuration } from "../[...path].mjs";
