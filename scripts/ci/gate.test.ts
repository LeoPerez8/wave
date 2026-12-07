// gate.sh: runs CI's Linux jobs in a WSL clone and the Windows jobs in the branch's lane. Runs it
// against a temporary repository with its own origin, a `wsl.exe` that runs its command here with
// a temporary home, a `check.sh` stub whose jobs come from the tree's jobs.txt, and a `pnpm` that
// records its calls instead of installing.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const gateScript = fileURLToPath(new URL("../gate.sh", import.meta.url)).replaceAll("\\", "/");
const slash = (path: string) => path.replaceAll("\\", "/");
const hasFlock = spawnSync("flock", ["-V"], { windowsHide: true }).status === 0;
const nodeMajor = process.versions.node.split(".")[0];

const gitEnv = {
  GIT_AUTHOR_NAME: "t",
  GIT_AUTHOR_EMAIL: "t@t",
  GIT_COMMITTER_NAME: "t",
  GIT_COMMITTER_EMAIL: "t@t",
};

const git = (cwd: string, ...args: string[]) => {
  const result = spawnSync("git", ["-c", "core.hooksPath=", ...args], {
    cwd,
    encoding: "utf8",
    windowsHide: true,
    env: { ...process.env, ...gitEnv },
  });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
};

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
if [ -e slow ] && [ "$os" = linux ]; then echo "start" >> "$WAVE_TEST_LOCK"; sleep 0.2; echo "end" >> "$WAVE_TEST_LOCK"; fi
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

// Every test starts from a copy of one repository, WSL home and stubs made once, at the same path,
// so the paths git keeps stay right and no test pays for its own init, clones and push.
const base = slash(realpathSync.native(mkdtempSync(join(tmpdir(), "wave-gate-"))));
const dir = `${base}/repo`;
const snapshot = `${base}/snapshot`;
const origin = `${dir}/origin.git`;
const main = `${dir}/main`;
const home = `${dir}/home`;
const bin = `${dir}/bin`;
const tools = `${home}/.wave-gate/node/bin`;
const files = {
  wsl: `${dir}/wsl-calls`,
  pnpm: `${dir}/pnpm-calls`,
  checks: `${dir}/check-calls`,
  lock: `${dir}/lock-events`,
  sudo: `${dir}/sudo-calls`,
};
const env = {
  ...process.env,
  ...gitEnv,
  PATH: `${bin}${process.platform === "win32" ? ";" : ":"}${process.env.PATH}`,
  WAVE_TEST_CHECKS: files.checks,
  WAVE_TEST_LOCK: files.lock,
  // Inside WSL the gate names logs by their wsl.localhost path; here they are plain files.
  WSL_DISTRO_NAME: "",
};
after(() => rmSync(base, { recursive: true, force: true }));

const build = () => {
  mkdirSync(bin, { recursive: true });
  mkdirSync(tools, { recursive: true });
  for (const file of Object.values(files)) writeFileSync(file, "");

  script(
    `${bin}/wsl.exe`,
    `#!/bin/sh
echo "MSYS_NO_PATHCONV=$MSYS_NO_PATHCONV $*" >> "${files.wsl}"
while [ "$1" != "--exec" ]; do shift; done
shift
unset MSYS_NO_PATHCONV
HOME="$(cygpath -u "${home}" 2>/dev/null || echo "${home}")" WAVE_TEST_OS=linux exec "$@"
`,
  );
  if (!hasFlock) script(`${bin}/flock`, "#!/bin/sh\nexit 0\n");
  script(
    `${tools}/pnpm`,
    `#!/bin/sh
[ "$1" = --version ] && { echo 10.28.0; exit 0; }
echo "$(basename "$PWD") $*" >> "${files.pnpm}"
case "$*" in *install-deps*) echo 'sudo -- sh -c "apt-get update&& apt-get install -y --no-install-recommends libnss3 libgbm1"' ;; esac
exit 0
`,
  );
  script(`${tools}/node`, `#!/bin/sh\necho v${nodeMajor}.9.9\n`);
  mkdirSync(`${home}/.wave-gate/jdk/bin`, { recursive: true });
  script(`${home}/.wave-gate/jdk/bin/java`, "#!/bin/sh\nexit 0\n");
  script(`${bin}/rustup`, "#!/bin/sh\nexit 0\n");
  script(`${bin}/sudo`, `#!/bin/sh\necho "$*" >> "${files.sudo}"\n[ -n "$WAVE_TEST_SUDO" ]\n`);
  script(`${bin}/dpkg-query`, "#!/bin/sh\nexit 1\n");
  script(`${bin}/apt-cache`, "#!/bin/sh\nexit 0\n");

  git(dir, "init", "-q", "--bare", "-b", "main", origin);
  git(dir, "clone", "-q", origin, main);
  mkdirSync(`${main}/scripts/ci`, { recursive: true });
  writeFileSync(`${main}/.node-version`, `${nodeMajor}\n`);
  writeFileSync(`${main}/package.json`, '{ "packageManager": "pnpm@10.28.0" }\n');
  writeFileSync(`${main}/pnpm-lock.yaml`, "lockfileVersion: 1\n");
  writeFileSync(`${main}/.gitignore`, "node_modules\n");
  writeFileSync(`${main}/a.txt`, "a\n");
  writeFileSync(`${main}/jobs.txt`, "static linux pass\n");
  writeFileSync(`${main}/scripts/ci/check.sh`, checkStub);
  git(main, "add", ".");
  git(main, "commit", "-q", "-m", "first");
  git(main, "push", "-q", "origin", "main");
  git(dir, "clone", "-q", origin, `${home}/wave-gate`);
  cpSync(dir, snapshot, { recursive: true });
};

/** Commits the files on origin's main, leaving the checkout where it was. */
const onMain = (edits: Record<string, string>) => {
  const branch = git(main, "branch", "--show-current");
  git(main, "switch", "-q", "--detach", "origin/main");
  for (const [path, text] of Object.entries(edits)) writeFileSync(`${main}/${path}`, text);
  git(main, "commit", "-q", "-am", "main moves on");
  git(main, "push", "-q", "origin", "HEAD:main");
  git(main, "fetch", "-q", "origin");
  if (branch) git(main, "switch", "-q", branch);
};
/** Makes and pushes a branch off origin/main with the files, and leaves it checked out. */
const branch = (name: string, edits: Record<string, string>) => {
  git(main, "switch", "-q", "-c", name, "origin/main");
  for (const [path, text] of Object.entries(edits)) writeFileSync(`${main}/${path}`, text);
  git(main, "add", ".");
  git(main, "commit", "-q", "-m", name);
  git(main, "push", "-q", "origin", name);
};
const gate = (...args: string[]) => {
  const result = spawnSync("bash", [gateScript, ...args], {
    cwd: main,
    encoding: "utf8",
    windowsHide: true,
    env,
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
};
const gateAsync = (...args: string[]) =>
  new Promise<number | null>((resolve) => {
    const child = spawn("bash", [gateScript, ...args], {
      cwd: main,
      windowsHide: true,
      env,
      stdio: "ignore",
    });
    child.on("exit", (code) => resolve(code));
  });
const lines = (file: keyof typeof files) =>
  readFileSync(files[file], "utf8").split("\n").filter(Boolean);

/** A checkout cloned from its own origin, a WSL home with the gate's clone and tools, and stubs. */
const setup = ({ withCheck = true, cloned = true } = {}) => {
  if (existsSync(snapshot)) {
    rmSync(dir, { recursive: true, force: true });
    cpSync(snapshot, dir, { recursive: true });
  } else build();
  // A branch made after this carries the deletion.
  if (!withCheck) rmSync(`${main}/scripts/ci/check.sh`);
  if (!cloned) rmSync(`${home}/wave-gate`, { recursive: true, force: true });
};

describe("gate.sh <branch>", () => {
  it("merges the branch with the newest origin/main in the WSL clone, installs, and passes", () => {
    setup();
    branch("feat/1-x", { "jobs.txt": "static linux pass\ndesktop-app both pass\n" });
    onMain({ "a.txt": "b\n" });

    const { status, stdout, stderr } = gate("feat/1-x");
    assert.equal(status, 0, stdout + stderr);
    assert.match(stdout, /^pass +linux +static$/m);
    assert.match(stdout, /^pass +linux +desktop-app$/m);
    assert.match(stdout, /^pass +windows +desktop-app$/m);
    assert.doesNotMatch(stdout, /FAIL/);

    const clone = `${home}/wave-gate`;
    const parents = git(clone, "log", "-1", "--format=%P").split(" ");
    assert.deepEqual(parents, [
      git(main, "rev-parse", "feat/1-x"),
      git(main, "rev-parse", "origin/main"),
    ]);
    assert.equal(readFileSync(`${clone}/a.txt`, "utf8").replace("\r", ""), "b\n");
    assert.deepEqual(lines("pnpm"), ["wave-gate install --frozen-lockfile"]);
    assert.deepEqual(lines("checks"), ["linux all --full", "windows desktop-app --full"]);
    assert.deepEqual(lines("wsl"), [
      "MSYS_NO_PATHCONV=1 -d Ubuntu --exec bash -s -- --in-wsl run feat/1-x",
    ]);
  });

  it("names each failing job, Linux and Windows, with its log and last lines", () => {
    setup();
    branch("feat/1-x", {
      "jobs.txt": "static linux pass\ntests linux fail\nsmoke windows fail\n",
    });

    const { status, stdout } = gate("feat/1-x");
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
  });

  it("runs on Windows only CI's Windows legs and what WSL skipped, not what WSL checked", () => {
    setup();
    branch("feat/1-x", {
      "jobs.txt": [
        "static both pass",
        "tests both pass",
        "native-tests windows pass",
        "desktop-checks both pass",
        "desktop-build both pass",
        "android-apk release pass",
        "",
      ].join("\n"),
    });

    const { status, stdout } = gate("feat/1-x");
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
    assert.doesNotMatch(stdout, /FAIL/);
  });

  it("fails a job that neither Linux nor Windows ran", () => {
    setup();
    branch("feat/1-x", { "jobs.txt": "static linux pass\nbundle android pass\n" });

    const { status, stdout } = gate("feat/1-x");
    assert.equal(status, 1, stdout);
    assert.match(
      stdout,
      /^FAIL +bundle +skipped on Linux \(needs android\); Windows can't run it$/m,
    );
    assert.deepEqual(lines("checks"), ["linux all --full"]);
  });

  it("stops on a conflict with origin/main, names the files and runs no check", () => {
    setup();
    branch("feat/1-x", { "a.txt": "x\n" });
    onMain({ "a.txt": "y\n" });

    const { status, stdout, stderr } = gate("feat/1-x");
    assert.equal(status, 2, stdout + stderr);
    assert.match(stdout + stderr, /a\.txt/);
    assert.deepEqual(lines("checks"), []);
    assert.deepEqual(lines("pnpm"), []);
    assert.equal(git(`${home}/wave-gate`, "status", "--porcelain"), "");
  });

  it("fails with one line when check.sh is missing", () => {
    setup({ withCheck: false });
    branch("feat/1-x", { "a.txt": "x\n" });

    const { status, stdout, stderr } = gate("feat/1-x");
    assert.equal(status, 1);
    assert.equal(stdout, "");
    assert.equal(stderr.trim().split("\n").length, 1);
    assert.match(stderr, /scripts\/ci\/check\.sh is missing/);
    assert.deepEqual(lines("wsl"), []);
  });

  it("asks for a lane when no checkout has the branch", () => {
    setup();
    branch("feat/1-x", { "a.txt": "x\n" });
    git(main, "switch", "-q", "--detach");

    const { status, stderr } = gate("feat/1-x");
    assert.equal(status, 64);
    assert.match(stderr, /scripts\/lane\.sh take feat\/1-x/);
    assert.deepEqual(lines("wsl"), []);
  });

  it("asks for setup when the WSL clone isn't there", () => {
    setup({ cloned: false });
    branch("feat/1-x", { "a.txt": "x\n" });

    const { status, stderr } = gate("feat/1-x");
    assert.equal(status, 1);
    assert.match(stderr, /scripts\/gate\.sh setup/);
  });

  it(
    "runs one gate at a time: a second caller waits for the first",
    {
      skip: !hasFlock && "needs flock",
    },
    async () => {
      setup();
      branch("feat/1-x", { slow: "" });

      const codes = await Promise.all([gateAsync("feat/1-x"), gateAsync("feat/1-x")]);
      assert.deepEqual(codes, [0, 0]);
      assert.deepEqual(lines("lock"), ["start", "end", "start", "end"]);
    },
  );
});

describe("gate.sh setup", () => {
  it("clones once into ~/wave-gate, installs, and gives the owner the apt command it can't run", () => {
    setup({ cloned: false });

    const first = gate("setup");
    assert.equal(first.status, 1, first.stdout + first.stderr);
    const apt = (first.stdout + first.stderr).match(/^ *(sudo apt-get .*)$/m)?.[1];
    assert.ok(apt, first.stdout + first.stderr);
    // The Linux jobs' own packages, then the ones Playwright's install-deps names.
    for (const name of ["libasound2-dev", "libdbus-1-dev", "libfuse2t64", "playerctl", "xvfb"])
      assert.match(apt, new RegExp(` ${name}( |$)`));
    for (const name of ["libnss3", "libgbm1"]) assert.match(apt, new RegExp(` ${name}( |$)`));
    assert.ok(existsSync(`${home}/wave-gate/.git`));
    assert.ok(lines("pnpm").includes("wave-gate install --frozen-lockfile"));
    assert.ok(lines("pnpm").some((line) => /playwright install --only-shell chromium/.test(line)));

    writeFileSync(`${home}/wave-gate/.git/kept`, "");
    const second = gate("setup");
    assert.equal(second.status, 1, second.stdout + second.stderr);
    assert.ok(existsSync(`${home}/wave-gate/.git/kept`));
  });

  it("installs the packages itself when sudo needs no password", () => {
    setup({ cloned: false });
    const result = spawnSync("bash", [gateScript, "setup"], {
      cwd: main,
      encoding: "utf8",
      windowsHide: true,
      env: { ...env, WAVE_TEST_SUDO: "1" },
    });
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.ok(lines("sudo").some((line) => /apt-get install .* libasound2-dev/.test(line)));
  });
});
