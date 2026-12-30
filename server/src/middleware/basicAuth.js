import { createHash, timingSafeEqual } from "node:crypto";

export function isLoopbackHost(host) {
  const normalized = String(host || "").toLowerCase();
  return normalized === "localhost" || normalized === "::1" || normalized === "[::1]" || /^127\./.test(normalized);
}

export function assertAccessProtectionConfigured({ host, appAccessUser, appAccessPassword }) {
  if (isLoopbackHost(host)) return false;
  if (!appAccessUser || appAccessUser.includes(":") || /[\r\n]/.test(appAccessUser) ||
      typeof appAccessPassword !== "string" || appAccessPassword.length < 32 || /[\r\n]/.test(appAccessPassword)) {
    throw new Error("Non-loopback binding requires APP_ACCESS_USER and an APP_ACCESS_PASSWORD of at least 32 characters");
  }
  return true;
}

function digest(value) {
  return createHash("sha256").update(value).digest();
}

export function createBasicAuthMiddleware(username, password) {
  const expected = digest(`${username}:${password}`);
  return (req, res, next) => {
    const header = req.get("authorization") || "";
    const match = /^Basic ([A-Za-z0-9+/]+={0,2})$/i.exec(header);
    let authorized = false;
    if (match && match[1].length <= 4096) {
      const decoded = Buffer.from(match[1], "base64").toString("utf8");
      const canonical = Buffer.from(decoded, "utf8").toString("base64") === match[1];
      authorized = canonical && timingSafeEqual(digest(decoded), expected);
    }
    if (authorized) return next();

    res.set("WWW-Authenticate", 'Basic realm="StudySnap private access", charset="UTF-8"');
    res.set("Cache-Control", "no-store");
    return res.status(401).json({ error: "Authentication required" });
  };
}
