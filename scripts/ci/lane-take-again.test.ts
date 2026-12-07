// lane.sh: permanent worktrees ("lanes") with their own install; taking a released lane again.
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { git, setup } from "./lane-repo.ts";

describe("lane.sh take, again", () => {
  it("reuses a released lane with no install while the lockfile is unchanged", () => {
    const { root, run, installs } = setup();
    run("take", "feat/1-a");
    run("release", "lane-1");
    installs();
    const started = Date.now();
    const { status, stdout, stderr } = run("take", "feat/2-b");
    assert.equal(status, 0, stderr);
    assert.equal(
      stdout,
      `${root}/lane-1
`,
    );
    assert.deepEqual(installs(), []);
    assert.ok(Date.now() - started < 60_000);
  });

  it("runs an offline, frozen install in that lane only after the lockfile changed", () => {
    const { root, run, installs, changeLockfile } = setup();
    run("take", "feat/1-a");
    run("take", "feat/2-b");
    run("release", `${root}/lane-1`);
    installs();
    changeLockfile();
    assert.equal(
      run("take", "feat/3-c").stdout,
      `${root}/lane-1
`,
    );
    assert.deepEqual(installs(), ["lane-1 install --frozen-lockfile --offline"]);
    run("release", "1");
    assert.equal(
      run("take", "feat/4-d").stdout,
      `${root}/lane-1
`,
    );
    assert.deepEqual(installs(), []);
  });

  it("switches to a branch that already exists instead of making it again", () => {
    const { root, run, main } = setup();
    git(main, "switch", "-q", "-c", "feat/1-a");
    git(main, "commit", "-q", "--allow-empty", "-m", "work");
    git(main, "push", "-q", "origin", "feat/1-a");
    git(main, "switch", "-q", "main");
    git(main, "branch", "-q", "-D", "feat/1-a");
    assert.equal(run("take", "feat/1-a").status, 0);
    assert.equal(git(`${root}/lane-1`, "log", "-1", "--format=%s"), "work");
  });
});
