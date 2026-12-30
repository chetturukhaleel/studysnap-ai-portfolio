// Keep the entire internal serverless API behind one concrete Vercel route.
// This avoids relying on multi-segment catch-all matching for job subroutes.
export { default, maxDuration } from "../[...path].mjs";
