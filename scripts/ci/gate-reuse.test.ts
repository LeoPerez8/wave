import assert from "node:assert/strict";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { describe, it } from "node:test";
import { unchangedInputs } from "./gate-reuse.ts";
import { exec, git, gitEnv, slash } from "./test-repo.ts";
describe("local gate reuse", () => {
  const phone = [
    "apps/mobile/src/Player.tsx",
    "apps/mobile/modules/wave-native/android/src/main/java/app/Tab.kt",
    "apps/mobile/modules/wave-native/android/src/test/java/app/TabTest.kt",
    "apps/mobile/modules/wave-glass/android/build.gradle",
  ];
  const desktop = [
    "apps/desktop/src/menu.ts",
    "apps/desktop/native/src/lib.rs",
    "apps/desktop/e2e/smoke.spec.ts",
  ];

  it("allows changes confined to the other app", () => {
    assert.equal(unchangedInputs("desktop", phone), true);
    assert.equal(unchangedInputs("phone", desktop), true);
    for (const path of phone) assert.equal(unchangedInputs("phone", [path]), false, path);
    for (const path of desktop) assert.equal(unchangedInputs("desktop", [path]), false, path);
  });

  it("rejects any shared, unknown or mixed change even among many private files", () => {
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
      "apps/mobile/src-other/file.ts",
      "apps/desktop/src-other/file.ts",
    ]) {
      assert.equal(unchangedInputs("desktop", [...phone, path]), false, path);
      assert.equal(unchangedInputs("phone", [...desktop, path]), false, path);
    }
    for (const app of ["phone", "desktop"] as const)
      assert.equal(unchangedInputs(app, [...phone, ...desktop]), false);
  });

  it("distinguishes a release version bump from a dependency edit or missing manifest", () => {
    const paths = [...phone, "apps/mobile/package.json"];
    const bump = { previous: '{"version":"1.0.0-ti"}', current: '{"version":"1.0.1-ti"}' };
    assert.equal(unchangedInputs("desktop", paths, bump), true);
    assert.equal(unchangedInputs("phone", ["apps/mobile/package.json"], bump), false);
    assert.equal(unchangedInputs("desktop", paths), false);
    assert.equal(
      unchangedInputs("desktop", paths, {
        ...bump,
        current: '{"version":"1.0.2-ti","dependencies":{"example":"2"}}',
      }),
      false,
    );
  });

  it("invalidates failed forced checks and keeps CI outside the proof cache", async (t) => {
    // The two-platform gate test covers a cold and warm run. Here start with a
    // valid Windows pass so only the two exceptional runs need to start jobs.
    const dir = slash(mkdtempSync(`${tmpdir()}/wave-gate-reuse-`));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    mkdirSync(`${dir}/scripts/ci`, { recursive: true });
    for (const name of ["check.sh", "changes.ts", "gate-reuse.ts"]) {
      copyFileSync(new URL(name, import.meta.url), `${dir}/scripts/ci/${name}`);
    }
    writeFileSync(
      `${dir}/scripts/ci/step.sh`,
      '#!/bin/sh\necho "step $CI_CHECK_JOB"\n[ "$CI_CHECK_JOB" != "$FAIL_JOB" ]\n',
      { mode: 0o755 },
    );
    await git(dir, "init", "-q", "--template=");
    await git(dir, "commit", "--allow-empty", "-qm", "initial");
    const proof = `${dir}/.git/windows-desktop`;
    writeFileSync(proof, (await git(dir, "rev-parse", "HEAD")) + "\n");
    const run = (extra: Record<string, string>) =>
      exec("bash", ["scripts/ci/check.sh", "desktop-checks", "desktop-build", "--full"], {
        cwd: dir,
        env: {
          ...process.env,
          ...gitEnv,
          CHECK_OS: "windows",
          GITHUB_ACTIONS: "",
          WAVE_GATE_AGAIN: "",
          RUNNER_TEMP: `${dir}/.git/tmp`,
          WAVE_GATE_PROOFS: `${dir}/.git`,
          ...extra,
        },
      });
    const ci = await run({ GITHUB_ACTIONS: "true" });
    assert.equal(ci.status, 0, ci.stdout + ci.stderr);
    assert.match(ci.stdout, /step desktop-build/);
    assert.equal(existsSync(proof), true);
    const forced = await run({ WAVE_GATE_AGAIN: "--again", FAIL_JOB: "desktop-checks" });
    assert.equal(forced.status, 1, forced.stdout + forced.stderr);
    assert.match(forced.stdout, /desktop-checks failed/);
    assert.equal(existsSync(proof), false);
  });
});
