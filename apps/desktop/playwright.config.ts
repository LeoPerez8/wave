import { defineConfig } from "@playwright/test";

/** Drives the built app (`pnpm build` first; `pnpm test:e2e` does both). */
export default defineConfig({
  testDir: "e2e",
  testIgnore: "**/performance.spec.ts",
  outputDir: "test-results",
  timeout: 60_000,
  // Each spec launches its own app on its own data folder (the single-instance lock is per
  // folder), so CI's runners take three at once; a desktop session keeps one.
  workers: process.env["CI"] === undefined ? 1 : 3,
  reporter: process.env["CI"] === undefined ? "list" : [["list"], ["html", { open: "never" }]],
});
