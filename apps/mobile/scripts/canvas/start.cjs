const { spawn } = require("node:child_process");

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
