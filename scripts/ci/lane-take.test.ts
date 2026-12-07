// lane.sh: permanent worktrees ("lanes") with their own install; taking a lane.
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { describe, it } from "node:test";

import { git, setup } from "./lane-repo.ts";

describe("lane.sh take", () => {
  it("creates the first lane with a real install and switches it to a new branch", () => {
    const { root, run, installs, main } = setup();
    const { status, stdout, stderr } = run("take", "feat/1-a");
    assert.equal(status, 0, stderr);
    assert.equal(stdout, `${root}/lane-1\n`);
    assert.deepEqual(installs(), ["lane-1 install --frozen-lockfile"]);
    assert.equal(git(`${root}/lane-1`, "branch", "--show-current"), "feat/1-a");
    assert.equal(git(`${root}/lane-1`, "rev-parse", "HEAD"), git(main, "rev-parse", "origin/main"));
  });
});

describe("lane.sh take, refused", () => {
  it("fails with a one-line reason when every lane is taken", () => {
    const { run } = setup({ lanes: 2 });
    run("take", "feat/1-a");
    run("take", "feat/2-b");
    const { status, stdout, stderr } = run("take", "feat/3-c");
    assert.notEqual(status, 0);
    assert.equal(stdout, "");
    assert.match(stderr, /^lane\.sh: all 2 lanes are taken[^\n]*\n$/);
  });

  it("leaves the lane free when the take fails", () => {
    const { root, run, main } = setup({ lanes: 1 });
    run("take", "feat/0-z");
    run("release", "1");
    assert.notEqual(run("take", "feat/1-a", "origin/nope").status, 0);
    writeFileSync(`${main}/pnpm-fails`, "");
    writeFileSync(`${main}/pnpm-lock.yaml`, "lockfileVersion: 3\n");
    git(main, "add", "pnpm-fails", "pnpm-lock.yaml");
    git(main, "commit", "-q", "-m", "broken install");
    git(main, "push", "-q", "origin", "HEAD:refs/heads/broken");
    assert.notEqual(run("take", "feat/2-b", "origin/broken").status, 0);
    assert.equal(run("list").stdout, "lane-1  free\n");
    assert.equal(run("take", "feat/3-c").stdout, `${root}/lane-1\n`);
  });

  it("refuses a branch already checked out in a lane or another worktree", () => {
    const { run, dir, main } = setup();
    run("take", "feat/1-a");
    git(main, "worktree", "add", "-q", "-b", "feat/2-b", `${dir}/elsewhere`);
    for (const branch of ["feat/1-a", "feat/2-b", "main"]) {
      const { status, stdout, stderr } = run("take", branch);
      assert.notEqual(status, 0);
      assert.equal(stdout, "");
      assert.match(stderr, new RegExp(`${branch} is already checked out in `));
    }
  });
});
