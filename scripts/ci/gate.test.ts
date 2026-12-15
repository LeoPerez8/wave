// gate.sh: runs CI's Linux jobs in a WSL clone and the Windows jobs in the branch's lane. Runs it
// against a temporary repository with its own origin, a `wsl.exe` that runs its command here with
// a temporary home, a `check.sh` stub whose jobs come from the tree's jobs.txt, and a `pnpm` that
// records its calls instead of installing. The tests run side by side, each on its own copy.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { exec, fixture, git, gitEnv, pathSeparator, slash } from "./test-repo.ts";
import { fixtureShell } from "./test-shell.ts";

const gateScript = slash(fileURLToPath(new URL("../gate.sh", import.meta.url)));
const hasFlock = spawnSync("flock", ["-V"], { windowsHide: true }).status === 0;
const nodeMajor = process.versions.node.split(".")[0];

const script = (path: string, text: string) => {
  writeFileSync(path, text);
  chmodSync(path, 0o755);
};

// #1904's interface: `check.sh <job>...|all [--full]`, one result line per job, and `--list`. Each
// line of jobs.txt is "<job> <need> <pass|fail>": a need of linux or windows runs only there, both
// runs on either, android on neither, and release only on a release run.
const checkStub = `#!/usr/bin/env bash
os="\${WAVE_TEST_OS:-windows}"
if [ "$1" = --list ]; then
  while read -r job need result; do
    [ -n "$job" ] || continue
    case "$need" in both) systems="linux windows" ;; release) systems=linux ;; *) systems="$need" ;; esac
    echo "$job  $systems  -"
  done < <(tr -d "\\r" < jobs.txt)
  exit 0
fi
echo "$os $*" >> "$WAVE_TEST_CHECKS"
[ "$os" = linux ] || echo "JAVA_HOME=$JAVA_HOME RUSTUP_TOOLCHAIN=$RUSTUP_TOOLCHAIN" >> "$WAVE_TEST_ENV"
if [ "$os" = windows ]; then echo "a=$(cat a.txt) lock=$(tr -d '\r' < pnpm-lock.yaml | tr '\n' '|')" >> "$WAVE_TEST_INPUTS"; fi
if [ "$WAVE_TEST_ADVANCE_MAIN_AT" = "$os" ]; then
  git -C "$WAVE_TEST_MAIN_CHECKOUT" switch --detach origin/main >/dev/null
  printf '%s\n' "$os" > "$WAVE_TEST_MAIN_CHECKOUT/advanced-$os"
  git -C "$WAVE_TEST_MAIN_CHECKOUT" add "advanced-$os"
  git -C "$WAVE_TEST_MAIN_CHECKOUT" commit -q -m "advance main after $os checks"
  git -C "$WAVE_TEST_MAIN_CHECKOUT" push -q origin HEAD:main
  git -C "$WAVE_TEST_MAIN_CHECKOUT" fetch -q origin
  git -C "$WAVE_TEST_MAIN_CHECKOUT" switch - >/dev/null
fi
if [ -e slow ] && [ "$os" = linux ]; then echo "start" >> "$WAVE_TEST_LOCK"; sleep 0.2; echo "end" >> "$WAVE_TEST_LOCK"; fi
# A daemon a job leaves running after the gate exits, as Gradle's and xvfb-run's Xvfb are.
if [ -e leftover ] && [ "$os" = linux ]; then (sleep 30 >/dev/null 2>&1 </dev/null &); fi
wanted=" $* "
status=0
while read -r job need result; do
  [ -n "$job" ] || continue
  if [ "$1" != all ] && [[ "$wanted" != *" $job "* ]]; then continue; fi
  if [ "$need" = release ]; then echo "check.sh: $job skipped (only release runs build the APK it checks)"; continue; fi
  if [ "$need" != both ] && [ "$need" != "$os" ]; then echo "check.sh: $job skipped (needs $need)"; continue; fi
  echo "$job output line"
  if [ "$result" = fail ]; then
    echo "$job broke here"
    echo "check.sh: $job failed"
    status=1
  else
    echo "check.sh: $job passed"
  fi
done < <(tr -d "\\r" < jobs.txt)
exit "$status"
`;

const logs = [
  "wsl",
  "pnpm",
  "checks",
  "lock",
  "sudo",
  "apt",
  "env",
  "inputs",
  "rustup",
  "sdkmanager",
] as const;

/** The origin, a checkout cloned from it, a WSL home with the gate's clone and tools, and stubs. */
const fresh = fixture("wave-gate-", async (dir) => {
  const main = `${dir}/main`;
  const home = `${dir}/home`;
  const bin = `${dir}/bin`;
  const tools = `${home}/.wave-gate/node/bin`;
  mkdirSync(bin, { recursive: true });
  mkdirSync(tools, { recursive: true });
  for (const log of logs) writeFileSync(`${dir}/${log}-calls`, "");

  script(
    `${bin}/wsl.exe`,
    `#!/bin/sh
echo "MSYS_NO_PATHCONV=$MSYS_NO_PATHCONV $*" >> "${dir}/wsl-calls"
while [ "$1" != "--exec" ]; do shift; done
shift
unset MSYS_NO_PATHCONV
HOME="$(cygpath -u "${home}" 2>/dev/null || echo "${home}")" WAVE_TEST_OS=linux exec "$@"
`,
  );
  for (const tool of ["rustc", "cargo"])
    script(bin + "/" + tool, "#!/bin/sh\necho fixture-version\n");
  script(
    `${bin}/pnpm`,
    `#!/bin/sh
[ "$1" = --version ] && { echo 10.28.0; exit 0; }
echo "main $* $(tr -d '\r' < pnpm-lock.yaml | tr '\n' '|')" >> "${dir}/pnpm-calls"
[ "$WAVE_TEST_PNPM_FAIL" != 1 ]
`,
  );
  if (!hasFlock) script(`${bin}/flock`, "#!/bin/sh\nexit 0\n");
  script(
    `${tools}/pnpm`,
    `#!/bin/sh
[ "$1" = --version ] && { echo 10.28.0; exit 0; }
echo "$(basename "$PWD") $*" >> "${dir}/pnpm-calls"
case "$*" in *install-deps*) echo 'sudo -- sh -c "apt-get update&& apt-get install -y --no-install-recommends libnss3 libgbm1"' ;; esac
exit 0
`,
  );
  script(`${tools}/node`, `#!/bin/sh\necho v${nodeMajor}.9.9\n`);
  mkdirSync(`${home}/.wave-gate/jdk/bin`, { recursive: true });
  script(`${home}/.wave-gate/jdk/bin/java`, "#!/bin/sh\nexit 0\n");
  script(
    `${bin}/rustup`,
    `#!/bin/sh
echo "$*" >> "${dir}/rustup-calls"
[ "$1 $2" = "toolchain list" ] && echo "$WAVE_TEST_TOOLCHAINS"
exit 0
`,
  );
  script(`${bin}/vswhere.exe`, '#!/bin/sh\necho "$WAVE_TEST_VS"\n');
  mkdirSync(`${dir}/local/wave-gate/jdk-21/bin`, { recursive: true });
  script(`${dir}/local/wave-gate/jdk-21/bin/java.exe`, "#!/bin/sh\nexit 0\n");
  mkdirSync(`${home}/.wave-gate/android-sdk/cmdline-tools/latest/bin`, { recursive: true });
  script(
    `${home}/.wave-gate/android-sdk/cmdline-tools/latest/bin/sdkmanager`,
    `#!/bin/sh\necho "$*" >> "${dir}/sdkmanager-calls"\n`,
  );
  script(`${bin}/sudo`, `#!/bin/sh\necho "$*" >> "${dir}/sudo-calls"\n[ -n "$WAVE_TEST_SUDO" ]\n`);
  script(`${bin}/apt-get`, `#!/bin/sh\necho "$*" >> "${dir}/apt-calls"\n`);
  script(`${bin}/dpkg-query`, "#!/bin/sh\nexit 1\n");
  script(`${bin}/apt-cache`, "#!/bin/sh\nexit 0\n");

  await git(dir, "init", "-q", "--template=", "--bare", "-b", "main", `${dir}/origin.git`);
  await git(dir, "clone", "-q", "--template=", `${dir}/origin.git`, main);
  mkdirSync(`${main}/scripts/ci`, { recursive: true });
  writeFileSync(`${main}/.node-version`, `${nodeMajor}\n`);
  writeFileSync(`${main}/package.json`, '{ "packageManager": "pnpm@10.28.0" }\n');
  writeFileSync(`${main}/pnpm-lock.yaml`, "lockfileVersion: 1\n");
  writeFileSync(`${main}/.gitignore`, "node_modules\n");
  writeFileSync(`${main}/a.txt`, "a\n");
  writeFileSync(`${main}/jobs.txt`, "static linux pass\n");
  writeFileSync(`${main}/scripts/ci/check.sh`, checkStub);
  await git(main, "add", ".");
  await git(main, "commit", "-q", "-m", "first");
  await git(main, "push", "-q", "origin", "main");
  await git(dir, "clone", "-q", "--template=", `${dir}/origin.git`, `${home}/wave-gate`);
});

const setup = async ({ withCheck = true, cloned = true } = {}) => {
  const dir = await fresh();
  const main = `${dir}/main`;
  const home = `${dir}/home`;
  const advancer = `${dir}/advancer`;
  await git(dir, "clone", "-q", "--template=", `${dir}/origin.git`, advancer);
  // A branch made after this carries the deletion.
  if (!withCheck) rmSync(`${main}/scripts/ci/check.sh`);
  if (!cloned) rmSync(`${home}/wave-gate`, { recursive: true, force: true });
  const env = {
    ...process.env,
    ...gitEnv,
    SHARD: "",
    PATH: `${dir}/bin${pathSeparator}${process.env.PATH}`,
    WAVE_TEST_CHECKS: `${dir}/checks-calls`,
    WAVE_TEST_LOCK: `${dir}/lock-calls`,
    WAVE_TEST_ENV: `${dir}/env-calls`,
    WAVE_TEST_INPUTS: `${dir}/inputs-calls`,
    WAVE_TEST_MAIN_CHECKOUT: slash(advancer),
    WAVE_TEST_ADVANCE_MAIN_AT: "",
    // Windows' tools for the desktop legs, and what Visual Studio says it has.
    LOCALAPPDATA: `${dir}/local`,
    WAVE_GATE_VSWHERE: `${dir}/bin/vswhere.exe`,
    WAVE_TEST_TOOLCHAINS: "stable-x86_64-pc-windows-msvc",
    WAVE_TEST_VS: "",
    JAVA_HOME: "",
    // Inside WSL the gate names logs by their wsl.localhost path; here they are plain files.
    WSL_DISTRO_NAME: "",
  };

  /** Commits the files on origin's main, leaving the checkout where it was. */
  const onMain = async (edits: Record<string, string>) => {
    const current = await git(main, "branch", "--show-current");
    await git(main, "switch", "-q", "--detach", "origin/main");
    for (const [path, text] of Object.entries(edits)) writeFileSync(`${main}/${path}`, text);
    await git(main, "commit", "-q", "-am", "main moves on");
    await git(main, "push", "-q", "origin", "HEAD:main");
    await git(main, "fetch", "-q", "origin");
    if (current) await git(main, "switch", "-q", current);
  };
  /** Makes and pushes a branch off origin/main with the files, and leaves it checked out. */
  const branch = async (name: string, edits: Record<string, string>) => {
    await git(main, "switch", "-q", "-c", name, "origin/main");
    for (const [path, text] of Object.entries(edits)) writeFileSync(`${main}/${path}`, text);
    await git(main, "add", ".");
    await git(main, "commit", "-q", "-m", name);
    await git(main, "push", "-q", "origin", name);
  };
  const gate = (...args: string[]) => exec("bash", [gateScript, ...args], { cwd: main, env });
  const gateWith = (extra: Record<string, string>, ...args: string[]) =>
    exec("bash", [gateScript, ...args], { cwd: main, env: { ...env, ...extra } });
  const lines = (log: (typeof logs)[number]) =>
    readFileSync(`${dir}/${log}-calls`, "utf8").split("\n").filter(Boolean);
  return { dir, main, home, onMain, branch, gate, gateWith, lines };
};

describe("gate.sh", { concurrency: true }, () => {
  describe("<branch>", () => {
    it("requires fresh evidence after the candidate tree changes", async () => {
      const { main, home, branch, gate } = await setup();
      mkdirSync(`${main}/apps/mobile/src`, { recursive: true });
      const run = readFileSync(new URL("check.sh", import.meta.url), "utf8");
      // Run the real selector on both simulated platforms. The expensive steps are no-ops.
      script(
        `${main}/scripts/ci/step.sh`,
        `#!/bin/sh
case "$1" in
  "Build the audio addon") mkdir -p apps/desktop/native; : > apps/desktop/native/wave-audio.node; : > apps/desktop/native/wave-media.node ;;
  "Build the JVM") mkdir -p apps/desktop/jvm/runtime/bin apps/desktop/jvm/runtime/lib; : > apps/desktop/jvm/wave-kotlin.jar; : > apps/desktop/jvm/runtime/bin/java; : > apps/desktop/jvm/runtime/lib/modules ;;
esac
exit 0
`,
      );
      await branch("fix/1-phone", {
        ".gitignore": [
          "node_modules",
          "/apps/desktop/native/wave-audio.node",
          "/apps/desktop/native/wave-media.node",
          "/apps/desktop/jvm/wave-kotlin.jar",
          "/apps/desktop/jvm/runtime/",
          "",
        ].join("\n"),
        "scripts/ci/changes.ts": readFileSync(new URL("changes.ts", import.meta.url), "utf8"),
        "scripts/ci/gate-reuse.ts": readFileSync(new URL("gate-reuse.ts", import.meta.url), "utf8"),
        "scripts/ci/check.sh": `#!/bin/bash
unset GITHUB_ACTIONS GITHUB_EVENT_NAME CI_STEP_TIMES BASE_REF RUNNER_TEMP BUILT_APK
CHECK_OS="\${WAVE_TEST_OS:-windows}"
if [ "$CHECK_OS" = linux ]; then unset ANDROID_HOME ANDROID_SDK_ROOT; fi
node() { "${slash(process.execPath)}" "$@"; }
${run}`,
        "apps/mobile/src/Player.tsx": "first",
      });
      const first = await gate("fix/1-phone");
      assert.equal(first.status, 0, first.stdout + first.stderr);
      assert.match(first.stdout, /^pass +windows +desktop-build$/m);
      assert.match(first.stdout, /^pass +windows +native-tests$/m);
      assert.equal(
        existsSync(`${home}/.wave-gate/proofs/linux-phone`),
        false,
        "skipped native suite",
      );
      writeFileSync(`${main}/apps/mobile/src/Player.tsx`, "second");
      await git(main, "commit", "-qam", "more phone changes");
      await git(main, "push", "-q", "origin", "fix/1-phone");
      const next = await gate("fix/1-phone");
      assert.equal(next.status, 0, next.stdout + next.stderr);
      assert.match(next.stdout, /^pass +linux +desktop-app$/m);
      assert.match(next.stdout, /^pass +linux +desktop-build$/m);
      assert.match(next.stdout, /^pass +linux +desktop-checks$/m);
      assert.match(next.stdout, /^pass +windows +desktop-build$/m);
      assert.match(next.stdout, /^pass +linux +android-bundle$/m);
      assert.match(next.stdout, /^pass +linux +tests$/m);
    });

    it("rechecks the same branch when main advances under its recent result", async () => {
      const { branch, gate, onMain, lines } = await setup();
      await branch("feat/1-x", { "b.txt": "new" });
      assert.equal((await gate("feat/1-x")).status, 0);
      assert.equal((await gate("feat/1-x")).status, 0);
      await onMain({ "jobs.txt": "static linux fail\n" });
      const changed = await gate("feat/1-x");
      assert.equal(changed.status, 1, changed.stdout + changed.stderr);
      assert.deepEqual(lines("checks"), [
        "linux all --full",
        "linux all --full",
        "linux all --full",
      ]);
    });

    it("rejects main advancing after Linux or Windows checks", async () => {
      for (const stage of ["linux", "windows"]) {
        const { main, branch, gateWith, lines } = await setup();
        await branch(`feat/1-${stage}`, {
          "b.txt": "new",
          "jobs.txt": stage === "linux" ? "static linux pass\n" : "desktop-checks windows pass\n",
        });
        const result = await gateWith({ WAVE_TEST_ADVANCE_MAIN_AT: stage }, `feat/1-${stage}`);
        assert.equal(result.status, 4, result.stdout + result.stderr);
        assert.match(
          result.stderr,
          new RegExp(
            `candidate or main changed during ${stage === "linux" ? "Linux" : "Windows"} checks`,
          ),
        );
        assert.equal(
          lines("checks").some((line) => line.startsWith("windows ")),
          stage === "windows",
        );
        assert.equal(
          await git(main, "status", "--porcelain"),
          "",
          "EXIT trap aborts any staged merge",
        );
      }
    });

    it("merges the branch with the newest origin/main in the WSL clone, installs, and passes", async () => {
      const { main, home, onMain, branch, gate, lines } = await setup();
      await branch("feat/1-x", {
        "jobs.txt": "static linux pass\ndesktop-checks both pass\n",
        "scripts/ci/gate-before-merge.ts": readFileSync(
          new URL("gate-before-merge.ts", import.meta.url),
          "utf8",
        ),
      });
      await onMain({ "a.txt": "b\n", "pnpm-lock.yaml": "lockfileVersion: 2\n" });

      const { status, stdout, stderr } = await gate("feat/1-x");
      assert.equal(status, 0, stdout + stderr);
      assert.match(stdout, /^tree [a-f\d]{40}$/m);
      assert.match(stdout, /^pass +linux +static$/m);
      assert.match(stdout, /^pass +linux +desktop-checks$/m);
      assert.match(stdout, /^pass +windows +desktop-checks$/m);
      assert.doesNotMatch(stdout, /FAIL/);

      const clone = `${home}/wave-gate`;
      const parents = (await git(clone, "log", "-1", "--format=%P")).split(" ");
      assert.deepEqual(parents, [
        await git(main, "rev-parse", "feat/1-x"),
        await git(main, "rev-parse", "origin/main"),
      ]);
      assert.equal(readFileSync(`${clone}/a.txt`, "utf8").replace("\r", ""), "b\n");
      assert.deepEqual(
        lines("pnpm").map((line) => line.replaceAll("\r", "")),
        [
          "wave-gate install --frozen-lockfile",
          "main install --frozen-lockfile lockfileVersion: 2|",
        ],
      );
      assert.deepEqual(
        lines("inputs").map((line) => line.replaceAll("\r", "")),
        ["a=b lock=lockfileVersion: 2|"],
      );
      assert.ok(existsSync(`${main}/.git/wave-gate-proofs/local-merge/feat_1-x.json`));
      const beforeMerge = await exec(
        process.execPath,
        [`${main}/scripts/ci/gate-before-merge.ts`, "feat/1-x"],
        { cwd: main, env: { ...process.env, ...gitEnv } },
      );
      assert.equal(beforeMerge.status, 0, beforeMerge.stdout + beforeMerge.stderr);
      assert.match(beforeMerge.stdout, /passed at/);
      assert.deepEqual(lines("checks"), ["linux all --full", "windows desktop-checks --full"]);
      // The JDK and Rust toolchain scripts/gate.sh setup-windows installs.
      assert.deepEqual(
        lines("env").map((line) => line.replace(/JAVA_HOME=\S*(?=\/local\/)/, "JAVA_HOME=…")),
        ["JAVA_HOME=…/local/wave-gate/jdk-21 RUSTUP_TOOLCHAIN=stable-x86_64-pc-windows-msvc"],
      );
      // The commit the lane checked, so WSL gates that one even if the branch moves meanwhile.
      const sha = await git(main, "rev-parse", "feat/1-x");
      const base = await git(main, "rev-parse", "origin/main");
      assert.deepEqual(lines("wsl"), [
        `MSYS_NO_PATHCONV=1 -d Ubuntu --exec bash -s -- --in-wsl run feat/1-x ${sha}   ${base} 1`,
      ]);
      assert.match(stdout, /^tree [a-f\d]{40}$/m);
    });

    it("names each failing job, Linux and Windows, with its log and last lines", async () => {
      const { main, branch, gate, lines } = await setup();
      await branch("feat/1-x", {
        "jobs.txt": "static linux pass\ntests linux fail\nsmoke windows fail\n",
      });

      const { status, stdout } = await gate("feat/1-x");
      assert.equal(status, 1, stdout);
      assert.match(stdout, /^pass +linux +static$/m);
      const tests = stdout.match(/^FAIL +linux +tests +log: (\S+)$/m)?.[1];
      const smoke = stdout.match(/^FAIL +windows +smoke +log: (\S+)$/m)?.[1];
      assert.ok(tests && smoke, stdout);
      assert.match(stdout, /^ +tests broke here$/m);
      assert.match(stdout, /^ +smoke broke here$/m);
      const testsLog = readFileSync(tests, "utf8");
      assert.match(testsLog, /tests broke here/);
      assert.doesNotMatch(testsLog, /static output line/);
      assert.match(readFileSync(smoke, "utf8"), /smoke broke here/);
      assert.equal(await git(main, "status", "--porcelain"), "", "EXIT cleanup aborts the merge");
      assert.ok(lines("pnpm").some((line) => line.startsWith("main install --frozen-lockfile")));
      assert.equal(
        existsSync(`${main}/.git/wave-gate-proofs/local-merge/feat_1-x.json`),
        false,
        "a failed Windows gate cannot leave a passing proof",
      );
    });

    it("removes an earlier passing proof when the same candidate fails a rerun", async () => {
      const { main, branch, gate, gateWith } = await setup();
      await branch("feat/1-x", { "jobs.txt": "static linux pass\ndesktop-checks both pass\n" });
      const proof = `${main}/.git/wave-gate-proofs/local-merge/feat_1-x.json`;
      const first = await gate("feat/1-x");
      assert.equal(first.status, 0, first.stdout + first.stderr);
      assert.ok(existsSync(proof));

      const failed = await gateWith({ WAVE_TEST_PNPM_FAIL: "1" }, "feat/1-x", "--again");
      assert.equal(failed.status, 1, failed.stdout + failed.stderr);
      assert.match(failed.stdout, /pnpm install --frozen-lockfile on the merged tree/);
      assert.equal(existsSync(proof), false, "a failed forced rerun invalidates the earlier proof");
      assert.equal(
        await git(main, "status", "--porcelain"),
        "",
        "EXIT trap cleans the failed rerun",
      );
    });

    it("runs on Windows only CI's Windows legs and what WSL skipped, not what WSL checked", async () => {
      const { branch, gate, lines } = await setup();
      await branch("feat/1-x", {
        "jobs.txt": [
          "static both pass",
          "tests both pass",
          "native-tests windows pass",
          "desktop-checks both pass",
          "desktop-build both pass",
          "desktop-app both pass",
          "android-apk release pass",
          "",
        ].join("\n"),
      });

      const { status, stdout } = await gate("feat/1-x");
      assert.equal(status, 0, stdout);
      assert.deepEqual(lines("checks"), [
        "linux all --full",
        "windows native-tests desktop-checks desktop-build --full",
      ]);
      assert.match(stdout, /^pass +windows +native-tests$/m);
      assert.doesNotMatch(stdout, /^pass +windows +(static|tests)$/m);
      // A job only a release run has the input for is skipped by design, in one line.
      assert.deepEqual(
        stdout.split("\n").filter((line) => /android-apk/.test(line)),
        ["skip  linux    android-apk  by design: only release runs have what it checks"],
      );
      // One that opens windows and plays sound runs in WSL only, also in one line.
      assert.match(stdout, /^pass +linux +desktop-app$/m);
      assert.deepEqual(
        stdout.split("\n").filter((line) => /windows +desktop-app/.test(line)),
        [
          "skip  windows  desktop-app  by design: it opens windows and plays sound; CI's runner checks it",
        ],
      );
      assert.doesNotMatch(stdout, /FAIL/);
    });

    it("fails a job that neither Linux nor Windows ran", async () => {
      const { branch, gate, lines } = await setup();
      await branch("feat/1-x", { "jobs.txt": "static linux pass\nbundle android pass\n" });

      const { status, stdout } = await gate("feat/1-x");
      assert.equal(status, 1, stdout);
      assert.match(
        stdout,
        /^FAIL +bundle +skipped on Linux \(needs android\); Windows can't run it$/m,
      );
      assert.deepEqual(lines("checks"), ["linux all --full"]);
    });

    it("stops on a conflict with origin/main, names the files and runs no check", async () => {
      const { home, onMain, branch, gate, lines } = await setup();
      await branch("feat/1-x", { "a.txt": "x\n" });
      await onMain({ "a.txt": "y\n" });

      const { status, stdout, stderr } = await gate("feat/1-x");
      assert.equal(status, 2, stdout + stderr);
      assert.match(stdout + stderr, /a\.txt/);
      assert.deepEqual(lines("checks"), []);
      assert.deepEqual(lines("pnpm"), []);
      assert.equal(await git(`${home}/wave-gate`, "status", "--porcelain"), "");
    });

    it("fails with one line when check.sh is missing", async () => {
      const { branch, gate, lines } = await setup({ withCheck: false });
      await branch("feat/1-x", { "a.txt": "x\n" });

      const { status, stdout, stderr } = await gate("feat/1-x");
      assert.equal(status, 1);
      assert.equal(stdout, "");
      assert.equal(stderr.trim().split("\n").length, 1);
      assert.match(stderr, /scripts\/ci\/check\.sh is missing/);
      assert.deepEqual(lines("wsl"), []);
    });

    it("asks for a lane when no checkout has the branch", async () => {
      const { main, branch, gate, lines } = await setup();
      await branch("feat/1-x", { "a.txt": "x\n" });
      await git(main, "switch", "-q", "--detach");

      const { status, stderr } = await gate("feat/1-x");
      assert.equal(status, 64);
      assert.match(stderr, /scripts\/lane\.sh take feat\/1-x/);
      assert.deepEqual(lines("wsl"), []);
    });

    it("asks for setup when the WSL clone isn't there", async () => {
      const { branch, gate } = await setup({ cloned: false });
      await branch("feat/1-x", { "a.txt": "x\n" });

      const { status, stderr } = await gate("feat/1-x");
      assert.equal(status, 1);
      assert.match(stderr, /scripts\/gate\.sh setup/);
    });

    it(
      "runs one gate at a time: a second caller waits for the first",
      { skip: !hasFlock && "needs flock" },
      async () => {
        const { main, branch, gate, lines } = await setup();
        await branch("feat/1-x", { slow: "" });
        await branch("feat/2-y", { slow: "", "b.txt": "b\n" });
        await git(main, "worktree", "add", "-q", `${main}-lane2`, "feat/1-x");

        const results = await Promise.all([gate("feat/1-x"), gate("feat/2-y")]);
        assert.deepEqual(
          results.map((result) => result.status),
          [0, 0],
        );
        assert.deepEqual(lines("lock"), ["start", "end", "start", "end"]);
      },
    );

    it(
      "doesn't wait for a process a job left running after its gate exited",
      { skip: !hasFlock && "needs flock" },
      async () => {
        const { branch, gate } = await setup();
        await branch("feat/1-x", { leftover: "" });

        const first = await gate("feat/1-x");
        assert.equal(first.status, 0, first.stdout + first.stderr);
        const started = Date.now();
        const second = await gate("feat/1-x", "--again");
        assert.equal(second.status, 0, second.stdout + second.stderr);
        assert.doesNotMatch(second.stderr, /waiting/u);
        assert.ok(Date.now() - started < 20_000);
      },
    );

    it(
      "a second gate of the same commit waits for the first's result instead of running again",
      { skip: !hasFlock && "needs flock" },
      async () => {
        const { branch, gate, lines } = await setup();
        await branch("feat/1-x", { slow: "" });

        const [first, second] = await Promise.all([gate("feat/1-x"), gate("feat/1-x")]);
        assert.equal(first.status, 0, first.stdout + first.stderr);
        assert.equal(second.status, 0, second.stdout + second.stderr);
        assert.match(first.stderr + second.stderr, /already queued or running/);
        assert.deepEqual(lines("lock"), ["start", "end"]);
      },
    );

    it("shows a gated commit's result again without running it, and --again runs it anew", async () => {
      const { main, home, branch, gate, lines } = await setup();
      await branch("feat/1-x", { "jobs.txt": "static linux pass\ntests linux fail\n" });

      const first = await gate("feat/1-x");
      assert.equal(first.status, 1, first.stdout + first.stderr);
      const again = await gate("feat/1-x");
      assert.equal(again.status, 1, again.stdout + again.stderr);
      assert.match(again.stderr, /retrying failed or incomplete units from the prior attempt/);
      assert.match(again.stdout, /^pass +linux +static$/m);
      const log = again.stdout.match(/^FAIL +linux +tests +log: (\S+)$/m)?.[1];
      assert.ok(log && existsSync(log), again.stdout);
      const sha = await git(main, "rev-parse", "feat/1-x");
      assert.equal(readdirSync(`${home}/.wave-gate/runs/${sha}/attempts`).length, 2);
      assert.deepEqual(lines("checks"), ["linux all --full", "linux all --full"]);

      const anew = await gate("feat/1-x", "--again");
      assert.equal(anew.status, 1, anew.stdout + anew.stderr);
      assert.deepEqual(lines("checks"), [
        "linux all --full",
        "linux all --full",
        "linux all --full",
      ]);
    });

    it("waits its turn behind an earlier gate, and runs nothing if the branch moved meanwhile", async () => {
      const { dir, main, home, branch, gate, lines } = await setup();
      await branch("feat/1-x", { "a.txt": "x\n" });
      // An earlier gate's ticket, held by a process that runs until it is killed.
      const earlier = spawn(fixtureShell(), ["-c", `echo $$ > "${dir}/earlier"; sleep 60; :`], {
        stdio: "ignore",
        windowsHide: true,
      });
      const queue = `${home}/.wave-gate/queue`;
      try {
        while (!existsSync(`${dir}/earlier`) || !readFileSync(`${dir}/earlier`, "utf8").trim())
          await new Promise((done) => setTimeout(done, 50));
        mkdirSync(queue, { recursive: true });
        writeFileSync(
          `${queue}/0000000000000000001.${readFileSync(`${dir}/earlier`, "utf8").trim()}`,
          "",
        );

        const waiting = gate("feat/1-x");
        while (readdirSync(queue).length < 2) await new Promise((done) => setTimeout(done, 50));
        writeFileSync(`${main}/a.txt`, "z\n");
        await git(main, "commit", "-q", "-am", "moves on");
        await git(main, "push", "-q", "origin", "feat/1-x");
        earlier.kill();

        const { status, stdout, stderr } = await waiting;
        assert.equal(status, 4, stdout + stderr);
        assert.match(stderr, /waiting in WSL behind 1 gate/);
        assert.match(stderr, /feat\/1-x moved to \w+ while this gate of \w+ waited; nothing ran/);
        assert.deepEqual(lines("checks"), []);
        assert.deepEqual(readdirSync(queue), []);
      } finally {
        earlier.kill();
      }
    });

    it("refuses an option it doesn't know", async () => {
      const { branch, gate, lines } = await setup();
      await branch("feat/1-x", { "a.txt": "x\n" });
      const { status, stderr } = await gate("feat/1-x", "--fresh");
      assert.equal(status, 64);
      assert.match(stderr, /unknown option --fresh/);
      assert.deepEqual(lines("wsl"), []);
    });
  });

  describe("setup", () => {
    it("clones once into ~/wave-gate and installs, apt as WSL's root when sudo needs a password", async () => {
      const { home, gate, lines } = await setup({ cloned: false });

      const first = await gate("setup");
      assert.equal(first.status, 0, first.stdout + first.stderr);
      assert.ok(lines("wsl").some((line) => / -u root --exec env .*apt-get install /.test(line)));
      const apt = lines("apt").find((line) => line.startsWith("install "));
      assert.ok(apt, lines("apt").join("\n"));
      // The Linux jobs' own packages, then the ones Playwright's install-deps names.
      for (const name of [
        "libasound2-dev",
        "libdbus-1-dev",
        "libfuse2t64",
        "playerctl",
        "xvfb",
        "zip",
      ])
        assert.match(apt, new RegExp(` ${name}( |$)`));
      for (const name of ["libnss3", "libgbm1"]) assert.match(apt, new RegExp(` ${name}( |$)`));
      assert.ok(existsSync(`${home}/wave-gate/.git`));
      assert.ok(lines("sdkmanager").some((line) => /--licenses/.test(line)));
      assert.ok(lines("pnpm").includes("wave-gate install --frozen-lockfile"));
      assert.ok(
        lines("pnpm").some((line) => /playwright install --only-shell chromium/.test(line)),
      );

      writeFileSync(`${home}/wave-gate/.git/kept`, "");
      const second = await gate("setup");
      assert.equal(second.status, 0, second.stdout + second.stderr);
      assert.ok(existsSync(`${home}/wave-gate/.git/kept`));
    });

    it("setup-windows installs Rust's MSVC toolchain and gives the owner the build tools command", async () => {
      const { gate, gateWith, lines } = await setup();
      const missing = await gate("setup-windows");
      assert.equal(missing.status, 1, missing.stdout + missing.stderr);
      assert.match(
        missing.stdout,
        /^ +winget install --id Microsoft\.VisualStudio\.2022\.BuildTools .*VCTools/m,
      );
      assert.ok(
        lines("rustup").includes(
          "toolchain install stable-x86_64-pc-windows-msvc --profile minimal --no-self-update",
        ),
      );
      assert.deepEqual(lines("wsl"), []);

      const ready = await gateWith({ WAVE_TEST_VS: "C:/BuildTools" }, "setup-windows");
      assert.equal(ready.status, 0, ready.stdout + ready.stderr);
      assert.match(ready.stdout, /Windows setup done/);
    });

    it("installs the packages itself when sudo needs no password", async () => {
      const { gateWith, lines } = await setup({ cloned: false });
      const result = await gateWith({ WAVE_TEST_SUDO: "1" }, "setup");
      assert.equal(result.status, 0, result.stdout + result.stderr);
      assert.ok(lines("sudo").some((line) => /apt-get install .* libasound2-dev/.test(line)));
    });
  });
});
