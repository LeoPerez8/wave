import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { APP_PACKAGE, type AppPackage, versionOnly } from "./changes.ts";

// Desktop reads the phone icon and PO token page. Only source, tests and the
// Android module build script are private, not the entire mobile workspace.
const phoneModule =
  /^apps\/mobile\/modules\/[^/]+\/android\/(?:src\/main\/java\/.+\.kt|src\/test\/.+|build\.gradle)$/;

export const unchangedInputs = (
  group: "desktop" | "phone",
  paths: readonly string[],
  manifest?: AppPackage,
): boolean =>
  paths.every((path) => {
    if (group === "phone") return /^apps\/desktop\/(src|native|e2e)\//.test(path);
    if (path === APP_PACKAGE) return manifest !== undefined && versionOnly(manifest);
    return path.startsWith("apps/mobile/src/") || phoneModule.test(path);
  });

const git = (...args: string[]) =>
  execFileSync("git", args, { encoding: "utf8", windowsHide: true });

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [group, before, after] = process.argv.slice(2);
  if ((group !== "desktop" && group !== "phone") || !before || !after) process.exit(1);
  // Include both sides of a rename. A missing object, oversized diff or any other
  // Git error exits unsuccessfully and the gate runs the group.
  const paths = git(
    "diff",
    "--no-ext-diff",
    "--ignore-submodules=none",
    "--no-renames",
    "--name-only",
    "-z",
    before,
    after,
    "--",
  )
    .split("\0")
    .filter(Boolean);
  const manifest =
    group === "desktop" && paths.includes(APP_PACKAGE)
      ? {
          previous: git("show", `${before}:${APP_PACKAGE}`),
          current: git("show", `${after}:${APP_PACKAGE}`),
        }
      : undefined;
  if (unchangedInputs(group, paths, manifest)) console.log("unchanged");
}
