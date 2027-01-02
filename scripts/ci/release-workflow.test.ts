// How CI wires the release gates (docs/release-provenance.md). ci.yml runs shared jobs, starts
// the phone's unsigned candidate early, then calls mobile.yml and desktop.yml after their gates.
// What the phone's gate
// decides is tested in release-gate.test.ts; this checks that the workflows give each gate its
// evidence, that neither app's jobs reach the other's gate, and that nothing reaches a release
// job's secrets around its gate.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fixtureShell } from "./test-shell.ts";

const clean = Object.fromEntries(
  Object.entries(process.env).filter(([name]) => !/^GIT_/i.test(name)),
);
const FILES = ["ci.yml", "android.yml", "mobile.yml", "desktop.yml"] as const;
type File = (typeof FILES)[number];

const text = Object.fromEntries(
  FILES.map((file) => [
    file,
    readFileSync(new URL(`../../.github/workflows/${file}`, import.meta.url), "utf8"),
  ]),
) as Record<File, string>;

/** Each job of a workflow file, by name, as the text under its `  <name>:` line. */
const jobsOf = (source: string) =>
  new Map(
    source
      .slice(source.indexOf("\njobs:\n") + "\njobs:\n".length)
      .split(/\n(?= {2}[\w-]+:\n)/)
      .flatMap((block) => {
        const name = /^ {2}([\w-]+):\n/.exec(block)?.[1];
        return name ? [[name, block] as const] : [];
      }),
  );
const jobs = Object.fromEntries(FILES.map((file) => [file, jobsOf(text[file])])) as Record<
  File,
  Map<string, string>
>;
const job = (name: string, file: File = "ci.yml") => {
  const found = jobs[file].get(name);
  assert.ok(found, `${file} has no ${name} job`);
  return found;
};
const needsOf = (name: string, file: File = "ci.yml") =>
  (/^ {4}needs:\s*\[([^\]]*)\]$/m.exec(job(name, file))?.[1] ?? "")
    .split(",")
    .map((name) => name.trim())
    .filter(Boolean);
/** A job's steps, by name (uses: for unnamed ones). */
const stepsOf = (name: string, file: File = "ci.yml") =>
  job(name, file)
    .split(/\n(?= {6}- )/)
    .slice(1)
    .map((step) => ({
      name: /name: (.*)/.exec(step)?.[1] ?? /uses: ([^@\s]+)/.exec(step)?.[1] ?? "",
      text: step,
    }));
const step = (job: string, name: string, file: File = "ci.yml") => {
  const found = stepsOf(job, file).find((step) => step.name === name);
  assert.ok(found, `${file} › ${job} has no "${name}" step`);
  return found.text;
};
const SOURCE = "${{ needs.source.outputs.sha }}";
const INPUT_SOURCE = "${{ inputs.source_sha }}";
/** The jobs both apps share, whose evidence ci.yml hands to each app's workflow. */
const SHARED = ["changes", "checks", "notes", "secret-scan", "source"];

describe("the split", () => {
  it("keeps only the shared jobs in ci.yml and calls one workflow per app", () => {
    assert.deepEqual(
      [...jobs["ci.yml"].keys()].toSorted(),
      [
        ...SHARED,
        "autofix",
        "autofix-apply",
        "android-build",
        "bundle-gate",
        "recover-bundle",
        "publish-bundle",
        "early-reports",
        "fast-gate",
        "fast-findings",
        "android-bundle",
        "pr-desktop",
        "pr-checks",
        "react-doctor",
        "native-tests",
        "canvas",
        "desktop",
        "mobile",
        "report",
        "static",
        "tests",
        "version",
        "weekly-failure",
      ].toSorted(),
    );
    assert.match(job("android-build"), /^ {4}uses: \.\/\.github\/workflows\/android\.yml$/m);
    assert.match(job("mobile"), /^ {4}uses: \.\/\.github\/workflows\/mobile\.yml$/m);
    assert.match(job("desktop"), /^ {4}uses: \.\/\.github\/workflows\/desktop\.yml$/m);
    for (const file of ["mobile.yml", "android.yml", "desktop.yml"] as const)
      assert.match(text[file], /^on:\n {2}workflow_call:\n/m, file);
  });

  it("hands each app's workflow the shared jobs alone, never the other app's", () => {
    for (const app of ["mobile", "desktop"]) {
      assert.deepEqual(
        needsOf(app).toSorted(),
        app === "mobile"
          ? [...SHARED, "android-build", "native-tests", "publish-bundle"].toSorted()
          : SHARED,
        app,
      );
      assert.ok(job(app).includes(`source_sha: ${SOURCE}`), app);
      assert.match(job(app), /release_tag: \$\{\{ needs\.checks\.outputs\.release_tag \}\}/);
      assert.match(job(app), /evidence: \$\{\{ toJSON\(needs\) \}\}/);
    }
    assert.doesNotMatch(text["mobile.yml"], /needs\.(desktop|sign-windows)\b|desktop-release/);
    assert.doesNotMatch(
      text["desktop.yml"],
      /needs\.(android|native-tests)\b|sign-apk|name: release-provenance$/m,
    );
  });

  it("calls each app's workflow on main and tags only when that app changed since its release", () => {
    assert.match(
      job("native-tests"),
      /\(github\.event_name == 'pull_request' && needs\.changes\.outputs\.nativeTests == 'true'\) \|\|\n\s+\(github\.event_name != 'pull_request' && needs\.changes\.outputs\.phoneRelease == 'true'\)/,
    );
    assert.match(
      job("desktop"),
      /github\.event_name != 'pull_request' && needs\.changes\.outputs\.desktopRelease == 'true'/,
    );
    assert.match(
      job("pr-desktop"),
      /github\.event_name == 'pull_request' && needs\.changes\.outputs\.desktopChecks == 'true'/,
    );
    for (const output of ["phoneRelease", "desktopRelease"])
      assert.ok(job("changes").includes(`${output}: \${{ steps.rule.outputs.${output} }}`));
  });

  it("starts an unsigned phone build from the resolved source before shared checks finish", () => {
    assert.deepEqual(needsOf("android-build").toSorted(), ["changes", "source", "version"]);
    assert.doesNotMatch(text["android.yml"], /secrets\.|contents: write|environment:/);
    assert.match(job("android-build"), /source_sha: \$\{\{ needs\.source\.outputs\.sha \}\}/);
    assert.doesNotMatch(job("android-build"), /needs: \[[^\]]*(checks|secret-scan|notes)/);
    assert.match(job("mobile"), /android_result: \$\{\{ needs\.android-build\.result \}\}/);
    assert.match(
      job("mobile"),
      /android_apk_sha256: \$\{\{ needs\.android-build\.outputs\.android_apk_sha256 \}\}/,
    );
    assert.match(job("android", "android.yml"), /github\.event_name != 'pull_request'/);
    assert.match(job("mobile"), /github\.event_name != 'pull_request'/);
    assert.match(
      job("release-gate", "mobile.yml"),
      /shared\.android = \{\s*result: env\.ANDROID_RESULT/,
    );
    assert.match(
      job("android-build"),
      /^ {4}permissions:\n {6}contents: read\n {6}actions: read$/m,
    );
    assert.doesNotMatch(job("android-build"), /secrets: inherit|contents: write|environment:/);
    assert.match(
      step("release", "Check the APK against the gate's record", "mobile.yml"),
      /release-gate\.ts verify/,
    );
    assert.match(step("release", "Sign the APK", "mobile.yml"), /inputs\.android_artifact/);
  });

  it("decides each app's release on the release source, not on the pushed commit", () => {
    // The Version job's bump may sit on a newer tip of main than the pushed commit.
    assert.ok(needsOf("changes").includes("source"));
    assert.ok(step("changes", "actions/checkout").includes(`ref: ${SOURCE}`));
  });

  it("grants each app's workflow no more than its jobs ask for, and secrets only from Environments", () => {
    for (const app of ["mobile", "desktop"]) {
      assert.match(
        job(app),
        /^ {4}permissions:\n {6}contents: write\n {6}actions: read\n {4}uses:/m,
      );
      assert.match(job(app), /^ {4}secrets: inherit$/m);
    }
    for (const file of ["mobile.yml", "android.yml", "desktop.yml"] as const) {
      assert.match(text[file], /^permissions: \{\}$/m, file);
      for (const [name, body] of jobs[file]) {
        assert.match(body, /^ {4}permissions:\n/m, `${file} › ${name} sets no permissions`);
        assert.doesNotMatch(body, /pull-requests: write|actions: write/, `${file} › ${name}`);
      }
    }
  });

  it("gives each workflow the run's channel, which its scripts read from the environment", () => {
    // ci.yml's Patch notes (patch-notes.sh, earlier-notes.sh) and mobile.yml's Android APK
    // (repack.ts plan) read them; a called workflow doesn't get the caller's env.
    for (const file of ["ci.yml", "android.yml", "mobile.yml"] as const) {
      assert.match(
        text[file],
        /^ {2}IS_TI: \$\{\{ github\.ref == 'refs\/heads\/main' \|\| \(startsWith\(github\.ref, 'refs\/tags\/v'\) && endsWith\(github\.ref, '-ti'\)\) \}\}$/m,
        file,
      );
      assert.match(text[file], /^ {2}IS_RELEASE: /m, file);
    }
  });

  it("posts the reports of both apps' jobs", () => {
    assert.deepEqual(needsOf("report").toSorted(), ["autofix", "autofix-apply", "pr-checks"]);
  });

  it("starts PR checks in parallel on the same merge with no release authority", () => {
    for (const name of ["pr-desktop", "android-bundle", "react-doctor"]) {
      assert.ok(needsOf(name).includes("source"));
      assert.ok(!needsOf(name).includes("checks"));
      assert.match(job(name), /github\.event_name == 'pull_request'/);
      assert.ok(job(name).includes(SOURCE));
      assert.doesNotMatch(job(name), /secrets:|environment:|release_tag:/);
      assert.doesNotMatch(
        name === "pr-desktop" ? job("desktop", "desktop.yml") : job(name),
        /: write/,
      );
    }
    assert.match(job("android-bundle"), /needs\.changes\.outputs\.phoneInputs == 'true'/);
    assert.match(job("android-bundle"), /run: scripts\/ci\/check.sh android-bundle/);
    assert.match(
      job("changes"),
      /affectedBase: .*steps\.rule\.outputs\.allPackages == 'false' && steps\.rule\.outputs\.base/,
    );
    for (const name of ["static", "tests"])
      assert.match(job(name), /BASE_REF: .*needs\.changes\.outputs\.affectedBase/);
  });

  it("makes Checks pass only when every job it stands for passed on the release source", () => {
    assert.deepEqual(needsOf("checks").toSorted(), [
      "canvas",
      "changes",
      "source",
      "static",
      "tests",
      "version",
    ]);
    for (const name of ["static", "tests", "canvas"]) {
      assert.ok(needsOf(name).includes("source"), `${name} doesn't wait`);
      const checkout = stepsOf(name).find((step) => step.name === "actions/checkout")!;
      assert.ok(checkout.text.includes(`ref: ${SOURCE}`), `${name} checks out another commit`);
    }
    for (const name of ["tests", "canvas"])
      assert.match(job(name), /test "\$\(git rev-parse HEAD\)" = "\$SOURCE_SHA"/, name);
    const verdict = step("checks", "Check every check passed");
    for (const result of ["STATIC_RESULT", "TESTS_RESULT", "CANVAS_RESULT", "STATIC_SOURCE"])
      assert.ok(verdict.includes(result), result);
  });
});

describe("PR admission", () => {
  const run = (job: string, name: string, env: Record<string, string>) => {
    const body = step(job, name)
      .split("run: |\n")[1]!
      .replace(/^ {10}/gm, "");
    return spawnSync(
      fixtureShell(),
      ["-ec", 'gh() { echo "$CURRENT"; }\nsleep() { CURRENT=${AFTER_SLEEP:-$CURRENT}; }\n' + body],
      {
        env: { ...clean, ...env },
        encoding: "utf8",
        windowsHide: true,
      },
    );
  };
  it("requires a new event after autofix", () => {
    const result = run("source", "Pick the release source", {
      SOURCE_SHA: "a".repeat(40),
      AUTOFIX_SHA: "b".repeat(40),
      PROMOTED_FROM: "",
    });
    assert.equal(result.status, 1);
    assert.match(result.stdout, /Reopen/);
  });
  it("stops an obsolete head before fan-out and checks again after the jobs finish", () => {
    const live = (current: string) =>
      run("changes", "Check the live PR", {
        GITHUB_JOB: "changes",
        HEAD_SHA: "head",
        CURRENT: current,
      });
    assert.equal(live("open main head true").status, 0);
    for (const current of [
      "open other head true",
      "open main head false",
      "open main other true",
      "closed main head true",
      "",
    ])
      assert.notEqual(live(current).status, 0, current);
    // GitHub's null while it computes mergeability doesn't block the early check, only admission.
    assert.equal(live("open main head null").status, 0);
    const admission = run("changes", "Check the live PR", {
      GITHUB_JOB: "pr-checks",
      HEAD_SHA: "head",
      CURRENT: "open main head null",
    });
    assert.notEqual(admission.status, 0);
    // Just after main moves GitHub answers null, then true: admission asks again.
    const settled = run("changes", "Check the live PR", {
      GITHUB_JOB: "pr-checks",
      HEAD_SHA: "head",
      CURRENT: "open main head null",
      AFTER_SLEEP: "open main head true",
    });
    assert.equal(settled.status, 0);
    assert.match(job("changes"), /&live-pr[\s\S]+Check the live PR/);
    assert.match(job("pr-checks"), /- \*live-pr/);
  });
  it("rejects failed, missing and cancelled work", () => {
    const passed = { result: "success" };
    const skipped = { result: "skipped" };
    const outputs = {
      nativeTests: "false",
      desktopChecks: "false",
      phoneInputs: "true",
      allPackages: "false",
    };
    const needs = {
      source: { ...passed, outputs: { sha: "merge" } },
      changes: { ...passed, outputs },
      checks: { ...passed, outputs: { source: "merge" } },
      "secret-scan": { ...passed, outputs: { source: "merge" } },
      "react-doctor": passed,
      "native-tests": skipped,
      "android-bundle": passed,
      "pr-desktop": skipped,
    };
    const check = (overrides = {}) =>
      run("pr-checks", "Verify the reviewed integration", {
        GITHUB_SHA: "merge",
        RESULTS: JSON.stringify({ ...needs, ...overrides }),
      });
    const allowed = check();
    assert.equal(allowed.status, 0, allowed.stderr);
    const broad = {
      changes: {
        ...passed,
        outputs: { ...outputs, nativeTests: "true", desktopChecks: "true", allPackages: "true" },
      },
      "native-tests": { ...passed, outputs: { source: "merge" } },
      "pr-desktop": passed,
    };
    assert.equal(check(broad).status, 0);
    assert.notEqual(
      check({ ...broad, "native-tests": { ...passed, outputs: { source: "stale" } } }).status,
      0,
    );
    for (const example of [
      { checks: { ...passed, outputs: { source: "old" } } },
      { "react-doctor": undefined },
      { "secret-scan": { result: "failure" } },
      { "android-bundle": skipped },
      { "android-bundle": { result: "cancelled" } },
      // A cancelled run: Checks never ran.
      { checks: { result: "skipped" } },
      { changes: { ...passed, outputs: { ...outputs, nativeTests: "true" } } },
      { changes: { ...passed, outputs: { ...outputs, desktopChecks: "true" } } },
      { changes: { ...passed, outputs: { ...outputs, phoneInputs: undefined } } },
    ])
      assert.notEqual(check(example).status, 0, JSON.stringify(example));
  });
});

describe("Canvas", () => {
  /** What "Pick Canvas" says for a push whose previous main ended in these merges. */
  const canvas = (merges: readonly string[], env: Record<string, string> = {}) => {
    const cwd = mkdtempSync(join(tmpdir(), "pick-canvas-"));
    const git = (...args: string[]) =>
      execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], {
        cwd,
        encoding: "utf8",
        windowsHide: true,
      }).trim();
    try {
      git("init", "-q");
      for (const merge of merges)
        if (merge.startsWith("v")) git("tag", merge);
        else git("commit", "-q", "--allow-empty", "-m", merge);
      const body = step("changes", "Pick Canvas")
        .split("run: |\n")[1]!
        .replace(/^ {10}/gm, "");
      return spawnSync(fixtureShell(), ["-ec", body], {
        cwd,
        env: {
          ...clean,
          IS_BUMP: "true",
          BEFORE: git("rev-parse", "HEAD"),
          OWNER: "LeoPerez8",
          GITHUB_OUTPUT: "/dev/null",
          ...env,
        },
        encoding: "utf8",
        windowsHide: true,
      }).stdout.trim();
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  };
  const fast = "Merge pull request #7 from LeoPerez8/fast/fix/7-a";
  const normal = "Merge pull request #8 from LeoPerez8/fix/8-b";

  it("isn't repeated on a push to main, whose PR ran it", () => {
    assert.equal(canvas([normal, "v1.0.0-ti", normal]), "canvas=false");
    assert.equal(canvas([fast, "v1.0.0-ti", normal]), "canvas=false");
  });
  it("runs on a push that replaced a fast delivery's run, or can't tell", () => {
    assert.equal(canvas([normal, "v1.0.0-ti", fast, normal]), "canvas=true");
    // The version bump sits on main's tip, which can hold a fast merge newer than this push.
    const newer = [normal, "v1.0.0-ti", normal, fast];
    assert.equal(canvas(newer, { BEFORE: "v1.0.0-ti" }), "canvas=true");
    assert.equal(canvas([normal]), "canvas=true");
  });
  it("runs on PRs, tags and the gate after a fast delivery", () => {
    assert.equal(canvas([normal, "v1.0.0-ti", normal], { IS_BUMP: "false" }), "canvas=true");
  });
  it("is expected by Checks on exactly the runs that start it", () => {
    for (const text of [job("canvas"), step("checks", "Check every check passed")])
      assert.match(
        text,
        /outputs\.phoneInputs == 'true' &&[^}]*needs\.changes\.outputs\.canvas == 'true'/,
      );
  });
});

describe("fast mode", () => {
  const verdict = (env: Record<string, string>) =>
    spawnSync(
      fixtureShell(),
      [
        "-ec",
        "git() { echo src; }\n" +
          step("checks", "Check every check passed")
            .split("run: |\n")[1]!
            .replace(/^ {10}/gm, ""),
      ],
      {
        env: {
          ...clean,
          SOURCE_SHA: "src",
          STATIC_SOURCE: "",
          CANVAS_CHECKS: "true",
          ...env,
        },
        encoding: "utf8",
        windowsHide: true,
      },
    ).status;
  it("lets Checks pass without the gate only on a fast delivery", () => {
    const skipped = {
      STATIC_RESULT: "skipped",
      TESTS_RESULT: "skipped",
      CANVAS_RESULT: "skipped",
    };
    assert.equal(verdict({ ...skipped, FAST: "true" }), 0);
    assert.notEqual(verdict({ ...skipped, FAST: "false" }), 0);
    assert.notEqual(verdict({ ...skipped, FAST: "true", TESTS_RESULT: "failure" }), 0);
    const passed = { STATIC_RESULT: "success", STATIC_SOURCE: "src", TESTS_RESULT: "success" };
    const noCanvas = { ...passed, CANVAS_RESULT: "skipped", FAST: "false" };
    assert.equal(verdict({ ...noCanvas, CANVAS_CHECKS: "false" }), 0);
    assert.notEqual(verdict({ ...noCanvas, CANVAS_CHECKS: "true" }), 0);
  });
  it("skips every gate job, and never the secret scan", () => {
    for (const name of [
      "static",
      "tests",
      "canvas",
      "android-bundle",
      "native-tests",
      "pr-desktop",
    ])
      assert.match(job(name), /needs\.changes\.outputs\.fast != 'true'/, name);
    assert.doesNotMatch(job("secret-scan"), /outputs\.fast/);
  });
  it("takes only this repository's fast/ branches, and never a PR that needs the gate first", () => {
    const fast = (env: Record<string, string>) => {
      const body = step("changes", "Pick fast mode")
        .split("run: |\n")[1]!
        .replace(/^ {10}/gm, "");
      return spawnSync(fixtureShell(), ["-ec", body], {
        env: {
          ...clean,
          EVENT: "pull_request refs/pull/1/merge",
          PR_BRANCH: "",
          GATE_FIRST: "false",
          MESSAGE: "",
          OWNER: "LeoPerez8",
          GITHUB_OUTPUT: "/dev/null",
          ...env,
        },
        encoding: "utf8",
        windowsHide: true,
      }).stdout.trim();
    };
    const EVENT = "push refs/heads/main";
    const merge = "Merge pull request #7 from ";
    for (const env of [
      { PR_BRANCH: "fast/fix/7-a" },
      { EVENT, MESSAGE: `${merge}LeoPerez8/fast/fix/7-a\n\nA title` },
    ])
      assert.equal(fast(env), "fast=true", JSON.stringify(env));
    for (const env of [
      { PR_BRANCH: "fix/7-a" },
      { PR_BRANCH: "fast/fix/7-a", GATE_FIRST: "true" },
      { EVENT, MESSAGE: `${merge}someone/fast/x\n\nA title` },
      { EVENT, MESSAGE: `${merge}LeoPerez8/fix/7-a\n\n${merge}LeoPerez8/fast/x` },
      { EVENT: "workflow_dispatch refs/heads/main" },
    ])
      assert.equal(fast(env), "fast=false", JSON.stringify(env));
    assert.match(
      step("changes", "Pick fast mode"),
      /IS_SAME_REPO_PR == 'true' && github\.head_ref/,
    );
  });
  it("runs the whole gate on main afterwards, native tests included, and files what it finds", () => {
    assert.deepEqual(needsOf("fast-gate").toSorted(), ["changes", "mobile"]);
    assert.match(job("fast-gate"), /gh workflow run ci\.yml .*--ref main/);
    assert.match(
      job("native-tests"),
      /github\.event_name == 'workflow_dispatch' && github\.ref == 'refs\/heads\/main'/,
    );
    assert.match(job("fast-findings"), /gh issue create/);
    // It waits for no release, and none waits for it.
    assert.match(text["ci.yml"], /^ {2}group: .*'workflow_dispatch'.*'-gate'/m);
  });
});

describe("early reports (#2496)", () => {
  it("watches same-repo PR runs from the base's scripts, and nothing waits for it", () => {
    assert.match(
      job("early-reports"),
      /if: github\.event_name == 'pull_request' && github\.event\.pull_request\.head\.repo\.full_name == github\.repository/,
    );
    assert.deepEqual(needsOf("early-reports"), ["source"]);
    assert.match(
      step("early-reports", "actions/checkout"),
      /ref: \$\{\{ github\.event\.pull_request\.base\.sha \}\}/,
    );
    assert.doesNotMatch(job("early-reports"), /head\.sha|needs\.source\.outputs\.sha|pnpm install/);
    for (const [name] of jobs["ci.yml"]) assert.ok(!needsOf(name).includes("early-reports"), name);
  });

  it("can read artifacts and post comments without cancelling checks", () => {
    assert.match(job("early-reports"), /actions: read/);
    assert.match(job("early-reports"), /pull-requests: write/);
    assert.match(step("early-reports", "Watch the checks"), /early-reports[.]sh/);
    assert.doesNotMatch(job("early-reports"), /actions: write|\/cancel/);
  });
});

describe("the release source", () => {
  it("is chosen once, after the version bump and the autofix commit, with a read-only token", () => {
    assert.deepEqual(needsOf("source"), ["version", "autofix-apply"]);
    // Only a promotion's run reads anything: the commit of the ti release it names.
    assert.match(job("source"), /^ {4}permissions:\n {6}contents: read\n {4}outputs:/m);
    assert.match(
      job("source"),
      /SOURCE_SHA: \$\{\{ needs\.version\.outputs\.sha \|\| github\.sha \}\}/,
    );
    assert.match(job("source"), /AUTOFIX_SHA: \$\{\{ needs\.autofix-apply\.outputs\.sha \}\}/);
    assert.match(job("source"), /if \[ -n "\$PROMOTED_FROM" \]; then/);
    assert.match(job("source"), /\[ "\$GITHUB_EVENT_NAME" != workflow_dispatch \]/);
  });

  it("is what every job the gates trust checks out, and each reports what it checked out", () => {
    const trusted: [string, File, string][] = [
      ["secret-scan", "ci.yml", SOURCE],
      ["checks", "ci.yml", SOURCE],
      ["notes", "ci.yml", SOURCE],
      ["native-tests", "ci.yml", SOURCE],
      ["android", "android.yml", INPUT_SOURCE],
    ];
    for (const [name, file, ref] of trusted) {
      if (file === "ci.yml") assert.ok(needsOf(name).includes("source"), `${name} doesn't wait`);
      const checkout = stepsOf(name, file).find((step) => step.name === "actions/checkout")!;
      assert.ok(checkout.text.includes(`ref: ${ref}`), `${name} checks out another commit`);
      assert.match(job(name, file), /^ {6}source: \$\{\{ steps\.[\w-]+\.outputs\.source \}\}$/m);
    }
    assert.ok(job("desktop", "desktop.yml").includes(`ref: ${INPUT_SOURCE}`));
  });

  it("is what the secret scan scans up to", () => {
    assert.ok(step("secret-scan", "check.sh secret-scan").includes(`SOURCE_SHA: ${SOURCE}`));
    assert.match(job("secret-scan"), /fetch-depth: 0/);
  });
});

describe("the phone's release gate", () => {
  it("waits for every prerequisite and runs to refuse even when one failed", () => {
    // The shared jobs reach it through the call's needs, the phone's own through its own.
    assert.deepEqual(needsOf("release-gate", "mobile.yml"), []);
    assert.deepEqual([...needsOf("mobile"), ...needsOf("release-gate", "mobile.yml")].toSorted(), [
      "android-build",
      "changes",
      "checks",
      "native-tests",
      "notes",
      "publish-bundle",
      "secret-scan",
      "source",
    ]);
    assert.match(job("release-gate", "mobile.yml"), /if: >-\n\s+\$\{\{ !cancelled\(\) &&/);
    assert.match(job("mobile"), /if: >-\n\s+\$\{\{ !cancelled\(\) &&/);
  });

  it("admits from the prerequisites' own results, with no Environment or secret", () => {
    const gate = job("release-gate", "mobile.yml");
    const admit = step("release-gate", "Admit the release", "mobile.yml");
    assert.match(admit, /SHARED: \$\{\{ inputs\.evidence \}\}/);
    assert.match(admit, /JSON\.parse\(process\.argv\[2\]\)/);
    assert.match(admit, /JSON\.stringify\(shared\)/);
    assert.match(gate, /release-gate\.ts admit/);
    assert.doesNotMatch(gate, /environment:|secrets\./);
    assert.match(gate, /^ {6}contents: read$/m);
    assert.doesNotMatch(gate, /: write$/m);
  });
});

describe("the phone's release job", () => {
  it("builds on the admitted source, and signs only the admitted APK", () => {
    const steps = stepsOf("release", "mobile.yml");
    assert.ok(
      steps
        .find((step) => step.name === "actions/checkout")!
        .text.includes("ref: ${{ needs.release-gate.outputs.sha }}"),
    );
    const names = steps.map((step) => step.name);
    const verify = names.indexOf("Check the APK against the gate's record");
    assert.ok(verify > 0 && verify < names.indexOf("Sign the APK"), names.join(", "));
    // Before signing, nothing runs but the checkout, the downloads and the check.
    for (const step of steps.slice(0, names.indexOf("Sign the APK")))
      assert.doesNotMatch(step.text, /secrets\./, step.name);
  });

  it("publishes only the admitted update, and carries the record with the release", () => {
    const names = stepsOf("release", "mobile.yml").map((step) => step.name);
    const check = names.indexOf("Check the update against the gate's record");
    assert.ok(check > names.indexOf("Fetch the over-the-air update"));
    assert.ok(check < names.indexOf("Publish the over-the-air update"));
    assert.match(
      step("release", "Publish the over-the-air update", "mobile.yml"),
      /steps\.update_admitted\.outcome == 'success'/,
    );
    assert.match(step("release", "Publish the release", "mobile.yml"), /PROVENANCE_FILE:/);
  });

  it("publishes the APK alone, whatever the desktop did", () => {
    const release = job("release", "mobile.yml");
    assert.deepEqual(needsOf("release", "mobile.yml"), ["release-gate"]);
    assert.doesNotMatch(release, /desktop-release\.ts|RELEASE_APP|desktop-release-/);
    assert.match(release, /concurrency: .*rollback-ti/);
    assert.match(
      step("release", "Publish the release", "mobile.yml"),
      /scripts\/ci\/publish-release\.sh "\$RUNNER_TEMP\/release\/\$APK_NAME"\n/,
    );
  });

  it("makes a full Android candidate reusable only after release admission verifies its exact bytes", () => {
    const steps = stepsOf("release", "mobile.yml");
    const index = (name: string) => steps.findIndex((step) => step.name === name);
    assert.ok(index("Check the APK against the gate's record") >= 0);
    assert.ok(
      index("Verify the kept full build") > index("Check the APK against the gate's record"),
    );
    assert.ok(
      index("Cache the admitted full APK for repacks") > index("Verify the kept full build"),
    );
    assert.ok(index("Cache the admitted full APK for repacks") < index("Sign the APK"));
    assert.match(
      step("android", "Keep main's full APK candidate", "android.yml"),
      /kept-candidate-\$\{\{ steps\.key\.outputs\.key \}\}[\s\S]*retention-days: 1/,
    );
    assert.match(
      step("release", "Cache the admitted full APK for repacks", "mobile.yml"),
      /key: \$\{\{ inputs\.android_runtime_version \}\}/,
    );
    assert.match(
      step("release", "Keep the admitted full APK for cache misses", "mobile.yml"),
      /name: kept-\$\{\{ inputs\.android_runtime_version \}\}/,
    );
  });
});

describe("the Android job's provenance", () => {
  it("repacks only a kept build whose record holds, and records each full build it keeps", () => {
    assert.match(
      step("android", "Plan the APK build", "android.yml"),
      /KEPT: \$\{\{ steps\.kept_base\.outputs\.base != '' \}\}/,
    );
    assert.match(
      step("android", "Keep the full build for repacks", "android.yml"),
      /kept-build\.ts keep/,
    );
  });
});

describe("a promotion", () => {
  it("is admitted only with the sealed record of the ti release it promotes", () => {
    const steps = stepsOf("release-gate", "mobile.yml");
    const names = steps.map((step) => step.name);
    const fetch = names.indexOf("Fetch the promoted ti release's record");
    assert.ok(fetch >= 0 && fetch < names.indexOf("Admit the release"), names.join(", "));
    const text = steps[fetch]!.text;
    // Stable tags only; a ti release has nothing to link.
    assert.match(
      text,
      /startsWith\(github\.ref, 'refs\/tags\/v'\) && !endsWith\(github\.ref, '-ti'\)/,
    );
    // The ti release promote.sh named, by default the stable tag's own number.
    assert.match(text, /promoted="\$\{PROMOTED_FROM:-\$\{GITHUB_REF_NAME\}-ti\}"/);
    assert.match(text, /PROMOTED_FROM: \$\{\{ inputs\.promoted_from \}\}/);
    assert.match(text, /gh release download "\$promoted"/);
    assert.doesNotMatch(text, /secrets\./);
    assert.match(
      step("release-gate", "Admit the release", "mobile.yml"),
      /release-gate\.ts admit "\$RUNNER_TEMP\/needs\.json" "\$RUNNER_TEMP\/promoted\/wave-\$\{promoted#v\}\.provenance\.json" "\$promoted"/,
    );
  });

  it("links the desktop's stable record to the ti release its installers come from", () => {
    const steps = stepsOf("release-gate", "desktop.yml");
    const names = steps.map((step) => step.name);
    const link = names.indexOf("Link the promoted ti release");
    assert.ok(link >= 0 && link < names.indexOf("Create desktop provenance input"), names.join());
    const text = steps[link]!.text;
    assert.match(text, /if: \$\{\{ !endsWith\(inputs\.release_tag, '-ti'\) \}\}/);
    assert.match(text, /release-gate\.ts promote-desktop/);
    assert.doesNotMatch(text, /secrets\./);
    assert.match(
      step("release-gate", "Create desktop provenance input", "desktop.yml"),
      /promotedFrom/,
    );
  });

  it("hands each app the ti release it is built from", () => {
    for (const name of ["mobile", "desktop"])
      assert.match(job(name, "ci.yml"), /promoted_from: \$\{\{ inputs\.promoted_from \}\}/, name);
    assert.match(job("source", "ci.yml"), /PROMOTED_FROM: \$\{\{ inputs\.promoted_from \}\}/);
    assert.match(job("changes", "ci.yml"), /PROMOTED_APP: \$\{\{ inputs\.app \}\}/);
    // Two runs of one promotion on the same tag don't cancel each other.
    assert.match(
      text["ci.yml"],
      /group: ci-\$\{\{ github\.event\.pull_request\.number \|\| github\.ref \}\}\$\{\{ inputs\.app && format\('-\{0\}', inputs\.app\) \|\| '' \}\}/,
    );
  });

  it("dates its APK's update from the ti release's record before it builds, with no secret", () => {
    const names = stepsOf("android", "android.yml").map((step) => step.name);
    const take = names.indexOf("Take the promoted update's date");
    assert.ok(take >= 0 && take < names.indexOf("Build release APK"), names.join(", "));
    assert.ok(take < names.indexOf("Repack the kept APK"), names.join(", "));
    const date = names.indexOf("Date the promoted APK's update");
    assert.ok(date > names.indexOf("Build release APK"));
    assert.ok(date < names.indexOf("Drop the build's signature"));
    const text = step("android", "Take the promoted update's date", "android.yml");
    assert.match(text, /if: env\.IS_RELEASE == 'true' && env\.IS_TI != 'true'/);
    assert.match(text, /PROMOTED_FROM: \$\{\{ inputs\.promoted_from \}\}/);
    assert.match(text, /release-gate\.ts update-date/);
    assert.match(job("android-build"), /promoted_from: \$\{\{ inputs\.promoted_from \}\}/);
  });

  it("checks the date the APK embeds, and publishes under the record's", () => {
    const jobOutput = "needs.android-build.outputs.android_embedded_date";
    assert.ok(job("mobile").includes(`android_embedded_date: \${{ ${jobOutput} }}`));
    assert.match(
      step("release-gate", "Admit the release", "mobile.yml"),
      /ANDROID_EMBEDDED_DATE: \$\{\{ inputs\.android_embedded_date \}\}[\s\S]*embedded_date: env\.ANDROID_EMBEDDED_DATE/,
    );
    const names = stepsOf("release", "mobile.yml").map((step) => step.name);
    const seal = names.indexOf("Seal the provenance record");
    assert.ok(seal < names.indexOf("Publish the over-the-air update"));
    assert.match(
      step("release", "Publish the over-the-air update", "mobile.yml"),
      /WAVE_PROVENANCE_FILE: \$\{\{ runner\.temp \}\}\/provenance\/sealed\.json/,
    );
    // The early ti bundle goes out before the record, which then keeps its date.
    assert.match(
      job("publish-bundle"),
      /update_date: \$\{\{ steps\.publish\.outputs\.update_date \}\}/,
    );
  });

  it("checks each app's ti release before it pushes the stable tag", () => {
    const promote = readFileSync(new URL("./promote.sh", import.meta.url), "utf8");
    const tag = promote.indexOf('git tag "$to"');
    for (const check of [
      'verified-release.sh" "$mobile"',
      'verified-desktop-release.sh" "$desktop"',
      'release-gate.ts" update-date',
      "scripts/ci/secret-scan.sh",
    ]) {
      const verify = promote.indexOf(check);
      assert.ok(verify > 0, `promote.sh doesn't run ${check}`);
      assert.ok(verify < tag, check);
    }
  });

  it("takes the app and RELEASE_DESKTOP_MAIN from the workflow", () => {
    const workflow = readFileSync(
      new URL("../../.github/workflows/promote.yml", import.meta.url),
      "utf8",
    );
    assert.match(workflow, /options: \[both, mobile, desktop\]\n\s+default: both/);
    assert.match(workflow, /RELEASE_DESKTOP_MAIN: \$\{\{ vars\.RELEASE_DESKTOP_MAIN \}\}/);
    assert.match(workflow, /scripts\/ci\/promote\.sh "\$VERSION" "\$APP"/);
  });
});

describe("a tag run", () => {
  it("of any v* tag, pushed or started by hand, goes through the gates and the main Environment", () => {
    for (const file of ["ci.yml", "android.yml", "mobile.yml"] as const)
      assert.match(
        text[file],
        /IS_RELEASE: \$\{\{ \(github\.event_name == 'push' \|\| github\.event_name == 'workflow_dispatch'\) && startsWith\(github\.ref, 'refs\/tags\/v'\) \}\}/,
        file,
      );
    assert.match(job("release-gate", "mobile.yml"), /startsWith\(github\.ref, 'refs\/tags\/v'\)/);
    // Which Environment each opens is in release-environments.test.ts.
    for (const [name, file] of [
      ["release", "mobile.yml"],
      ["sign-windows", "desktop.yml"],
      ["release", "desktop.yml"],
    ] as const)
      assert.match(
        job(name, file),
        /needs\.release-gate\.result == 'success'/,
        `${file} › ${name}`,
      );
  });
});

describe("the weekly promotion", () => {
  const promote = readFileSync(
    new URL("../../.github/workflows/promote.yml", import.meta.url),
    "utf8",
  );

  it("starts on Tuesdays at 13:00 UTC, and only that run sets the mark, on its first attempt", () => {
    assert.match(promote, /schedule:\n(?:\s+#.*\n)*\s+- cron: "0 13 \* \* 2"\n/);
    assert.match(
      promote,
      /WEEKLY_RUN: \$\{\{ github\.event_name == 'schedule' && github\.run_attempt == 1 && github\.run_id \|\| '' \}\}/,
    );
    assert.match(promote, /APP: \$\{\{ github\.event_name == 'schedule' && 'mobile' \|\|/);
  });

  it("gives the tag's run its mark, which the phone's gate checks with no secret", () => {
    assert.match(job("mobile"), /weekly_run: \$\{\{ inputs\.weekly_run \}\}/);
    assert.doesNotMatch(job("desktop"), /weekly_run/);
    const check = step("release-gate", "Check the weekly mark", "mobile.yml");
    assert.match(check, /release-gate\.ts weekly/);
    assert.match(
      job("release-gate", "mobile.yml"),
      /weekly: \$\{\{ steps\.weekly\.outputs\.weekly \}\}/,
    );
  });

  it("keeps inputs and variables out of every script line", () => {
    const scripts = [promote, step("release-gate", "Check the weekly mark", "mobile.yml")]
      .concat(job("weekly-failure"))
      .flatMap((source) => source.split(/\n(?= {6}- )/))
      .map((each) => each.slice(each.search(/\n {8}run: /)));
    for (const script of scripts.filter((each) => each.startsWith("\n        run: ")))
      assert.doesNotMatch(script.split(/\n {2}\S/)[0]!, /\$\{\{/);
  });

  it("fails, and so reports, when the phone's APK or update didn't reach the service", () => {
    const release = job("release", "mobile.yml");
    // By the run's own mark and actor, so a person's re-run of it is held to the same.
    assert.match(
      release,
      /^ {6}WEEKLY: \$\{\{ inputs\.weekly_run != '' && github\.actor == 'github-actions\[bot\]' \}\}$/m,
    );
    const last = stepsOf("release", "mobile.yml").at(-1)!;
    assert.equal(last.name, "Check the weekly promotion reached phones");
    // Every other run ends well without them, as before.
    assert.match(last.text, /^ {8}if: env\.WEEKLY == 'true'$/m);
    assert.doesNotMatch(last.text, /continue-on-error/);
    const outcome = (name: string) => {
      const id = /^ {8}id: (\w+)$/m.exec(step("release", name, "mobile.yml"))?.[1];
      return `\${{ steps.${id}.outcome }}`;
    };
    assert.ok(last.text.includes(`APK: ${outcome("Publish the latest APK")}`));
    assert.ok(last.text.includes(`UPDATE: ${outcome("Publish the over-the-air update")}`));
    const status = (APK: string, UPDATE: string) =>
      spawnSync(fixtureShell(), ["-ec", last.text.split("run: |\n")[1]!.replace(/^ {10}/gm, "")], {
        env: { ...clean, APK, UPDATE },
        windowsHide: true,
      }).status;
    assert.equal(status("success", "success"), 0);
    for (const missed of ["failure", "skipped", "cancelled", ""]) {
      assert.notEqual(status(missed, "success"), 0, `APK ${missed}`);
      assert.notEqual(status("success", missed), 0, `update ${missed}`);
    }
    // The script says so too, instead of only warning.
    assert.match(
      step("release", "Publish the latest APK", "mobile.yml"),
      /WAVE_REQUIRE_APK: .*env\.WEEKLY == 'true'/,
    );
  });

  it("is never what the gate after a fast delivery starts, which gives only its base", () => {
    const start = job("fast-gate");
    assert.match(start, /gh workflow run ci\.yml .* --ref main -f base="\$BASE"$/m);
    assert.doesNotMatch(start, /weekly_run|promoted_from/);
    assert.match(
      text["ci.yml"],
      /github\.ref == 'refs\/heads\/main' && \(github\.event\.before \|\| inputs\.base\)/,
    );
    // A dispatched run on main opens neither the gate nor, without it, the release job.
    assert.match(
      job("release-gate", "mobile.yml"),
      /inputs\.release_tag != '' \|\|\s+startsWith\(github\.ref, 'refs\/tags\/v'\) \|\|\s+\(github\.event_name == 'push' && github\.ref == 'refs\/heads\/main'\)/,
    );
  });

  it("reports a failure from each of its two runs, one job at a time", () => {
    const [scheduled, tag] = [jobsOf(promote).get("weekly-failure")!, job("weekly-failure")];
    assert.match(
      scheduled,
      /always\(\) && github\.event_name == 'schedule' && needs\.promote\.result != 'success'/,
    );
    assert.match(
      tag,
      /always\(\) && inputs\.weekly_run && [^}]*needs\.mobile\.result != 'success'/,
    );
    for (const each of [scheduled, tag]) {
      assert.match(each, /^ {4}concurrency: weekly-failure$/m);
      assert.match(each, /issues: write/);
      assert.doesNotMatch(each, /contents: write|actions: write|secrets\./);
    }
  });
});

describe("a rollback", () => {
  const rollback = readFileSync(
    new URL("../../.github/workflows/rollback.yml", import.meta.url),
    "utf8",
  );
  const steps = rollback
    .slice(rollback.indexOf("    steps:\n"))
    .split(/\n(?= {6}- )/)
    .slice(1)
    .map((step) => ({ name: /name: (.*)/.exec(step)?.[1] ?? "", text: step }));
  const named = (name: string) => {
    const step = steps.find((step) => step.name === name);
    assert.ok(step, `rollback.yml has no "${name}" step`);
    return step.text;
  };

  it("checks the release's record before any step that holds a secret", () => {
    const names = steps.map((step) => step.name);
    const check = names.indexOf("Check the release's provenance");
    assert.ok(check >= 0 && check < names.indexOf("Promote the update"), names.join(", "));
    for (const step of steps.slice(0, check + 1)) assert.doesNotMatch(step.text, /secrets\./);
    assert.match(
      named("Check the release's provenance"),
      /scripts\/ci\/verified-release\.sh "v\$version"/,
    );
  });

  it("hands the checked record to the promotion, which checks R2's update against it", () => {
    const promote = named("Promote the update");
    assert.match(promote, /WAVE_PROVENANCE_FILE: \$\{\{ steps\.provenance\.outputs\.file \}\}/);
    assert.match(promote, /WAVE_ALLOW_UNRECORDED: \$\{\{ inputs\.allow_unrecorded \}\}/);
  });

  it("lets a release without a record through only when the owner asks, off by default", () => {
    assert.match(
      rollback,
      /allow_unrecorded:\n\s+description: .+\n\s+required: false\n\s+type: boolean\n\s+default: false/,
    );
    assert.match(
      named("Check the release's provenance"),
      /if \[ "\$APP" = mobile \] && \[ "\$ALLOW_UNRECORDED" = "true" \]; then flags=\(--allow-unrecorded\); fi/,
    );
  });

  it("asks which app to roll back, and touches only that app's files", () => {
    assert.match(
      rollback,
      /app:\n\s+description: .+\n\s+required: true\n\s+type: choice\n\s+options: \[mobile, desktop\]\n/,
    );
    assert.match(named("Promote the update"), /if: inputs\.app == 'mobile'/);
    assert.match(named("Roll back both desktop installers"), /if: inputs\.app == 'desktop'/);
    assert.doesNotMatch(named("Promote the update"), /DESKTOP/);
    assert.doesNotMatch(named("Roll back both desktop installers"), /UPDATES_SIGNING_KEY:/);
  });

  it("keeps its channel's Environment and reads nothing but the repo", () => {
    assert.match(rollback, /^ {4}environment: \$\{\{ inputs\.channel \}\}$/m);
    assert.match(rollback, /^ {6}contents: read$/m);
    assert.doesNotMatch(rollback, /: write$/m);
    assert.match(rollback, /sparse-checkout: \|\n\s+apps\/updates\n\s+scripts\/ci/);
  });

  it("rolls the desktop back on the desktop's own record, with no APK", () => {
    assert.match(
      named("Check the release's provenance"),
      /desktop\) scripts\/ci\/verified-desktop-release\.sh "v\$version" "\$RUNNER_TEMP\/release"/,
    );
    const script = readFileSync(new URL("./verified-desktop-release.sh", import.meta.url), "utf8");
    assert.match(script, /\.desktop\.provenance\.json/);
    assert.match(script, /desktop-release\.ts" names|"\$updates" names/);
    assert.match(script, /"\$updates" verify-published "\$record" "\$dir"/);
    assert.match(
      named("Roll back both desktop installers"),
      /PROVENANCE: \$\{\{ steps\.provenance\.outputs\.file \}\}/,
    );
  });
});

describe("desktop release publication", () => {
  it("signs the admitted app before NSIS, then signs the installer before publication", () => {
    const signer = job("sign-windows", "desktop.yml");
    assert.deepEqual(needsOf("sign-windows", "desktop.yml"), ["release-gate"]);
    assert.match(signer, /needs\.release-gate\.result == 'success'/);
    assert.match(signer, /needs\.release-gate\.outputs\.sign_windows == 'true'/);
    assert.match(signer, /github\.event_name == 'push'/);
    assert.match(signer, /ref: \$\{\{ needs\.release-gate\.outputs\.sha \}\}/);
    const steps = stepsOf("sign-windows", "desktop.yml");
    const names = steps.map((step) => step.name);
    const ordered = [
      "Verify the admitted Windows app payload",
      "Sign Wave.exe",
      "Build NSIS with the signed Wave.exe",
      "Sign the NSIS installer",
      "Verify the signed installer and generate its blockmap",
    ].map((name) => names.indexOf(name));
    assert.ok(ordered[0]! >= 0);
    assert.deepEqual(
      ordered,
      [...new Set(ordered)].sort((a, b) => a - b),
    );
    for (const [name, upload] of [
      ["Sign Wave.exe", "unsigned-app"],
      ["Sign the NSIS installer", "unsigned-installer"],
    ]) {
      const text = steps.find((step) => step.name === name)!.text;
      assert.match(text, /SignPath\/github-action-submit-signing-request@[0-9a-f]{40}/);
      assert.ok(text.includes(`steps.${upload}.outputs.artifact-id`));
      assert.match(text, /wait-for-completion: true/);
    }
    const release = job("release", "desktop.yml");
    assert.ok(needsOf("release", "desktop.yml").includes("sign-windows"));
    assert.match(release, /needs\.sign-windows\.result == 'success'/);
    assert.match(release, /desktop-release\.ts finalize-windows/);
    assert.doesNotMatch(release, /continue-on-error/);

    const packager = readFileSync(
      new URL("../../apps/desktop/scripts/package-release.ts", import.meta.url),
      "utf8",
    );
    assert.match(packager, /differentialPackage: true/);
  });

  it("builds on the release source and keeps stable desktop publication behind its switch", () => {
    const desktop = job("desktop", "desktop.yml");
    const gate = job("release-gate", "desktop.yml");
    assert.deepEqual(needsOf("release-gate", "desktop.yml"), ["desktop"]);
    assert.match(desktop, /ubuntu-22\.04/);
    assert.match(desktop, /windows-latest/);
    assert.match(
      gate,
      /endsWith\(inputs\.release_tag, '-ti'\) \|\| vars\.RELEASE_DESKTOP_MAIN == 'on'/,
    );
    for (const text of [desktop, gate]) assert.doesNotMatch(text, /environment:|secrets\./);
    assert.match(gate, /test "\$DESKTOP_RESULT" = success/);
    assert.match(gate, /desktop-release\.ts admit/);
    assert.doesNotMatch(job("release-gate", "mobile.yml"), /DESKTOP_RESULT|desktop-release\.ts/);
    assert.match(job("release", "desktop.yml"), /needs\.release-gate\.result == 'success'/);
    assert.match(job("release", "desktop.yml"), /desktop-release\.ts verify/);
  });

  it("admits on the same shared evidence as the phone's gate, for the same source", () => {
    const shared = step("release-gate", "Check shared release evidence", "desktop.yml");
    for (const [name, job] of [
      ["SOURCE_RESULT", "source"],
      ["SCAN_RESULT", "['secret-scan']"],
      ["SCAN_SOURCE", "['secret-scan']"],
      ["SCAN_RANGE", "['secret-scan']"],
      ["CHECKS_RESULT", "checks"],
      ["CHECKS_SOURCE", "checks"],
      ["NOTES_RESULT", "notes"],
      ["NOTES_SOURCE", "notes"],
      ["NOTES_OUTCOME", "notes"],
    ] as const)
      assert.ok(
        shared.includes(
          `${name}: \${{ fromJSON(inputs.evidence)${job.startsWith("[") ? job : `.${job}`}`,
        ),
        name,
      );
    for (const name of ["SCAN_SOURCE", "CHECKS_SOURCE", "NOTES_SOURCE"])
      assert.ok(shared.includes(`test "$${name}" = "$SOURCE_SHA"`), name);
    assert.ok(shared.includes('test "$INPUT_SHA" = "$SOURCE_SHA"'));
    assert.match(
      job("release-gate", "desktop.yml"),
      /sha: \$\{\{ steps\.shared\.outputs\.sha \}\}/,
    );
  });

  it("builds the Wave account into the desktop release, and the packager refuses one without it", () => {
    const pack = step("desktop", "Package the desktop release", "desktop.yml");
    for (const name of ["SYNC_URL", "GOOGLE_DESKTOP_CLIENT_ID", "GOOGLE_DESKTOP_CLIENT_SECRET"])
      assert.ok(pack.includes(`MAIN_VITE_WAVE_${name}: \${{ vars.WAVE_${name} }}`), name);
    const packager = readFileSync(
      new URL("../../apps/desktop/scripts/package-release.ts", import.meta.url),
      "utf8",
    );
    assert.match(packager, /Desktop release has no Wave account/);
  });

  it("publishes the admitted installers and their record on its own, then their update", () => {
    const publish = step("release", "Publish the release", "desktop.yml");
    assert.match(publish, /RELEASE_APP: desktop/);
    assert.match(
      publish,
      /PROVENANCE_FILE: \$\{\{ runner\.temp \}\}\/provenance\/provenance\.json/,
    );
    assert.match(publish, /desktop-release\.ts names "\$RELEASE_TAG" "\$RUNNER_TEMP\/desktop"/);
    assert.match(publish, /scripts\/ci\/publish-release\.sh "\$\{desktop\[@\]\}"/);
    const names = stepsOf("release", "desktop.yml").map((step) => step.name);
    assert.ok(names.indexOf("Publish the desktop update") > names.indexOf("Publish the release"));
    assert.match(
      step("release", "Publish the desktop update", "desktop.yml"),
      /if: steps\.published\.outputs\.url != ''[\s\S]*desktop-release\.ts publish "\$RUNNER_TEMP\/provenance\/provenance\.json"/,
    );
    // One desktop publication or rollback at a time per channel (rollback.yml uses the group too).
    assert.match(
      job("release", "desktop.yml"),
      /group: desktop-release-\$\{\{ endsWith\(inputs\.release_tag, '-ti'\) && 'ti' \|\| 'main' \}\}\n\s+cancel-in-progress: false/,
    );
  });
});

it("starts native tests with shared checks and the unsigned candidate", () => {
  assert.deepEqual(needsOf("native-tests").toSorted(), ["changes", "source"]);
  assert.match(
    job("native-tests"),
    /success\(\) && needs\.source\.result == 'success' && needs\.changes\.result == 'success'/,
  );
  assert.ok(needsOf("mobile").includes("native-tests"));
  assert.ok(needsOf("mobile").includes("android-build"));
});

it("stages a fresh full candidate even after a rejected cache hit and saves at the restore path", () => {
  assert.doesNotMatch(
    step("android", "Keep the full build for repacks", "android.yml"),
    /cache-hit/,
  );
  assert.match(
    job("android", "android.yml"),
    /KEPT_APK: \$\{\{ github\.workspace \}\}\/\.cache\/kept-apk/,
  );
  assert.match(
    step("release", "Cache the admitted full APK for repacks", "mobile.yml"),
    /path: \$\{\{ github\.workspace \}\}\/\.cache\/kept-apk/,
  );
});

it("admits the push export before the APK and serializes ti writes with rollback", () => {
  assert.deepEqual(needsOf("bundle-gate").toSorted(), [...SHARED, "native-tests"].toSorted());
  assert.doesNotMatch(job("bundle-gate"), /secrets\.|environment:/);
  assert.match(job("bundle-gate"), /node scripts\/ci\/bundle-gate.ts/);
  const publish = job("publish-bundle");
  assert.ok(needsOf("publish-bundle").includes("bundle-gate"));
  assert.match(publish, /github.event_name == 'push' && github.ref == 'refs\/heads\/main'/);
  assert.match(publish, /needs.bundle-gate.result == 'success'/);
  assert.match(publish, /environment: ti/);
  assert.match(publish, /concurrency: rollback-ti/);
  assert.match(
    publish,
    /release-gate.ts digest[^]*ti-publication.ts start[^]*publish-notes.ts[^]*publish.ts/,
  );
  const recover = job("recover-bundle");
  assert.ok(needsOf("recover-bundle").includes("mobile"));
  assert.match(recover, /always\(\)/);
  const release = job("release", "mobile.yml");
  assert.ok(release.indexOf("publish-apk.ts") < release.indexOf("ti-publication.ts finish"));
  assert.match(release, /WAVE_REQUIRE_APK:/);
  assert.match(recover, /concurrency: rollback-ti/);
  assert.match(recover, /needs.mobile.result != 'success'/);
  assert.match(recover, /ti-publication.ts abort/);
  assert.doesNotMatch(recover, /UPDATES_SIGNING_KEY/);
});
