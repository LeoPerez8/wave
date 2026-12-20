// Owner-side read-only check. Never forward raw provider output to the terminal.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

type Mode = "optional" | "required";
type Deployment = { versions: { version_id: string; percentage: number }[] };
type Version = {
  id: string;
  annotations?: Record<string, string>;
  resources: { bindings: { name: string; type: string; text?: string }[] };
};

export function checkWorker(
  deployment: Deployment,
  readVersion: (id: string) => Version,
  commit: string,
  mode?: Mode,
): string[] {
  const [live] = deployment.versions;
  if (deployment.versions.length !== 1 || live?.percentage !== 100 || !live.version_id)
    return ["Expected one version serving all traffic."];
  const version = readVersion(live.version_id);
  if (version.id !== live.version_id) return ["Version metadata mismatch."];
  const errors: string[] = [];
  if (!/^[a-f0-9]{40}$/.test(commit) || version.annotations?.["workers/tag"] !== commit)
    errors.push("Deployment tag does not identify the reviewed commit.");
  if (mode) {
    const bindings = version.resources.bindings;
    if (!bindings.some((b) => b.name === "UPDATE_PASS_PUBLIC_KEYS"))
      errors.push("Missing update pass public key binding.");
    const flag = bindings.find((b) => b.name === "REQUIRE_UPDATE_PASS");
    if (flag && (flag.type !== "plain_text" || !["true", "false"].includes(flag.text ?? "")))
      errors.push("Cannot verify update pass mode.");
    else if ((flag?.text === "true") !== (mode === "required"))
      errors.push("Update pass mode differs from the rollout decision.");
  }
  return errors;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , app, commit, mode] = process.argv;
  if (
    !commit ||
    !/^[a-f0-9]{40}$/.test(commit) ||
    !(
      (app === "sync" && !mode) ||
      (app === "updates" && (mode === "optional" || mode === "required"))
    )
  ) {
    console.error(
      "Usage: node scripts/ci/worker-release.ts sync <commit> | updates <commit> <optional|required>",
    );
    process.exit(2);
  }
  const wrangler = (...args: string[]) =>
    JSON.parse(
      execFileSync(process.execPath, ["node_modules/wrangler/bin/wrangler.js", ...args, "--json"], {
        cwd: new URL(`../../apps/${app}/`, import.meta.url),
        encoding: "utf8",
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
        timeout: 30000,
      }),
    );
  try {
    const errors = checkWorker(
      wrangler("deployments", "status"),
      (id) => wrangler("versions", "view", id),
      commit,
      mode as Mode | undefined,
    );
    if (errors.length) {
      for (const error of errors) console.error(error);
      process.exitCode = 1;
    } else console.log("Worker deployment metadata matches the expected release.");
  } catch {
    console.error(
      "Cannot read Worker metadata. Check the local Wrangler install and account access.",
    );
    process.exitCode = 1;
  }
}
