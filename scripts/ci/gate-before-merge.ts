import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

type GateProof = {
  version: 1;
  branch: string;
  candidate: string;
  base: string;
  tree: string;
  passed: true;
};

const git = (...args: string[]) =>
  execFileSync("git", args, { encoding: "utf8", windowsHide: true }).trim();
const fail = (message: string): never => {
  console.error(`gate-before-merge: ${message}`);
  process.exit(1);
};

const branchArg = process.argv[2];
if (!branchArg || branchArg.startsWith("-") || branchArg.includes(".."))
  fail("usage: node scripts/ci/gate-before-merge.ts <branch>");
const branch = branchArg!;

try {
  git("fetch", "--quiet", "origin", "main", branch);
  const proofPath =
    git("rev-parse", "--path-format=absolute", "--git-common-dir") +
    `/wave-gate-proofs/local-merge/${branch.replaceAll("/", "_")}.json`;
  const proof = JSON.parse(readFileSync(proofPath, "utf8")) as GateProof;
  if (proof.version !== 1 || proof.passed !== true || proof.branch !== branch)
    fail("missing or invalid passing local gate proof");
  const candidate = git("rev-parse", "HEAD");
  const base = git("rev-parse", "origin/main");
  const remote = git("ls-remote", "--refs", "origin", `refs/heads/${branch}`, "refs/heads/main");
  const remoteRefs = new Map(
    remote
      .split("\n")
      .filter(Boolean)
      .map((line) => {
        const [sha, ref] = line.split("\t");
        return [ref, sha];
      }),
  );
  if (
    proof.candidate !== candidate ||
    git("rev-parse", `origin/${branch}`) !== candidate ||
    remoteRefs.get(`refs/heads/${branch}`) !== candidate
  )
    fail("candidate or remote branch changed since the local gate passed");
  if (proof.base !== base || remoteRefs.get("refs/heads/main") !== base)
    fail("origin/main changed since the local gate passed");
  const merged = git("merge-tree", "--write-tree", candidate, base).split("\n")[0] ?? "";
  if (merged !== proof.tree)
    fail("recomputed merge tree differs from the passing local gate proof");
  console.log(
    `gate-before-merge: ${branch} passed at ${candidate.slice(0, 9)} with origin/main ${base.slice(0, 9)} and tree ${merged.slice(0, 9)}`,
  );
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}
