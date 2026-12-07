import { defineConfig } from "@playwright/test";
import { shownOnDesktop } from "./scripts/shownRun.ts";

// Nothing an agent runs shows a window or plays a sound (#1927).
const shown = shownOnDesktop(process.env, process.platform);
if (shown !== null) throw new Error(`${shown}. WAVE_SHOW_WINDOWS=1 shows them on purpose.`);
// The app's engine opens no output device and Chromium is muted (src/main/index.ts); the specs
// pass process.env on to the app.
process.env["WAVE_SILENT_AUDIO"] ??= "1";

// Specs that drag. A drag starts the system's own drag session, which another app's window on
// the same screen can disturb, so these run one at a time once the rest are done.
const dragging = [
  "**/downloadsPage.spec.ts",
  "**/homeEditor.spec.ts",
  "**/playlistDrag.spec.ts",
  "**/playlistList.spec.ts",
  "**/songDrag.spec.ts",
];

/** Drives the built app (`pnpm build` first; `pnpm test:e2e` does both). */
export default defineConfig({
  testDir: "e2e",
  outputDir: "test-results",
  timeout: 60_000,
  // Each spec launches its own app on its own data folder (the single-instance lock is per
  // folder), so CI's runners take three at once; a desktop session keeps one.
  workers: process.env["CI"] === undefined ? 1 : 3,
  // Three apps at once load the runner, which brings out timing races a spec already had
  // (#1811); one retry reports them as flaky instead of failing, and a real failure fails twice.
  retries: process.env["CI"] === undefined ? 0 : 1,
  reporter: process.env["CI"] === undefined ? "list" : [["list"], ["html", { open: "never" }]],
  projects: [
    { name: "smoke", testIgnore: ["**/performance.spec.ts", ...dragging] },
    // Locally everything already runs one at a time, and a single drag spec runs on its own.
    {
      name: "drag",
      testMatch: dragging,
      dependencies: process.env["CI"] === undefined ? [] : ["smoke"],
      workers: 1,
    },
  ],
});
