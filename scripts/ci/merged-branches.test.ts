// merged-branches.ts: which of origin's branches go and which stay, and deleting them. The git
// parts run against a temporary repository with its own origin.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  deleteBranches,
  formatRow,
  localUses,
  mainCommits,
  planBranches,
  remoteBranches,
  reviewed,
  type Row,
  type Uses,
} from "./merged-branches.ts";
import { fixture, git } from "./test-repo.ts";

const uses = (some: Partial<Uses> = {}): Uses => ({
  openPrs: new Set(),
  openIssues: new Set(),
  issueWords: new Set(),
  checkedOut: new Set(),
  words: new Set(),
  prefixes: [],
  ...some,
});
const plan = (names: string[], some: Partial<Uses> = {}) =>
  Object.fromEntries(
    planBranches(
      names.map((name) => ({ name, sha: "a" })),
      new Set(["a"]),
      uses(some),
    ).map(({ name, action, reason }) => [name, `${action}: ${reason}`]),
  );

/** Main and three branches: one merged, one at an older main and one with a commit of its own. */
const repo = fixture("wave-branches-", async (dir) => {
  const main = `${dir}/main`;
  mkdirSync(main, { recursive: true });
  await git(dir, "init", "-q", "--template=", "--bare", "-b", "main", `${dir}/origin.git`);
  await git(dir, "clone", "-q", "--template=", `${dir}/origin.git`, main);
  mkdirSync(`${main}/.github/workflows`, { recursive: true });
  mkdirSync(`${main}/scripts`);
  writeFileSync(
    `${main}/.github/workflows/gate.yml`,
    'on:\n  push:\n    branches: ["gate/**"]\n    paths: ["**"]\n',
  );
  writeFileSync(
    `${main}/scripts/report.sh`,
    "# https://github.com/owner/repo/tree/canvas/look.\ngit push origin HEAD:refs/heads/ci/report.\n",
  );
  await git(main, "add", ".");
  await git(main, "commit", "-q", "-m", "first");
  await git(main, "branch", "feat/2-old");
  await git(main, "switch", "-q", "-c", "feat/1-merged");
  await git(main, "commit", "-q", "--allow-empty", "-m", "work");
  await git(main, "switch", "-q", "main");
  await git(main, "merge", "-q", "--no-ff", "-m", "Merge", "feat/1-merged");
  await git(main, "switch", "-q", "-c", "feat/3-open");
  await git(main, "commit", "-q", "--allow-empty", "-m", "more");
  await git(main, "switch", "-q", "main");
  await git(main, "push", "-q", "origin", "--all");
});
const planned = (main: string): Row[] =>
  planBranches(remoteBranches(main), mainCommits(main), uses());

describe("planBranches", { concurrency: true }, () => {
  it("removes only a branch whose tip is in main", async () => {
    const rows = planned(`${await repo()}/main`);
    assert.deepEqual(
      rows.map(({ name, action, reason }) => [name, action, reason]),
      [
        ["feat/1-merged", "remove", "merged into main"],
        ["feat/2-old", "remove", "merged into main"],
        ["feat/3-open", "keep", "not merged into main"],
        ["main", "keep", "main"],
      ],
    );
  });

  it("keeps a branch in use, saying why", () => {
    assert.deepEqual(
      plan(["feat/1-a", "feat/2-b", "ci/report", "gate/3-c", "canvas/look", "gated"], {
        openPrs: new Set(["feat/1-a"]),
        checkedOut: new Set(["feat/2-b"]),
        words: new Set(["ci/report"]),
        prefixes: ["gate/"],
        issueWords: new Set(["canvas/look"]),
      }),
      {
        "feat/1-a": "keep: open PR",
        "feat/2-b": "keep: checked out in a worktree or lane",
        "ci/report": "keep: named by a workflow or script",
        "gate/3-c": "keep: named by a workflow or script",
        "canvas/look": "keep: named by an open issue",
        gated: "remove: merged into main",
      },
    );
  });

  it("keeps a branch whose issue is open, going by the whole number", () => {
    const names = ["feat/12-a", "integration/12-b", "wip/feat/12", "feat/123-c", "feat/a-12-d"];
    assert.deepEqual(plan(names, { openIssues: new Set([12]) }), {
      "feat/12-a": "keep: its issue is open",
      "integration/12-b": "keep: its issue is open",
      "wip/feat/12": "keep: its issue is open",
      "feat/123-c": "remove: merged into main",
      "feat/a-12-d": "remove: merged into main",
    });
  });
});

describe("localUses", { concurrency: true }, () => {
  it("finds worktrees, the branch a detached lane was taken for, and names in workflows and scripts", async () => {
    const dir = await repo();
    const main = `${dir}/main`;
    await git(main, "worktree", "add", "-q", `${dir}/lane-1`, "feat/2-old");
    await git(main, "worktree", "add", "-q", "--detach", `${dir}/lane-2`);
    const lane = await git(`${dir}/lane-2`, "rev-parse", "--absolute-git-dir");
    writeFileSync(`${lane}/wave-lane-holder`, "100 500 abc thread-1\nfeat/1-merged\n");

    const { checkedOut, words, prefixes } = localUses(main);
    assert.deepEqual([...checkedOut].toSorted(), ["feat/1-merged", "feat/2-old", "main"]);
    assert.ok(words.has("ci/report"));
    assert.ok(words.has("canvas/look"));
    assert.deepEqual(prefixes, ["gate/"]);
  });
});

describe("deleteBranches", { concurrency: true }, () => {
  it("deletes the branches in batches and leaves the rest", async () => {
    const main = `${await repo()}/main`;
    const rows = planned(main).filter(({ action }) => action === "remove");
    assert.deepEqual(deleteBranches(main, rows, 1), ["feat/1-merged", "feat/2-old"]);
    assert.deepEqual(
      remoteBranches(main).map(({ name }) => name),
      ["feat/3-open", "main"],
    );
  });

  it("leaves a branch that moved since it was listed, and deletes the others in its push", async () => {
    const main = `${await repo()}/main`;
    const rows = planned(main).filter(({ action }) => action === "remove");
    await git(main, "push", "-q", "origin", "feat/3-open:feat/1-merged");
    assert.deepEqual(deleteBranches(main, rows), ["feat/2-old"]);
    assert.ok(remoteBranches(main).some(({ name }) => name === "feat/1-merged"));
  });
});

describe("reviewed", () => {
  it("takes only the branches the list and the fresh plan both remove at one SHA", () => {
    const row = (name: string, sha = "a", action: Row["action"] = "remove"): Row => ({
      name,
      sha,
      action,
      reason: "merged into main",
    });
    const list = [row("same"), row("moved"), row("used"), row("kept", "a", "keep")];
    const current = [
      row("same"),
      row("moved", "b"),
      row("used", "a", "keep"),
      row("kept"),
      row("new"),
    ];
    assert.deepEqual(reviewed(list.map(formatRow).join("\r\n"), current), [row("same")]);
  });
});
