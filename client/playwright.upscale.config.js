import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e-production",
  testMatch: "upscaleWorkflow.spec.js",
  timeout: 60_000,
  workers: 1,
  reporter: "list",
  use: { baseURL: "http://127.0.0.1:4283", browserName: "chromium", headless: true },
  webServer: {
    command: "npm run preview -- --host 127.0.0.1 --port 4283 --strictPort",
    url: "http://127.0.0.1:4283/",
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
