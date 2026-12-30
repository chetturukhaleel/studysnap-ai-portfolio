import { defineConfig } from "@playwright/test";
import process from "node:process";

const remoteBaseUrl = process.env.PUBLIC_GUEST_BASE_URL;

export default defineConfig({
  testDir: "./tests/e2e-public-guest",
  timeout: 120_000,
  workers: 1,
  reporter: "list",
  use: {
    baseURL: remoteBaseUrl || "http://127.0.0.1:4185",
    headless: true,
    browserName: process.env.STUDYSNAP_E2E_BROWSER || "chromium",
  },
  ...(remoteBaseUrl ? {} : {
    webServer: {
      command: "npm run preview -- --host 127.0.0.1 --port 4185 --strictPort",
      url: "http://127.0.0.1:4185/",
      reuseExistingServer: false,
      timeout: 30_000,
    },
  }),
});
