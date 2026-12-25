import assert from "node:assert/strict";
import test from "node:test";
import {
  areaOf,
  ciMinutes,
  escapedBy,
  failedTests,
  falseFailures,
  placeOf,
  suspects,
  whyOutOfReach,
  type Job,
  type Run,
} from "./history.ts";

test("a fix counts once for each kind of place it changed, tests and docs aside", () => {
  const fixes = [
    ["packages/core/src/a.ts", "packages/core/src/b.ts", "packages/core/src/a.test.ts"],
    ["packages/core/src/a.ts", "apps/mobile/src/home/Home.tsx", "docs/spec.md"],
    ["apps/mobile/modules/wave-native/android/src/main/java/A.kt", "scripts/lane.sh"],
    ["docs/spec.md"],
  ];
  assert.deepEqual(Object.fromEntries(escapedBy(fixes, areaOf)), {
    core: 2,
    "mobile screens": 1,
    "Android native code": 1,
    "shell scripts": 1,
  });
});

test("an app nobody listed is a kind of its own", () => {
  assert.equal(areaOf("apps/watch/src/main.ts"), "apps/watch");
});

test("what can't be measured is kept apart from what can, and says why", () => {
  const place = (path: string) =>
    placeOf(path, {
      tested: (one) => one.includes("Tested"),
      blocked: (one) => one.includes("blocked"),
    });
  const measurable = [
    place("apps/mobile/src/home/Tested.tsx"),
    place("apps/mobile/src/home/untested.ts"),
    place("apps/mobile/plugins/icons.ts"),
  ];
  assert.deepEqual(measurable, ["mobile screens", "mobile logic", "mobile build plugins"]);
  assert.deepEqual(
    measurable.map((one) => whyOutOfReach(one!)),
    [null, null, null],
  );
  const others = [
    "apps/mobile/src/home/Other.tsx",
    "apps/desktop/src/renderer/Other.tsx",
    "scripts/blocked.ts",
    "scripts/lane.sh",
    ".github/workflows/ci.yml",
    "apps/mobile/modules/wave-native/android/A.kt",
    "patches/a.patch",
  ].map((path) => place(path)!);
  assert.deepEqual(others.slice(0, 3), [
    "mobile screens no Node test renders",
    "apps/desktop screens no Node test renders",
    "scripts whose tests can't run in a copy",
  ]);
  for (const one of others) assert.ok(whyOutOfReach(one), one);
});

const run = (id: number, conclusion: string, rest: Partial<Run> = {}): Run => ({
  id,
  name: "CI",
  head_sha: "a",
  event: "pull_request",
  run_attempt: 1,
  conclusion,
  run_started_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:10:00Z",
  ...rest,
});
const job = (name: string, conclusion: string, attempt = 1, step = "Run"): Job => ({
  id: 1,
  name,
  run_attempt: attempt,
  conclusion,
  steps: [{ name: step, conclusion }],
});

test("only a commit that failed and later passed is suspect", () => {
  const passedLater = [run(1, "failure"), run(2, "success")];
  const rerun = run(3, "success", { head_sha: "b", run_attempt: 2 });
  const runs = [
    ...passedLater,
    rerun,
    run(4, "success", { head_sha: "c" }),
    run(5, "failure", { head_sha: "c" }),
    run(6, "failure", { head_sha: "d" }),
  ];
  assert.deepEqual(suspects(runs), [passedLater, [rerun]]);
});

test("a false failure is a job that failed and then passed, in a rerun or another run", () => {
  const found = falseFailures([
    {
      run: run(1, "failure"),
      jobs: [
        job("Tests 1/5", "failure"),
        job("Desktop", "failure"),
        job("PR checks", "failure"),
        job("Mobile / Release gate", "failure"),
        job("Mobile", "success"),
      ],
    },
    {
      run: run(2, "success", { run_attempt: 2 }),
      jobs: [
        job("Tests 1/5", "success", 2),
        job("PR checks", "success", 2),
        job("Mobile / Release gate", "success", 2),
        job("Desktop", "skipped", 2),
        job("Mobile", "failure", 1),
        job("Mobile", "success", 2),
      ],
    },
  ]);
  assert.deepEqual(
    found.map(({ name }) => name),
    ["CI › Tests 1/5 › Run", "CI › Mobile › Run"],
  );
});

test("a log names the test files that failed", () => {
  const log =
    "test at src/a.test.ts:3:1\n✖ x\ntest at src/a.test.ts:9:1\ntest at src/b.test.ts:1:1";
  assert.deepEqual(failedTests(log), ["src/a.test.ts", "src/b.test.ts"]);
});

test("CI time is the median of passing first runs of PRs", () => {
  const at = (minutes: number) => ({ updated_at: `2026-01-01T00:${minutes}:00Z` });
  assert.equal(
    ciMinutes([
      run(1, "success", at(10)),
      run(2, "success", at(12)),
      run(3, "success", at(40)),
      run(4, "failure", at(59)),
    ]),
    12,
  );
  assert.equal(ciMinutes([]), null);
});
