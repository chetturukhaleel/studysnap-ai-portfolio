import { defineConfig } from "@playwright/test";
import process from "node:process";

export default defineConfig({
  testDir: "./tests/e2e-production",
  timeout: 120_000,
  workers: 1,
  reporter: "list",
  use: {
    baseURL: "http://127.0.0.1:4183",
    headless: true,
    browserName: process.env.STUDYSNAP_E2E_BROWSER || "chromium",
  },
  webServer: {
    command: "npm run preview -- --host 127.0.0.1 --port 4183 --strictPort",
    url: "http://127.0.0.1:4183/",
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
