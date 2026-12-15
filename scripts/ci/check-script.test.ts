// scripts/ci/check.sh holds every check CI runs, so a local run is the same set of checks as
// CI's (docs/spec.md, Build and CI). The workflows keep their setup, and run checks only through
// it; these tests fail when a workflow gains a check step that bypasses the script.
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { exec } from "./test-repo.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const script = join(root, "scripts/ci/check.sh");
const workflowDir = join(root, ".github/workflows");

/** Every job of every workflow, with its file and its text. */
const workflowJobs = readdirSync(workflowDir)
  .filter((file) => file.endsWith(".yml"))
  .flatMap((file) => {
    const text = readFileSync(join(workflowDir, file), "utf8");
    return text
      .slice(text.indexOf("\njobs:\n") + "\njobs:\n".length)
      .split(/\n(?= {2}[\w-]+:\n)/)
      .flatMap((block) => {
        const job = /^ {2}([\w-]+):\n/.exec(block)?.[1];
        return job ? [{ file, job, block }] : [];
      });
  });

/** Every step of every workflow, with the file and job it sits in. */
const steps = workflowJobs.flatMap(({ file, job, block }) =>
  block
    .split(/\n(?= {6}- )/)
    .slice(1)
    .map((step) => ({
      where: `${file} › ${job} › ${/name: (.*)/.exec(step)?.[1] ?? "(unnamed)"}`,
      name: /^ {6}- name: (.*)$/m.exec(step)?.[1] ?? /^ {8}name: (.*)$/m.exec(step)?.[1],
      // The run block, without the comments that may sit before the next step.
      run: (/^ {8}run: ?\|?\n?([\s\S]*)$/m.exec(step)?.[1] ?? "")
        .split("\n")
        .filter((line) => !/^\s*#/.test(line))
        .join("\n"),
    })),
);

/** The steps a workflow may still run through step.sh itself: setup, builds and releases. */
const SETUP_STEPS = new Set([
  "Install",
  "Autofix lockfile and formatting",
  "Install the canvas browser",
  "Install the audio headers",
  "Gradle assembleRelease",
  "Repack the kept APK",
  "Export the over-the-air update",
]);

/** Commands that check the code, which only check.sh may run. */
const CHECK_COMMANDS = [
  /\bpnpm\b.*\s(lint|typecheck|fmt:check|test(:[\w-]+)?|fallow(:check)?|react-doctor(:check)?|canvas:[\w:-]+)\b/,
  /\bnode --test\b/,
  /\brun-tests\.ts\b/,
  /\boxlint\b/,
  /\bprettier --check\b/,
  /\bcargo (test|clippy)\b/,
  /\bplaywright test\b/,
  /\bgradlew\b.*\s(build|check|test\w*|:[\w-]+:test\w*|:app:compile\w*)\b/,
  /\b(action-pins\.ts|untrusted-code\.ts|secret-scan\.sh|check-release-tag\.sh|work-database\.ts|check-guards\.sh)\b/,
  /\bprofile check-apk\b/,
];

const runCheck = async (args: string[], env: Record<string, string | undefined> = {}) => {
  const result = await exec("bash", [script, ...args], {
    cwd: root,
    env: {
      ...process.env,
      GITHUB_ACTIONS: "",
      SHARD: "",
      BASE_REF: "",
      BASE_SHA: "",
      FALLOW_BASE: "",
      IS_RELEASE: "",
      GITHUB_EVENT_NAME: "",
      RUNNER_TEMP: mkdtempSync(join(tmpdir(), "check-script-")),
      ...env,
    },
  });
  return { status: result.status, out: `${result.stdout}${result.stderr}` };
};

/** The step names a dry run of one job prints, in order. */
const stepsOf = async (job: string, args: string[] = [], env: Record<string, string> = {}) => {
  const result = await runCheck([job, "--dry-run", ...args], env);
  assert.equal(result.status, 0, result.out);
  return [...result.out.matchAll(/^- (.+?): /gm)].map((match) => match[1]);
};

/** check.sh --list, run once. */
let listing: ReturnType<typeof runCheck> | undefined;
const listed = () => (listing ??= runCheck(["--list"]));

describe("the workflows", { concurrency: true }, () => {
  it("run check steps only through scripts/ci/check.sh", () => {
    const bypasses = steps.flatMap(({ where, run }) => {
      const wrapped = [...run.matchAll(/scripts\/ci\/step\.sh "([^"]+)"/g)]
        .map((match) => match[1]!)
        .filter((name) => !SETUP_STEPS.has(name));
      const direct = CHECK_COMMANDS.filter((pattern) =>
        run.split("\n").some((line) => pattern.test(line) && !line.includes("scripts/ci/check.sh")),
      );
      return [
        ...wrapped.map((name) => `${where}: step.sh "${name}"`),
        ...direct.map((pattern) => `${where}: ${pattern}`),
      ];
    });
    assert.deepEqual(bypasses, []);
  });

  it("name each check.sh step after the job it runs, which the script has", async () => {
    const { status, out } = await listed();
    assert.equal(status, 0, out);
    const jobs = new Set(out.split("\n").map((line) => line.split(/\s+/)[0]));
    const calls = steps.flatMap(({ where, name, run }) =>
      [...run.matchAll(/scripts\/ci\/check\.sh (\S+)/g)].map((match) => ({
        where,
        name,
        job: match[1]!,
      })),
    );
    assert.ok(calls.length >= 10, `only ${calls.length} check.sh calls`);
    for (const { where, name, job } of calls) {
      assert.ok(jobs.has(job), `${where}: check.sh has no ${job} job`);
      assert.equal(name, `check.sh ${job}`, where);
    }
  });

  it("call every job the script has", async () => {
    const lines = (await listed()).out.split("\n").filter(Boolean);
    const called = new Set(
      steps.flatMap(({ run }) =>
        [...run.matchAll(/scripts\/ci\/check\.sh (\S+)/g)].map((m) => m[1]),
      ),
    );
    for (const line of lines) assert.ok(called.has(line.split(/\s+/)[0]), line);
  });
});

describe("scripts/ci/check.sh", { concurrency: true }, () => {
  it("lists each job with the systems it runs on and whether it needs the Android SDK", async () => {
    const { status, out } = await listed();
    assert.equal(status, 0, out);
    assert.deepEqual(
      out
        .trim()
        .split("\n")
        .map((line) => line.trim().split(/\s{2,}/)),
      [
        ["secret-scan", "linux", "-"],
        ["static", "linux windows", "-"],
        ["tests", "linux windows", "-"],
        ["canvas", "linux windows", "-"],
        ["react-doctor", "linux windows", "-"],
        ["native-tests", "linux windows", "android-sdk"],
        ["android-bundle", "linux", "-"],
        ["android-apk", "linux", "android-sdk"],
        ["desktop-checks", "linux windows", "-"],
        ["desktop-build", "linux windows", "-"],
        ["desktop-app", "linux windows", "-"],
      ],
    );
  });

  it("runs each job's steps in the order CI ran them, as a push to main does with --full", async () => {
    const full = ["--full"];
    const push = { CHECK_OS: "linux", GITHUB_EVENT_NAME: "push" };
    const expected: [string, Record<string, string>, string[]][] = [
      ["secret-scan", push, ["Scan for secrets"]],
      [
        "static",
        push,
        [
          "Typecheck",
          "Lint",
          "Format check",
          "Action pins",
          "Untrusted code",
          "Fallow full diagnostic",
          "Fallow regressions",
        ],
      ],
      ["tests", { ...push, SHARD: "2/5" }, ["Test"]],
      [
        "canvas",
        push,
        ["Export the canvas", "Test canvas smoke failures", "Smoke every canvas scenario"],
      ],
      ["react-doctor", push, ["React Doctor report tests", "React Doctor full diagnostics"]],
      ["native-tests", push, ["Shared Kotlin", "Prebuild", "Native unit tests"]],
      ["android-bundle", push, ["Prebuild", "Bundle JavaScript"]],
      [
        "android-apk",
        { ...push, APK_BUILD: "full" },
        ["Check WorkManager's startup constructor", "ART profile check"],
      ],
      [
        "android-apk",
        { ...push, APK_BUILD: "repack" },
        ["Check WorkManager's startup constructor"],
      ],
      ["desktop-checks", push, ["Typecheck", "Test", "Lint", "Audio engine tests"]],
      ["desktop-build", push, ["Build the audio addon", "Build the JVM"]],
      // desktop-app runs on what desktop-build built.
      ["desktop-app", push, ["Smoke test", "System media controls", "Performance"]],
      ["desktop-app", { ...push, CHECK_OS: "windows" }, ["Smoke test", "Performance"]],
    ];
    const ran = await Promise.all(expected.map(([job, env]) => stepsOf(job, full, env)));
    assert.deepEqual(
      ran,
      expected.map(([, , names]) => names),
    );
  });

  it("runs the tests as CI's shards, one after another, in a full local run", async () => {
    const [local, shard] = await Promise.all([
      runCheck(["tests", "--dry-run", "--full"], { CHECK_OS: "linux" }),
      runCheck(["tests", "--dry-run", "--full"], { CHECK_OS: "linux", SHARD: "3/5" }),
    ]);
    const shards = /^ {8}shard: \[([\d, ]+)\]$/m
      .exec(readFileSync(join(workflowDir, "ci.yml"), "utf8"))?.[1]
      ?.split(", ");
    assert.ok(shards, "ci.yml's tests matrix lists its shards");
    assert.deepEqual(
      [
        ...local.out.matchAll(
          /^- (Test [^:]+): .*--shard (\S+) --time-margin 6 --retry-slow-files$/gm,
        ),
      ].map((m) => `${m[1]} ${m[2]}`),
      shards.map((n) => `Test ${n}/${shards.length} ${n}/${shards.length}`),
    );
    assert.doesNotMatch(shard.out, /--retry-slow-files/);
    assert.match(shard.out, /^- Test: .*--shard 3\/5$/m);
  });

  it("checks a release tag only on a release run", async () => {
    const staticSteps = await stepsOf("static", ["--full"], { IS_RELEASE: "true" });
    assert.equal(staticSteps[0], "Check release tag");
  });

  it("narrows to what a PR changed unless --full", async () => {
    const pr = { GITHUB_ACTIONS: "true", GITHUB_EVENT_NAME: "pull_request", BASE_REF: "main" };
    const [
      prStatic,
      prTests,
      prDoctor,
      prNative,
      localStatic,
      localTests,
      fullStatic,
      fullTests,
      fullDoctor,
    ] = await Promise.all([
      stepsOf("static", [], pr),
      runCheck(["tests", "--dry-run"], pr),
      stepsOf("react-doctor", [], { ...pr, BASE_SHA: "abc" }),
      stepsOf("native-tests", [], pr),
      // Locally a run narrows against origin/main, as a PR into main does.
      stepsOf("static"),
      runCheck(["tests", "--dry-run"]),
      stepsOf("static", ["--full"], pr),
      runCheck(["tests", "--dry-run", "--full"], pr),
      stepsOf("react-doctor", ["--full"], pr),
    ]);
    assert.equal(prStatic[0], "Pick the packages to check");
    assert.match(prTests.out, /run-tests\.ts --affected origin\/main/);
    assert.ok(prDoctor.includes("React Doctor regressions"));
    assert.ok(prNative.includes("Compile the app's native code"));

    assert.equal(localStatic[0], "Pick the packages to check");
    assert.match(localTests.out, /run-tests\.ts --affected origin\/main/);

    assert.notEqual(fullStatic[0], "Pick the packages to check");
    assert.doesNotMatch(fullTests.out, /--affected/);
    assert.ok(!fullDoctor.includes("React Doctor regressions"));
  });

  it("runs the jobs this system can under all and names the ones it skips", async () => {
    const [windows, noSdk] = await Promise.all([
      runCheck(["all", "--full", "--dry-run"], {
        CHECK_OS: "windows",
        ANDROID_HOME: root,
        BUILT_APK: "",
      }),
      runCheck(["all", "--dry-run"], {
        CHECK_OS: "linux",
        ANDROID_HOME: "",
        ANDROID_SDK_ROOT: "",
        BUILT_APK: "",
      }),
    ]);
    assert.equal(windows.status, 0, windows.out);
    const ran = [...windows.out.matchAll(/^== (\S+)$/gm)].map((match) => match[1]);
    assert.deepEqual(ran, [
      "static",
      "tests",
      "canvas",
      "react-doctor",
      "native-tests",
      "desktop-checks",
      "desktop-build",
      "desktop-app",
    ]);
    // One line ends each job, which the gate (scripts/gate.sh) splits the log at.
    const ends = [...windows.out.matchAll(/^check\.sh: ([a-z0-9-]+) (.*)$/gm)].map(
      (match) => `${match[1]} ${match[2]}`,
    );
    assert.deepEqual(ends, [
      "secret-scan skipped (needs Linux)",
      "static passed",
      "tests passed",
      "canvas passed",
      "react-doctor passed",
      "native-tests passed",
      "android-bundle skipped (needs Linux)",
      "android-apk skipped (needs Linux)",
      "desktop-checks passed",
      "desktop-build passed",
      "desktop-app passed",
    ]);

    assert.equal(noSdk.status, 0, noSdk.out);
    assert.match(noSdk.out, /^check\.sh: native-tests skipped \(needs the Android SDK\)$/m);
    // The gate counts a job only release runs can check as skipped by design.
    assert.match(noSdk.out, /^check\.sh: android-apk skipped \(only release runs build the APK/m);
    assert.match(noSdk.out, /^== android-bundle$/m);
  });

  it("names the jobs CI runs on Windows to the gate, which runs those in the lane", () => {
    const onWindows = new Set(
      workflowJobs
        .filter(({ block }) => /windows-latest/.test(block))
        .flatMap(({ block }) =>
          [...block.matchAll(/scripts\/ci\/check\.sh (\S+)/g)].map((m) => m[1]),
        ),
    );
    const gate = readFileSync(join(root, "scripts/gate.sh"), "utf8");
    const legs = /^windows_legs="([^"]*)"$/m.exec(gate)?.[1]?.split(" ");
    assert.deepEqual(legs?.toSorted(), [...onWindows].toSorted());
  });

  it("refuses a job it doesn't know or one this system can't run", async () => {
    const [unknown, none, wrong] = await Promise.all([
      runCheck(["nothing"]),
      runCheck([]),
      runCheck(["android-bundle", "--dry-run"], { CHECK_OS: "windows" }),
    ]);
    assert.equal(unknown.status, 2);
    assert.equal(none.status, 2);
    assert.equal(wrong.status, 2);
    assert.match(wrong.out, /android-bundle needs Linux/);
  });

  it("stops a job at its first failed step and goes on to the next job", async () => {
    // CHECK_DRY_RUN_FAIL makes a dry run's step of that name fail.
    const result = await runCheck(["static", "tests", "--full", "--dry-run"], {
      CHECK_DRY_RUN_FAIL: "Lint",
    });
    assert.equal(result.status, 1, result.out);
    assert.match(result.out, /^- Lint: /m);
    assert.doesNotMatch(result.out, /^- Format check: /m);
    assert.match(result.out, /^check\.sh: static failed$/m);
    assert.match(result.out, /^check\.sh: tests passed$/m);
  });
});
