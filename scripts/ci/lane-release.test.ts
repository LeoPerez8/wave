// lane.sh: permanent worktrees ("lanes") with their own install; releasing and listing them,
// and the main checkout.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { describe, it } from "node:test";

import { git, setup } from "./lane-repo.ts";

describe("lane.sh release", () => {
  it("resets the lane and frees it, keeping node_modules", () => {
    const { root, run } = setup();
    run("take", "feat/1-a");
    const lane = `${root}/lane-1`;
    writeFileSync(`${lane}/pnpm-lock.yaml`, "edited\n");
    writeFileSync(`${lane}/stray.txt`, "untracked\n");
    mkdirSync(`${lane}/apps/x/node_modules`, { recursive: true });
    writeFileSync(`${lane}/apps/x/node_modules/kept`, "");

    const { status, stderr } = run("release", "1");
    assert.equal(status, 0, stderr);
    assert.equal(git(lane, "status", "--porcelain", "--ignored=no"), "");
    assert.equal(git(lane, "branch", "--show-current"), "");
    assert.ok(existsSync(`${lane}/node_modules/.stub`));
    assert.ok(existsSync(`${lane}/apps/x/node_modules/kept`));
    assert.equal(run("take", "feat/2-b").stdout, `${lane}\n`);
  });

  it("refuses anything but a lane", () => {
    const { run } = setup();
    const { status, stderr } = run("release", "../main");
    assert.notEqual(status, 0);
    assert.match(stderr, /not a lane/);
  });
});

describe("lane.sh list", () => {
  it("prints each lane with its branch and owner, or free", () => {
    const { run } = setup({ lanes: 3 });
    process.env.WAVE_LANE_OWNER = "chat 42";
    try {
      run("take", "feat/1-a");
      run("take", "feat/2-b");
    } finally {
      delete process.env.WAVE_LANE_OWNER;
    }
    run("release", "2");
    const { status, stdout, stderr } = run("list");
    assert.equal(status, 0, stderr);
    assert.equal(stdout, "lane-1  feat/1-a  chat 42\nlane-2  free\nlane-3  free\n");
  });
});

describe("lane.sh main", () => {
  it("puts the main checkout on the newest origin/main, installing when the lockfile changed", () => {
    const { dir, main, run, installs } = setup();
    const other = `${dir}/other`;
    git(dir, "clone", "-q", `${dir}/origin.git`, other);
    writeFileSync(`${other}/pnpm-lock.yaml`, "lockfileVersion: 2\n");
    git(other, "commit", "-q", "-am", "newer");
    git(other, "push", "-q", "origin", "main");
    git(main, "switch", "-q", "-c", "stale");
    writeFileSync(`${main}/.gitignore`, "edited\n");

    const { status, stderr } = run("main");
    assert.equal(status, 0, stderr);
    assert.equal(git(main, "branch", "--show-current"), "main");
    assert.equal(git(main, "rev-parse", "HEAD"), git(other, "rev-parse", "HEAD"));
    assert.equal(git(main, "status", "--porcelain"), "");
    assert.deepEqual(installs(), ["main install --frozen-lockfile"]);

    assert.equal(run("main").status, 0);
    assert.deepEqual(installs(), []);
  });
});
