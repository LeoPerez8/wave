// Fails when a workflow or composite action uses a remote action without a full commit
// SHA: a tag or branch can move to other code. Local actions are part of the checkout, and a
// Docker image counts only when it's pinned by digest. Dependabot keeps the SHAs current.
//   node scripts/ci/action-pins.ts [workflow dir, defaults to workflows and local actions]
import { globSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export type Unpinned = { line: number; uses: string };

const usesLine = /^\s*(?:-\s+)?uses:\s*(.+?)\s*$/;
const pinnedByCommit = /@[0-9a-f]{40}$/;
const pinnedByDigest = /^docker:\/\/[^@\s]+@sha256:[0-9a-f]{64}$/;

export function unpinnedActions(workflow: string): Unpinned[] {
  const found: Unpinned[] = [];
  workflow.split("\n").forEach((text, index) => {
    const value = usesLine.exec(text.replace(/\s#.*$/, ""))?.[1];
    if (!value) return;
    const uses = value.replace(/^(["'])(.*)\1$/, "$2");
    if (uses.startsWith("./")) return;
    if (uses.startsWith("docker://") ? pinnedByDigest.test(uses) : pinnedByCommit.test(uses))
      return;
    found.push({ line: index + 1, uses });
  });
  return found;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = process.argv[2] ?? ".github/workflows";
  const files = readdirSync(dir)
    .filter((name) => /\.ya?ml$/.test(name))
    .map((name) => join(dir, name));
  if (process.argv[2] === undefined) {
    files.push(...globSync(".github/actions/**/action.{yml,yaml}"));
  }
  let failed = false;
  for (const file of files) {
    for (const { line, uses } of unpinnedActions(readFileSync(file, "utf8"))) {
      failed = true;
      console.error(
        `::error file=${file},line=${line}::${uses} isn't pinned by a commit SHA or digest.`,
      );
    }
  }
  if (failed) process.exit(1);
  console.log(`Action pins verified in ${files.length} files.`);
}
