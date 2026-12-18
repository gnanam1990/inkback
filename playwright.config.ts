import { defineConfig } from "@playwright/test";

const PORT = 4317;

/** E2E for the viewer page: `pnpm viewer --serve` generates it from a fresh demo run and serves it on 127.0.0.1. */
export default defineConfig({
  testDir: "e2e",
  timeout: 30_000,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? "list" : [["list"]],
  use: { baseURL: `http://127.0.0.1:${PORT}/`, browserName: "chromium" },
  projects: [
    { name: "phone", use: { viewport: { width: 375, height: 812 }, hasTouch: true } },
    { name: "desktop", use: { viewport: { width: 1280, height: 800 } } },
  ],
  webServer: {
    command: `pnpm viewer --serve --port ${PORT}`,
    url: `http://127.0.0.1:${PORT}/`,
    timeout: 180_000,
    // Always regenerate: a reused server would keep serving a page built from older sources.
    reuseExistingServer: false,
  },
});
