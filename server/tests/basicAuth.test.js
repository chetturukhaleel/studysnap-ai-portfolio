import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { assertAccessProtectionConfigured, createBasicAuthMiddleware } from "../src/middleware/basicAuth.js";

const password = "test-only-password-that-is-long-enough-32";

test("loopback binds do not require hosting access credentials", () => {
  assert.equal(assertAccessProtectionConfigured({ host: "127.0.0.1" }), false);
  assert.equal(assertAccessProtectionConfigured({ host: "localhost" }), false);
});

test("non-loopback binds fail closed without a long shared password", () => {
  assert.throws(() => assertAccessProtectionConfigured({ host: "0.0.0.0", appAccessUser: "owner", appAccessPassword: "short" }), /requires APP_ACCESS_USER/);
  assert.equal(assertAccessProtectionConfigured({ host: "0.0.0.0", appAccessUser: "owner", appAccessPassword: password }), true);
});

test("Basic Auth rejects missing credentials and accepts the configured shared credential", async (t) => {
  const app = express();
  app.use(createBasicAuthMiddleware("owner", password));
  app.get("/private", (_req, res) => res.json({ ok: true }));
  const server = app.listen(0, "127.0.0.1");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await new Promise((resolve) => server.once("listening", resolve));
  const url = `http://127.0.0.1:${server.address().port}/private`;

  const denied = await fetch(url);
  assert.equal(denied.status, 401);
  assert.match(denied.headers.get("www-authenticate"), /^Basic realm=/);
  assert.equal(denied.headers.get("cache-control"), "no-store");

  const token = Buffer.from(`owner:${password}`).toString("base64");
  const allowed = await fetch(url, { headers: { Authorization: `Basic ${token}` } });
  assert.equal(allowed.status, 200);
  assert.deepEqual(await allowed.json(), { ok: true });
});
