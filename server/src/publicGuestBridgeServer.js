import crypto from "node:crypto";
import express from "express";
import { createPublicGuestApp, readPublicGuestConfig } from "./publicGuest.js";
import { getPublicGuestModels } from "./models/PublicGuestData.js";

export function hasValidGuestBridgeToken(supplied, expected) {
  const suppliedBytes = Buffer.from(String(supplied || ""));
  const expectedBytes = Buffer.from(String(expected || ""));
  return expectedBytes.length >= 32 && suppliedBytes.length === expectedBytes.length && crypto.timingSafeEqual(suppliedBytes, expectedBytes);
}

export function createPublicGuestBridgeServer({ env = process.env, guestApp = createPublicGuestApp({ env }), pingDatabase = async () => {
  const models = await getPublicGuestModels(env);
  await models.connection.db.admin().ping();
} } = {}) {
  const config = readPublicGuestConfig(env);
  const bridgeToken = String(env.GUEST_BRIDGE_TOKEN || "");
  if (bridgeToken.length < 32) throw new Error("The public guest bridge token is missing or too short.");

  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  app.use((_req, res, next) => {
    res.setHeader("cache-control", "private, no-store");
    res.setHeader("x-content-type-options", "nosniff");
    next();
  });

  app.get("/health", async (_req, res) => {
    if (!config.ready) return res.status(503).json({ ok: false });
    try { await pingDatabase(); return res.json({ ok: true }); }
    catch { return res.status(503).json({ ok: false }); }
  });

  app.use("/api/public/guest", (req, res, next) => {
    if (!hasValidGuestBridgeToken(req.get("x-studysnap-guest-bridge"), bridgeToken)) {
      return res.status(401).json({ error: "This guest API request must come through the StudySnap public gateway." });
    }
    req.studysnapGatewayTrusted = true;
    return next();
  }, guestApp);

  app.use((_req, res) => res.status(404).json({ error: "Public guest route not found." }));
  app.use((error, _req, res, _next) => {
    const status = Number.isInteger(error?.status) ? error.status : 500;
    if (status >= 500) console.error("Public guest bridge failed", JSON.stringify({ code: error?.code || null, status }));
    return res.status(status).json({ error: status >= 500 ? "Public guest service is unavailable." : String(error.message || "Request failed."), retryable: status >= 500 });
  });
  return app;
}
