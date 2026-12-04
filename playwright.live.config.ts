import { defineConfig, devices } from "@playwright/test";
// Opt-in live runs against a real provider. Never part of the normal suite or CI on push.
export default defineConfig({
  testDir: "./tests/live",
  workers: 1,
  timeout: 20 * 60_000,
  reporter: "list",
  use: { baseURL: "http://127.0.0.1:4181/PWA-AI-Meeting-Memo-BYOK/", trace: "off" },
  webServer: { command: "npm run preview -- --port 4181 --strictPort", url: "http://127.0.0.1:4181/PWA-AI-Meeting-Memo-BYOK/", reuseExistingServer: false, timeout: 30000 },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
