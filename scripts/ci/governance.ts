// Read-only administrator check. See docs/agents/github-governance.md.
import { execFileSync } from "node:child_process";

type Defaults = {
  default_workflow_permissions?: string;
  can_approve_pull_request_reviews?: boolean;
};
type Security = {
  secret_scanning?: { status: string };
  secret_scanning_push_protection?: { status: string };
};

function matches(actual: string | boolean | undefined, expected: string | boolean) {
  return actual === undefined ? undefined : actual === expected;
}

export function assess(defaults?: Defaults, security?: Security) {
  return {
    "Read-only workflow default": matches(defaults?.default_workflow_permissions, "read"),
    "Actions PR creation and approval disabled": matches(
      defaults?.can_approve_pull_request_reviews,
      false,
    ),
    "Secret scanning": matches(security?.secret_scanning?.status, "enabled"),
    "Push protection": matches(security?.secret_scanning_push_protection?.status, "enabled"),
  };
}

function read<T>(path: string): T | undefined {
  try {
    return JSON.parse(
      execFileSync("gh", ["api", "repos/LeoPerez8/wave" + path], {
        windowsHide: true,
        encoding: "utf8",
        stdio: "pipe",
      }),
    );
  } catch {
    return undefined;
  }
}

if (import.meta.main) {
  const checks = assess(
    read<Defaults>("/actions/permissions/workflow"),
    read<{ security_and_analysis?: Security }>("")?.security_and_analysis,
  );
  for (const [name, result] of Object.entries(checks)) {
    console.log(name, result === undefined ? "unknown" : result ? "pass" : "fail");
    if (!result) process.exitCode = 1;
  }
}
