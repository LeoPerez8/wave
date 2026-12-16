// The phone over adb: the `Device` the runner uses for real runs.
import { spawn } from "node:child_process";

import type { Device } from "./runner.ts";

const MAX_OUTPUT = 64 * 1024 * 1024;

/** Runs adb with [args]; resolves stdout, whatever the remote command's exit code. */
type AdbCommand = readonly [string, ...string[]];
const adb = (
  args: readonly string[],
  input?: string,
  command: AdbCommand = ["adb"],
): Promise<string> =>
  new Promise((resolve, reject) => {
    const child = spawn(command[0], [...command.slice(1), ...args], {
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      if (stdout.length < MAX_OUTPUT) stdout += chunk;
    });
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => (stderr += chunk));
    child.on("error", (error) => reject(new Error(`Couldn't run adb: ${error.message}`)));
    child.on("close", (code) => {
      // Xiaomi's MIUI refuses `input` from adb until a developer setting allows it: every tap
      // would miss without a word (#1550).
      if (stderr.includes("INJECT_EVENTS"))
        reject(
          new Error(
            "The phone refused an injected touch (INJECT_EVENTS). On a Xiaomi, its owner turns on " +
              "Developer options › USB debugging (Security settings); see docs/agents/weak-phone.md.",
          ),
        );
      // adb's own failures (no device, device offline) print to stderr with no output.
      else if (code !== 0 && stdout === "" && /error|not found|offline|unauthorized/i.test(stderr))
        reject(new Error(`adb ${args.join(" ")}: ${stderr.trim()}`));
      else resolve(stdout);
    });
    // An adb that exits without reading its input (`adb devices`) closes the pipe first: the
    // write fails with EPIPE, which is no error of the command's.
    child.stdin.on("error", () => {});
    child.stdin.end(input ?? "");
  });

/** Serials of the devices adb sees, with their state ("device", "offline", "unauthorized"). */
export const listDevices = async (
  command?: AdbCommand,
): Promise<{ serial: string; state: string }[]> =>
  (await adb(["devices"], undefined, command))
    .split(/\r?\n/)
    .slice(1)
    .map((line) => line.trim().split(/\s+/))
    .filter((parts): parts is [string, string] => parts.length === 2)
    .map(([serial, state]) => ({ serial, state }));

export const adbDevice = (serial: string, executable?: AdbCommand): Device => ({
  serial,
  shell: (command, input) => adb(["-s", serial, "shell", command], input, executable),
  pull: async (remote, local) => {
    await adb(["-s", serial, "pull", remote, local], undefined, executable);
  },
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
});

/** Installs [apk] over the one there; [downgrade] lets an older build replace a newer one. */
export const installApk = async (
  serial: string,
  apk: string,
  options: { readonly downgrade?: boolean } = {},
): Promise<void> => {
  const output = await adb([
    "-s",
    serial,
    "install",
    "-r",
    ...(options.downgrade === true ? ["-d"] : []),
    apk,
  ]);
  if (!output.includes("Success")) throw new Error(`Couldn't install ${apk}: ${output.trim()}`);
};
