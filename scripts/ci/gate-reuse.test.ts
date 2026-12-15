import assert from "node:assert/strict";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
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
    // CI never reads or writes local proof files; a failed local forced run must not create one.
    const dir = slash(mkdtempSync(`${tmpdir()}/wave-gate-reuse-`));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    mkdirSync(`${dir}/scripts/ci`, { recursive: true });
    for (const name of ["check.sh", "changes.ts", "gate-reuse.ts"]) {
      copyFileSync(new URL(name, import.meta.url), `${dir}/scripts/ci/${name}`);
    }
    writeFileSync(`${dir}/pnpm`, "#!/bin/sh\nexit 0\n", { mode: 0o755 });
    writeFileSync(
      `${dir}/scripts/ci/step.sh`,
      '#!/bin/sh\necho "step $CI_CHECK_JOB"\n[ "$CI_CHECK_JOB" != "$FAIL_JOB" ]\n',
      { mode: 0o755 },
    );
    await git(dir, "init", "-q", "--template=");
    await git(dir, "commit", "--allow-empty", "-qm", "initial");
    await git(dir, "update-ref", "refs/remotes/origin/main", await git(dir, "rev-parse", "HEAD"));
    const proof = `${dir}/.git/windows-unit-desktop-checks.json`;
    const run = (extra: Record<string, string>) =>
      exec("bash", ["scripts/ci/check.sh", "desktop-checks", "desktop-build", "--full"], {
        cwd: dir,
        env: {
          ...process.env,
          ...gitEnv,
          PATH: dir + (process.platform === "win32" ? ";" : ":") + process.env.PATH,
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
    assert.equal(existsSync(proof), false);
    const forced = await run({ WAVE_GATE_AGAIN: "--again", FAIL_JOB: "desktop-checks" });
    assert.equal(forced.status, 1, forced.stdout + forced.stderr);
    assert.match(forced.stdout, /desktop-checks failed/);
    assert.equal(existsSync(proof), false);
  });

  it("retries only missing shards and makes --again run every shard", async (t) => {
    const dir = slash(mkdtempSync(`${tmpdir()}/wave-gate-shards-`));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    mkdirSync(`${dir}/scripts/ci`, { recursive: true });
    for (const name of ["check.sh", "changes.ts", "gate-reuse.ts"])
      copyFileSync(new URL(name, import.meta.url), `${dir}/scripts/ci/${name}`);
    writeFileSync(`${dir}/package.json`, '{"packageManager":"pnpm@10.28.0"}\n');
    writeFileSync(`${dir}/pnpm`, "#!/bin/sh\nexit 0\n", { mode: 0o755 });
    writeFileSync(
      `${dir}/scripts/ci/step.sh`,
      '#!/bin/sh\nname="$1"; shift\necho "$name" >> "$STEP_CALLS"\n[ "$name" != "$FAIL_STEP" ] || exit 1\n[ "$1" != node ] || exec "$@"\n',
      { mode: 0o755 },
    );
    writeFileSync(
      `${dir}/scripts/ci/run-tests.ts`,
      `import { appendFileSync } from "node:fs";
const shard = process.argv[process.argv.indexOf("--shard") + 1];
appendFileSync(process.env.SHARD_CALLS!, shard + "\\n");
const wallStart = process.hrtime.bigint();
const cpuStart = process.cpuUsage();
const stopAt = Date.now() + (process.env.WAVE_MEASURE_RETRY === "1" ? 200 : 0);
let work = 0;
while (Date.now() < stopAt) work++;
const elapsedMs = Math.round(Number(process.hrtime.bigint() - wallStart) / 1e6);
const cpuMs = Math.round(process.cpuUsage(cpuStart).user / 1000);
appendFileSync(
  process.env.SHARD_TIMINGS!,
  [shard, elapsedMs, cpuMs].join(String.fromCharCode(9)) + String.fromCharCode(10),
);
if (work === -1) throw new Error("unreachable");
process.exit(process.env.FAIL_SHARD === shard ? 1 : 0);
`,
    );
    await git(dir, "init", "-q", "--template=", "--bare", "-b", "main", `${dir}/origin.git`);
    await git(dir, "init", "-q", "--template=", "-b", "main");
    await git(dir, "remote", "add", "origin", `${dir}/origin.git`);
    await git(dir, "add", ".");
    await git(dir, "commit", "-qm", "candidate");
    await git(dir, "push", "-qu", "origin", "main");
    await git(dir, "switch", "-qc", "gate-candidate");
    const calls = `${dir}/calls`;
    const proofs = `${dir}/proofs`;
    const run = (extra: Record<string, string> = {}, jobs = ["tests"]) =>
      exec("bash", ["scripts/ci/check.sh", ...jobs, "--full"], {
        cwd: dir,
        env: {
          ...process.env,
          ...gitEnv,
          PATH: dir + (process.platform === "win32" ? ";" : ":") + process.env.PATH,
          CHECK_OS: "linux",
          GITHUB_ACTIONS: "",
          RUNNER_TEMP: `${dir}/tmp`,
          WAVE_GATE_PROOFS: proofs,
          SHARD: "",
          SHARD_CALLS: calls,
          STEP_CALLS: `${dir}/steps`,
          SHARD_TIMINGS: `${dir}/timings`,
          ...extra,
        },
      });
    const readProof = (name: string, extra: Record<string, string> = {}, shard = "3/5") =>
      exec(
        process.execPath,
        [`${dir}/scripts/ci/gate-reuse.ts`, "test-shard", "read", `${proofs}/${name}`, shard, "6"],
        {
          cwd: dir,
          env: { ...process.env, ...gitEnv, CHECK_OS: "linux", ...extra },
        },
      );

    const failed = await run({ FAIL_SHARD: "5/5" });
    assert.equal(failed.status, 1, failed.stdout + failed.stderr);
    assert.match(failed.stdout, /check\.sh: tests-5 failed/);
    const shardCalls = () => readFileSync(calls, "utf8").trim().split("\n");
    const all = ["1/5", "2/5", "3/5", "4/5", "5/5"];
    assert.deepEqual(shardCalls(), all, "a functional failure must not trigger a second attempt");
    const timings = () => readFileSync(`${dir}/timings`, "utf8").trim().split("\n");
    const failedCpuMs = timings().reduce((sum, line) => sum + Number(line.split("\t")[2]), 0);
    const retryStart = Date.now();
    const beforeRetry = timings().length;
    const retried = await run();
    const retryWallMs = Date.now() - retryStart;
    assert.equal(retried.status, 0, retried.stdout + retried.stderr);
    assert.match(retried.stdout, /check\.sh: tests-1 reused /);
    assert.match(retried.stdout, /check\.sh: tests-4 reused /);
    assert.match(retried.stdout, /check\.sh: tests-5 passed/);
    assert.deepEqual(shardCalls(), [...all, "5/5"]);
    const retryCpuMs = timings()
      .slice(beforeRetry)
      .reduce((sum, line) => sum + Number(line.split("\t")[2]), 0);
    assert.equal(existsSync(`${proofs}/linux-tests-5-of-5.json`), true);

    const platformMismatch = await readProof("linux-tests-3-of-5.json", { CHECK_OS: "windows" });
    assert.equal(platformMismatch.stdout, "");
    const expiredPath = `${proofs}/linux-tests-3-of-5.json`;
    const expired = JSON.parse(readFileSync(expiredPath, "utf8")) as { expiresAt: number };
    writeFileSync(expiredPath, JSON.stringify({ ...expired, expiresAt: 9_999_999_999_999 }));
    assert.equal((await readProof("linux-tests-3-of-5.json")).stdout, "");
    writeFileSync(`${proofs}/linux-tests-2-of-5.json`, "not-json\n");
    assert.equal((await readProof("linux-tests-2-of-5.json", {}, "2/5")).stdout, "");
    const concurrent = await Promise.all(
      [1, 2].map(() =>
        exec(
          process.execPath,
          [`${dir}/scripts/ci/gate-reuse.ts`, "test-shard", "write", expiredPath, "3/5", "6"],
          { cwd: dir, env: { ...process.env, ...gitEnv, CHECK_OS: "linux" } },
        ),
      ),
    );
    assert.deepEqual(
      concurrent.map(({ status }) => status),
      [0, 0],
    );
    assert.match((await readProof("linux-tests-3-of-5.json")).stdout, /^reused /);

    writeFileSync(`${dir}/staged-merge-input.txt`, "merged base content\n");
    await git(dir, "add", "staged-merge-input.txt");
    assert.equal(
      (await readProof("linux-tests-3-of-5.json")).stdout,
      "",
      "reuse must reject a different staged merged tree",
    );
    await git(dir, "reset", "-q", "HEAD", "--", "staged-merge-input.txt");
    rmSync(`${dir}/staged-merge-input.txt`);

    const outputProof = `${proofs}/output-dependent.json`;
    writeFileSync(`${dir}/fixture-output.bin`, "first output");
    const outputCommand = (action: string) =>
      exec(
        process.execPath,
        [
          `${dir}/scripts/ci/gate-reuse.ts`,
          "unit",
          action,
          outputProof,
          "fixture-group",
          "fixture-output.bin",
        ],
        { cwd: dir, env: { ...process.env, ...gitEnv, CHECK_OS: "linux" } },
      );
    assert.equal((await outputCommand("write")).status, 0);
    assert.match((await outputCommand("read")).stdout, /^reused /);
    writeFileSync(`${dir}/fixture-output.bin`, "changed output");
    assert.equal((await outputCommand("read")).stdout, "");
    rmSync(`${dir}/fixture-output.bin`);
    assert.equal((await outputCommand("read")).stdout, "");

    const stepCount = () => readFileSync(`${dir}/steps`, "utf8").trim().split("\n").length;
    const beforeJobSteps = stepCount();
    const jobFailure = await run({ FAIL_STEP: "Build the audio addon" }, [
      "desktop-checks",
      "desktop-build",
    ]);
    assert.equal(jobFailure.status, 1, jobFailure.stdout + jobFailure.stderr);
    assert.match(jobFailure.stdout, /check\.sh: desktop-checks passed/);
    assert.match(jobFailure.stdout, /check\.sh: desktop-build failed/);
    assert.equal(stepCount(), beforeJobSteps + 5);
    const jobRetry = await run({}, ["desktop-checks", "desktop-build"]);
    assert.equal(jobRetry.status, 0, jobRetry.stdout + jobRetry.stderr);
    assert.match(jobRetry.stdout, /check\.sh: desktop-checks reused /);
    assert.match(jobRetry.stdout, /check\.sh: desktop-build passed/);
    assert.equal(stepCount(), beforeJobSteps + 7, "only the failed/incomplete build steps reran");

    const fullStart = Date.now();
    const beforeFull = timings().length;
    const forced = await run({ WAVE_GATE_AGAIN: "--again" });
    const fullWallMs = Date.now() - fullStart;
    assert.equal(forced.status, 0, forced.stdout + forced.stderr);
    assert.doesNotMatch(forced.stdout, /tests-[1-5] reused/);
    assert.deepEqual(shardCalls(), [...all, "5/5", ...all]);
    const fullCpuMs = timings()
      .slice(beforeFull)
      .reduce((sum, line) => sum + Number(line.split("\t")[2]), 0);

    const forcedFailure = await run({ WAVE_GATE_AGAIN: "--again", FAIL_SHARD: "1/5" });
    assert.equal(forcedFailure.status, 1);
    assert.equal(
      existsSync(proofs + "/linux-tests-1-of-5.json"),
      false,
      "a failed forced rerun invalidates the old pass",
    );
    const oldTreeBase = await git(dir, "rev-parse", "origin/main");
    await git(dir, "switch", "-q", "main");
    writeFileSync(`${dir}/main-only.txt`, "new base\n");
    await git(dir, "add", "main-only.txt");
    await git(dir, "commit", "-qm", "advance base");
    await git(dir, "push", "-qu", "origin", "main");
    await git(dir, "switch", "-q", "-");
    assert.notEqual(await git(dir, "rev-parse", "origin/main"), oldTreeBase);
    assert.equal((await readProof("linux-tests-1-of-5.json", {}, "1/5")).stdout, "");
    t.diagnostic(
      `matched fixture: failed attempt ran 5 shards / ${failedCpuMs} ms CPU; retry ran 1 shard in ${retryWallMs} ms / ${retryCpuMs} ms CPU; --again ran 5 shards in ${fullWallMs} ms / ${fullCpuMs} ms CPU`,
    );
  });
});
