const { spawn } = require("node:child_process");
const path = require("node:path");

const child = spawn(
  process.execPath,
  [
    require.resolve("expo/bin/cli"),
    "export",
    "--platform",
    "web",
    "--max-workers",
    "2",
    "--output-dir",
    "dist/canvas",
  ],
  {
    cwd: path.resolve(__dirname, "../.."),
    stdio: "inherit",
    windowsHide: true,
    // Never copy public/canvas/data (which may contain the owner's snapshot) into this export.
    env: { ...process.env, CI: "1", WAVE_CANVAS: "1", EXPO_PUBLIC_FOLDER: ".canvas-ci-public" },
  },
);
child.on("error", (error) => {
  console.error(error);
  process.exitCode = 1;
});
child.on("exit", (code) => {
  process.exitCode = code ?? 1;
});
