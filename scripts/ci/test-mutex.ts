import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const [name, separator, ...command] = process.argv.slice(2);
if (!name || separator !== "--" || command.length === 0) {
  console.error("usage: test-mutex.ts <name> -- <command> [args...]");
  process.exit(64);
}

const result =
  process.platform === "win32"
    ? spawnSync(
        "powershell.exe",
        [
          "-NoProfile",
          "-NonInteractive",
          "-File",
          fileURLToPath(new URL("./test-mutex.ps1", import.meta.url)),
          name,
          command[0]!,
          ...command.slice(1),
        ],
        { stdio: "inherit", windowsHide: true },
      )
    : spawnSync("flock", ["-w", "7200", `/tmp/${name}.lock`, "--", ...command], {
        stdio: "inherit",
        windowsHide: true,
      });

if (result.error) {
  console.error(result.error.message);
  process.exit(1);
}
process.exit(result.status ?? 1);
