import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const previous = Object.fromEntries(["NODE_ENV", "RENDER", "HOST", "UPLOAD_DIR", "CLIENT_DIST_DIR", "ALLOWED_HOSTS", "CORS_ORIGINS", "RENDER_EXTERNAL_HOSTNAME", "APP_ACCESS_USER", "APP_ACCESS_PASSWORD"].map((key) => [key, process.env[key]]));
const uploadDir = await fs.mkdtemp(path.join(os.tmpdir(), "studysnap-production-auth-"));
const clientDistDir = await fs.mkdtemp(path.join(os.tmpdir(), "studysnap-production-client-"));
await fs.mkdir(path.join(clientDistDir, "assets"));
await fs.writeFile(path.join(clientDistDir, "index.html"), "<!doctype html><main>frontend fixture</main>");
await fs.writeFile(path.join(clientDistDir, "assets", "app-test-AbCd1234.js"), "window.studysnapFixture = true;");
await fs.writeFile(path.join(clientDistDir, "assets", "core-test-AbCd1234.wasm"), Buffer.from([0, 97, 115, 109]));
await fs.writeFile(path.join(uploadDir, "protected-media.txt"), "private media fixture");
Object.assign(process.env, {
  NODE_ENV: "production",
  RENDER: "true",
  HOST: "127.0.0.1",
  UPLOAD_DIR: uploadDir,
  CLIENT_DIST_DIR: clientDistDir,
  ALLOWED_HOSTS: "127.0.0.1",
  CORS_ORIGINS: "https://portfolio.example",
  RENDER_EXTERNAL_HOSTNAME: "studysnap-api.onrender.com",
  APP_ACCESS_USER: "owner",
  APP_ACCESS_PASSWORD: "test-only-production-password-with-32-chars",
});
const { default: app } = await import("../src/app.js?production-access-test");
for (const [key, value] of Object.entries(previous)) {
  if (value === undefined) delete process.env[key];
  else process.env[key] = value;
}

let server;
let baseUrl;
test.before(async () => {
  await new Promise((resolve) => {
    server = app.listen(0, "127.0.0.1", () => {
      baseUrl = `http://127.0.0.1:${server.address().port}`;
      resolve();
    });
  });
});
test.after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  await fs.rm(uploadDir, { recursive: true, force: true });
  await fs.rm(clientDistDir, { recursive: true, force: true });
});

test("production serves protected React routes, API, and media with a minimal public health probe", async () => {
  const denied = await fetch(`${baseUrl}/`);
  assert.equal(denied.status, 401);
  assert.match(denied.headers.get("www-authenticate"), /^Basic realm=/);

  const token = Buffer.from(`${process.env.APP_ACCESS_USER || "owner"}:test-only-production-password-with-32-chars`).toString("base64");
  const allowed = await fetch(`${baseUrl}/`, { headers: { Authorization: `Basic ${token}` } });
  assert.equal(allowed.status, 200);
  assert.match(await allowed.text(), /frontend fixture/);

  const clientRoute = await fetch(`${baseUrl}/reels-creator`, { headers: { Authorization: `Basic ${token}` } });
  assert.equal(clientRoute.status, 200);
  assert.match(await clientRoute.text(), /frontend fixture/);

  const assetPath = "/assets/app-test-AbCd1234.js";
  const assetDenied = await fetch(`${baseUrl}${assetPath}`);
  assert.equal(assetDenied.status, 401);
  const asset = await fetch(`${baseUrl}${assetPath}`, { headers: { Authorization: `Basic ${token}` } });
  assert.equal(asset.status, 200);
  assert.match(asset.headers.get("cache-control"), /immutable/);
  assert.match(asset.headers.get("content-type"), /javascript/i);
  assert.equal(asset.headers.get("x-content-type-options"), "nosniff");
  assert.match(await asset.text(), /studysnapFixture/);

  const wasmPath = "/assets/core-test-AbCd1234.wasm";
  const wasmDenied = await fetch(`${baseUrl}${wasmPath}`);
  assert.equal(wasmDenied.status, 401);
  const wasm = await fetch(`${baseUrl}${wasmPath}`, { headers: { Authorization: `Basic ${token}` } });
  assert.equal(wasm.status, 200);
  assert.match(wasm.headers.get("content-type"), /application\/wasm/i);
  assert.equal(wasm.headers.get("x-content-type-options"), "nosniff");

  const mediaDenied = await fetch(`${baseUrl}/uploads/protected-media.txt`);
  assert.equal(mediaDenied.status, 401);
  const media = await fetch(`${baseUrl}/uploads/protected-media.txt`, { headers: { Authorization: `Basic ${token}` } });
  assert.equal(media.status, 200);
  assert.equal(await media.text(), "private media fixture");

  const apiDenied = await fetch(`${baseUrl}/api/jobs`);
  assert.equal(apiDenied.status, 401);
  const api = await fetch(`${baseUrl}/api/jobs`, { headers: { Authorization: `Basic ${token}` } });
  assert.equal(api.status, 200);

  const health = await fetch(`${baseUrl}/health`);
  assert.equal(health.status, 503, "production is not ready while its database is disconnected");
  assert.deepEqual(await health.json(), { ok: false });

  const browserRequest = await fetch(`${baseUrl}/`, {
    headers: { Authorization: `Basic ${token}`, Origin: "https://portfolio.example", Host: "studysnap-api.onrender.com" },
  });
  assert.equal(browserRequest.status, 200);
  assert.equal(browserRequest.headers.get("access-control-allow-origin"), "https://portfolio.example");
  assert.equal(browserRequest.headers.get("access-control-allow-credentials"), "true");

  const sameOriginApi = await new Promise((resolve, reject) => {
    const request = http.request({
      hostname: "127.0.0.1",
      port: server.address().port,
      path: "/api/process/export/subtitles",
      method: "POST",
      headers: {
        Authorization: `Basic ${token}`,
        Host: "studysnap-api.onrender.com",
        Origin: "https://studysnap-api.onrender.com",
        "X-Forwarded-Proto": "https",
        "Content-Type": "application/json",
      },
    }, (response) => {
      let body = "";
      response.setEncoding("utf8");
      response.on("data", (part) => { body += part; });
      response.on("end", () => resolve({ status: response.statusCode, body }));
    });
    request.on("error", reject);
    request.end(JSON.stringify({ words: [] }));
  });
  assert.equal(sameOriginApi.status, 400, `same-origin mutating API reaches route validation behind Render TLS: ${sameOriginApi.body}`);

  const missingApi = await fetch(`${baseUrl}/api/no-such-route`, { headers: { Authorization: `Basic ${token}` } });
  assert.equal(missingApi.status, 404);
  assert.match((await missingApi.json()).error, /Route not found/);
});
