// Run the real job selector on commits in a small Git repository. Only the expensive CI
// steps are stand-ins; their calls show which work the local gate actually attempted.
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { describe, it } from "node:test";
import { exec, fixture, git, gitEnv } from "./test-repo.ts";

const fresh = fixture("wave-gate-reuse-", async (dir) => {
  mkdirSync(`${dir}/scripts/ci`, { recursive: true });
  for (const name of ["check.sh", "changes.ts"]) {
    copyFileSync(new URL(name, import.meta.url), `${dir}/scripts/ci/${name}`);
  }
  mkdirSync(`${dir}/apps/mobile`, { recursive: true });
  writeFileSync(`${dir}/apps/mobile/package.json`, '{"version":"1.0.0-ti"}');
  writeFileSync(
    `${dir}/scripts/ci/step.sh`,
    '#!/bin/sh\necho "step $CI_CHECK_JOB"\n[ "$CI_CHECK_JOB" != "$FAIL_JOB" ]\n',
    { mode: 0o755 },
  );
  await git(dir, "init", "-q", "--template=");
  await git(dir, "add", ".");
  await git(dir, "commit", "-qm", "initial");
});

const setup = async () => {
  const dir = await fresh();
  const commit = async (...paths: string[]) => {
    for (const path of paths) {
      mkdirSync(dirname(`${dir}/${path}`), { recursive: true });
      writeFileSync(`${dir}/${path}`, "changed\n");
    }
    await git(dir, "add", "--", ...paths);
    await git(dir, "commit", "-qm", paths.join(" "));
  };
  const run = async (extra: Record<string, string> = {}, jobs = ["all"]) => {
    const result = await exec("bash", ["scripts/ci/check.sh", ...jobs, "--full"], {
      cwd: dir,
      env: {
        ...process.env,
        ...gitEnv,
        CHECK_OS: "linux",
        GITHUB_ACTIONS: "",
        GITHUB_EVENT_NAME: "",
        WAVE_GATE_AGAIN: "",
        CI_STEP_TIMES: "",
        RUNNER_TEMP: `${dir}/.git/tmp`,
        BUILT_APK: "",
        ANDROID_HOME: dir,
        FALLOW_BASE: "HEAD",
        WAVE_GATE_PROOFS: `${dir}/.git/proofs`,
        ...extra,
      },
    });
    assert.equal(result.status, extra.FAIL_JOB ? 1 : 0, result.stdout + result.stderr);
    return result.stdout;
  };
  const manifest = async (content: object) => {
    writeFileSync(`${dir}/apps/mobile/package.json`, JSON.stringify(content));
    await git(dir, "commit", "-qam", "release");
  };
  return { commit, run, manifest };
};

describe("local gate reuse", { concurrency: true }, () => {
  it("only reuses the Desktop group for a player change after it passed here", async () => {
    const { commit, run } = await setup();
    assert.match(await run(), /step desktop-app/);
    await commit("apps/mobile/src/Player.tsx");
    const next = await run();
    assert.doesNotMatch(next, /step desktop-/);
    assert.match(next, /check.sh: desktop-app reused [0-9a-f]+/);
    assert.match(next, /step android-bundle/);
    assert.match(next, /step tests/);
  });

  it("runs Desktop after a Desktop change and reuses the phone jobs", async () => {
    const { commit, run } = await setup();
    await run();
    await commit("apps/desktop/src/menu.ts");
    const next = await run();
    assert.match(next, /step desktop-checks/);
    assert.doesNotMatch(next, /step (native-tests|android-bundle|canvas)/);
    assert.match(next, /step static/);
  });

  it("never treats a phone asset or a workspace, CI, shared or unknown change as exclusive", async () => {
    const { commit, run } = await setup();
    const groups = [
      "desktop-checks",
      "desktop-build",
      "desktop-app",
      "canvas",
      "native-tests",
      "android-bundle",
    ];
    await run({}, groups);
    for (const path of [
      "apps/mobile/assets/icon.png",
      "apps/mobile/modules/wave-native/android/src/main/assets/wave_po_token.html",
      "packages/kotlin-shared/src/Model.kt",
      "packages/core/src/model.ts",
      "packages/client/src/library.ts",
      ".github/workflows/ci.yml",
      "scripts/ci/run-tests.ts",
      "pnpm-lock.yaml",
      "future-tool",
    ]) {
      await commit(path);
      assert.doesNotMatch(await run({}, groups), / reused /, path);
    }
  });

  it("keeps Windows evidence separate and invalidates a forced group that fails", async () => {
    const { commit, run } = await setup();
    const windows = { CHECK_OS: "windows" };
    const desktop = ["desktop-checks", "desktop-build"];
    await run({}, [...desktop, "desktop-app"]);
    await commit("apps/mobile/modules/wave-native/android/src/main/java/app/Tab.kt");
    assert.match(await run(windows, desktop), /step desktop-build/);
    await commit("apps/mobile/modules/wave-native/android/src/test/java/app/TabTest.kt");
    assert.doesNotMatch(await run(windows, desktop), /step desktop-/);
    await run({ ...windows, WAVE_GATE_AGAIN: "--again", FAIL_JOB: "desktop-checks" }, desktop);
    assert.match(await run(windows, desktop), /step desktop-checks/);
    assert.match(await run({ ...windows, GITHUB_ACTIONS: "true" }, desktop), /step desktop-build/);
  });

  it("does not treat a skipped native suite as a phone pass", async () => {
    const { commit, run } = await setup();
    const partial = await run({ ANDROID_HOME: "", ANDROID_SDK_ROOT: "" });
    assert.match(partial, /native-tests skipped/);
    await commit("apps/desktop/e2e/smoke.spec.ts");
    assert.match(await run(), /step native-tests/);
  });

  it("distinguishes a phone release version bump from a dependency edit", async () => {
    const { run, manifest } = await setup();
    const desktop = ["desktop-checks", "desktop-build", "desktop-app"];
    await run({}, desktop);
    await manifest({ version: "1.0.1-ti" });
    assert.doesNotMatch(await run({}, desktop), /step desktop-/);
    await manifest({ version: "1.0.2-ti", dependencies: { example: "2" } });
    assert.match(await run({}, desktop), /step desktop-build/);
  });
});
