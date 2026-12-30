import { defineConfig } from "@playwright/test";
import process from "node:process";

export default defineConfig({
  testDir: "./tests/e2e-public-demo",
  timeout: 120_000,
  workers: 1,
  reporter: "list",
  use: {
    baseURL: process.env.PUBLIC_DEMO_BASE_URL || "http://127.0.0.1:4184",
    headless: true,
    browserName: process.env.STUDYSNAP_E2E_BROWSER || "chromium",
  },
  ...(process.env.PUBLIC_DEMO_BASE_URL ? {} : { webServer: {
    command: "npm run preview -- --host 127.0.0.1 --port 4184 --strictPort",
    url: "http://127.0.0.1:4184/",
    reuseExistingServer: false,
    timeout: 30_000,
  } }),
});
