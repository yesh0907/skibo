import { defineConfig, devices } from "@playwright/test";

const deployed = process.env.SKIBO_LIVE_TEST === "1";
export default defineConfig({
  testDir: "./tests",
  testMatch: "**/*.pw.ts",
  fullyParallel: false,
  timeout: 45_000,
  use: { baseURL: deployed ? "https://skibov2.yeshc.workers.dev" : "http://127.0.0.1:8788", trace: "retain-on-failure" },
  webServer: deployed ? undefined : {
    command: "bun run db:v2:local && bun run dev:v2",
    cwd: new URL("..", import.meta.url).pathname,
    url: "http://127.0.0.1:8788",
    reuseExistingServer: !process.env.CI,
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "webkit", use: { ...devices["iPhone 13"] } },
  ],
});
