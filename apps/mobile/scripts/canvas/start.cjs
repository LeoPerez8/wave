const { spawn } = require("node:child_process");
const { watchFile, rmSync } = require("node:fs");
const path = require("node:path");
const { writeGalleryManifest } = require("./galleryManifest.cjs");

const registry = path.join(__dirname, "../../src/canvas/scenarios.tsx");
const destination = path.join(__dirname, "../../public/canvas/scenarios.json");
writeGalleryManifest({ registry, destination });
watchFile(registry, { persistent: false, interval: 500 }, () => {
  try {
    writeGalleryManifest({ registry, destination });
  } catch (error) {
    rmSync(destination, { force: true });
    console.error(error);
  }
});

// Supply the default once: passing a second --port to Expo can leave its port selection pending.
const args = process.argv.slice(2);
const port = args.some((arg) => arg === "--port" || arg.startsWith("--port="))
  ? []
  : ["--port", "8099"];
const child = spawn(
  process.execPath,
  [require.resolve("expo/bin/cli"), "start", "--web", ...port, ...args],
  {
    stdio: "inherit",
    windowsHide: true,
    env: { ...process.env, BROWSER: "none", WAVE_CANVAS: "1" },
  },
);
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill(signal));
child.on("error", (error) => {
  console.error(error);
  process.exitCode = 1;
});
child.on("exit", (code) => {
  process.exitCode = code ?? 1;
});
