import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  scheduleTests,
  executeTests,
  importSpecifiers,
  isGlobalChange,
  needsGlobalTestMutex,
  HEAVY_FACTOR,
  isScanner,
  loadSuites,
  parseTestCommand,
  parseTimes,
  timesFail,
  selectAffected,
  shardFiles,
  timeViolations,
  weightOf,
  type Suite,
} from "./run-tests.ts";

describe("a package's test script", () => {
  it("splits into node's options and its patterns", () => {
    assert.deepEqual(
      parseTestCommand(
        'node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test "src/**/*.test.ts" "plugins/**/*.test.ts"',
      ),
      {
        options: ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON"],
        patterns: ["src/**/*.test.ts", "plugins/**/*.test.ts"],
      },
    );
    assert.deepEqual(parseTestCommand("node --test"), { options: [], patterns: [] });
  });

  it("is found after other commands", () => {
    assert.deepEqual(parseTestCommand('pnpm build && node --test "a/*.test.ts"').patterns, [
      "a/*.test.ts",
    ]);
  });

  it("must run node's test runner", () => {
    assert.throws(() => parseTestCommand("vitest run"));
  });
});

describe("a file's imports", () => {
  it("include static, dynamic, re-exported, required and URL-named modules", () => {
    const source = [
      'import assert from "node:assert/strict";',
      "import {",
      "  a,",
      "  type B,",
      '} from "./a.ts";',
      'import "./side.ts";',
      'export { c } from "../c.ts";',
      'export * from "@wave/core";',
      'const d = await import("./d.ts");',
      'const e = require("./e.cjs");',
      'const f = new URL("./fixtures/f.json", import.meta.url);',
    ].join("\n");
    assert.deepEqual(importSpecifiers(source).toSorted(), [
      "../c.ts",
      "./a.ts",
      "./d.ts",
      "./e.cjs",
      "./fixtures/f.json",
      "./side.ts",
      "@wave/core",
      "node:assert/strict",
    ]);
  });

  it("make a test a scanner when it reads files or runs programs", () => {
    assert.equal(isScanner('readFileSync(new URL("./x", import.meta.url))'), true);
    assert.equal(isScanner('spawn("node", [])'), true);
    assert.equal(isScanner('import { readFileSync } from "node:fs";'), false);
    assert.equal(isScanner("assert.equal(sum(1, 2), 3)"), false);
  });
});

describe("the tests a change reaches", () => {
  const suites: Suite[] = [
    {
      dir: "packages/core",
      name: "@wave/core",
      options: [],
      tests: ["packages/core/src/a.test.ts", "packages/core/src/scan.test.ts"],
      workspaceDeps: [],
    },
    {
      dir: "apps/mobile",
      name: "@wave/mobile",
      options: [],
      tests: [
        "apps/mobile/src/screen.test.ts",
        "apps/mobile/src/other.test.ts",
        "apps/mobile/src/guard.test.ts",
      ],
      workspaceDeps: ["packages/core"],
    },
    {
      dir: ".",
      name: "wave",
      options: [],
      tests: ["scripts/ci/workflow.test.ts", "scripts/ci/mobileScan.test.ts"],
      workspaceDeps: [],
    },
  ];
  const imports = new Map([
    ["packages/core/src/a.test.ts", ["packages/core/src/a.ts"]],
    ["packages/core/src/a.ts", ["packages/core/src/b.ts"]],
    ["packages/core/src/b.ts", []],
    ["packages/core/src/index.ts", ["packages/core/src/a.ts"]],
    ["apps/mobile/src/screen.test.ts", ["apps/mobile/src/screen.tsx"]],
    ["apps/mobile/src/screen.tsx", ["packages/core/src/index.ts"]],
    ["apps/mobile/src/other.test.ts", ["apps/mobile/src/other.ts"]],
    ["apps/mobile/src/other.ts", []],
  ]);
  const scanners = new Map([
    ["packages/core/src/scan.test.ts", "readdirSync('src')"],
    ["apps/mobile/src/guard.test.ts", "readFileSync('src/x.tsx')"],
    ["scripts/ci/workflow.test.ts", "readFileSync('.github/workflows/ci.yml')"],
    ["scripts/ci/mobileScan.test.ts", "readdirSync('apps/mobile/src')"],
  ]);
  const pick = (...changed: string[]) =>
    [...selectAffected({ suites, imports, scanners, changed }).tests].toSorted();

  it("follows imports through files and packages", () => {
    assert.deepEqual(pick("packages/core/src/b.ts"), [
      "apps/mobile/src/guard.test.ts",
      "apps/mobile/src/screen.test.ts",
      "packages/core/src/a.test.ts",
      "packages/core/src/scan.test.ts",
    ]);
  });

  it("leaves out the tests of other areas", () => {
    assert.deepEqual(pick("apps/mobile/src/other.ts"), [
      "apps/mobile/src/guard.test.ts",
      "apps/mobile/src/other.test.ts",
      "scripts/ci/mobileScan.test.ts",
    ]);
  });

  it("runs a changed test itself", () => {
    assert.ok(pick("apps/mobile/src/other.test.ts").includes("apps/mobile/src/other.test.ts"));
  });

  it("runs the root's scanners for a change outside the packages", () => {
    assert.deepEqual(pick(".github/workflows/ci.yml"), [
      "scripts/ci/mobileScan.test.ts",
      "scripts/ci/workflow.test.ts",
    ]);
  });

  it("runs everything when what every test sees changes", () => {
    for (const file of [
      "apps/mobile/package.json",
      "pnpm-lock.yaml",
      "tsconfig.base.json",
      "patches/expo-updates@58.0.20.patch",
      "scripts/ci/run-tests.ts",
    ]) {
      assert.equal(isGlobalChange(file), true, file);
      assert.equal(pick(file).length, 7, file);
    }
  });

  it("ignores documentation", () => {
    assert.deepEqual(pick("docs/spec.md", "apps/mobile/README.md"), []);
  });
});

describe("CI shards", () => {
  const files = Array.from({ length: 40 }, (_, i) => ({ file: `t${i}.test.ts`, weight: 100 + i }));

  it("cover every file once", () => {
    const shards = [1, 2, 3, 4].map((i) => shardFiles(files, i, 4));
    const all = shards.flatMap((s) => [...s]);
    assert.equal(all.length, files.length);
    assert.equal(new Set(all).size, files.length);
  });

  const shardWeight = (i: number) =>
    files.filter((f) => shardFiles(files, i, 4).has(f.file)).reduce((s, f) => s + f.weight, 0);

  it("balance their weight", () => {
    const weights = [1, 2, 3, 4].map(shardWeight);
    assert.ok(Math.max(...weights) - Math.min(...weights) <= 140, weights.join());
  });

  it("keep heavy files apart, and fill a heavy file's shard with light files to the others' level", () => {
    const withHeavy = [
      ...files,
      { file: "heavy.test.ts", weight: 500, heavy: true },
      { file: "heavier.test.ts", weight: 600, heavy: true },
    ];
    const shards = [1, 2, 3, 4].map((i) => [...shardFiles(withHeavy, i, 4)]);
    assert.equal(shards[0]?.[0], "heavier.test.ts");
    assert.equal(shards[1]?.[0], "heavy.test.ts");
    for (const [i, shard] of shards.entries()) {
      const heavyHere = shard.filter((f) => f.startsWith("heav"));
      assert.equal(heavyHere.length, i < 2 ? 1 : 0, shard.join());
      assert.ok(shard.length > 1, `shard ${i + 1} has light files too`);
    }
    const all = shards.flat();
    assert.equal(new Set(all).size, withHeavy.length);
    assert.equal(all.length, withHeavy.length);
    const weightOfShard = (shard: string[]) =>
      withHeavy.filter((f) => shard.includes(f.file)).reduce((s, f) => s + f.weight, 0);
    const weights = shards.map(weightOfShard);
    assert.ok(Math.max(...weights) - Math.min(...weights) <= 140, weights.join());
  });

  it("refuse a shard outside the count", () => {
    assert.throws(() => shardFiles(files, 0, 4));
    assert.throws(() => shardFiles(files, 5, 4));
  });
});

describe("a test file's time", () => {
  const ceilings = { "slow.test.ts": 40 };

  it("fails a file off the list that takes over 5 s", () => {
    assert.deepEqual(timeViolations([{ file: "new.test.ts", ms: 5200 }], ceilings), [
      { file: "new.test.ts", ms: 5200, ceilingMs: 5000 },
    ]);
    assert.deepEqual(timeViolations([{ file: "new.test.ts", ms: 4900 }], ceilings), []);
  });

  it("passes a listed file under its listed time", () => {
    assert.deepEqual(timeViolations([{ file: "slow.test.ts", ms: 39_000 }], ceilings), []);
  });

  it("fails a listed file over its listed time", () => {
    assert.deepEqual(timeViolations([{ file: "slow.test.ts", ms: 41_000 }], ceilings), [
      { file: "slow.test.ts", ms: 41_000, ceilingMs: 40_000 },
    ]);
  });

  it("stretches every ceiling by an explicit margin, leaving the list as it is", () => {
    const times = [
      { file: "new.test.ts", ms: 9000 },
      { file: "slow.test.ts", ms: 70_000 },
    ];
    assert.deepEqual(timeViolations(times, ceilings, 2), []);
    assert.deepEqual(timeViolations(times, ceilings, 1.5), [
      { file: "new.test.ts", ms: 9000, ceilingMs: 7500 },
      { file: "slow.test.ts", ms: 70_000, ceilingMs: 60_000 },
    ]);
  });
});

describe("when a time ceiling fails the run", () => {
  it("fails a run on CI, where the ceilings were measured", () => {
    assert.equal(timesFail({ ci: "true", shard: undefined }), true);
  });

  it("fails a CI shard, wherever it runs", () => {
    assert.equal(timesFail({ ci: undefined, shard: "2/5" }), true);
  });

  it("only warns on a local run: a busy PC is no CI runner", () => {
    assert.equal(timesFail({ ci: undefined, shard: undefined }), false);
    assert.equal(timesFail({ ci: "", shard: undefined }), false);
  });
});

describe("reading the file times", () => {
  const root = join(tmpdir(), "repo");

  it("reads each line's file, relative to the repository, and its time", () => {
    const text = [
      JSON.stringify({ file: join(root, "apps", "a.test.ts"), ms: 120 }),
      JSON.stringify({ file: join(root, "b.test.ts"), ms: 30 }),
      "",
    ].join("\n");
    assert.deepEqual(parseTimes(text, root), [
      { file: "apps/a.test.ts", ms: 120 },
      { file: "b.test.ts", ms: 30 },
    ]);
  });

  it("skips a half-written line from a suite that was killed", () => {
    const text = `${JSON.stringify({ file: join(root, "a.test.ts"), ms: 120 })}\n{"file":"a.te`;
    assert.deepEqual(parseTimes(text, root), [{ file: "a.test.ts", ms: 120 }]);
  });

  it("skips a line that parses but isn't a file's time", () => {
    assert.deepEqual(parseTimes('null\n{"file":3}\n[]\n', root), []);
  });
});

describe("the file times reporter", () => {
  it("writes each file's whole time, its loading included", () => {
    const dir = mkdtempSync(join(tmpdir(), "wave-reporter-"));
    try {
      writeFileSync(
        join(dir, "slow.test.mjs"),
        'import { test } from "node:test";\nawait new Promise((r) => setTimeout(r, 300));\ntest("quick", () => {});\n',
      );
      const out = join(dir, "times.jsonl");
      const reporter = new URL("./file-times-reporter.mjs", import.meta.url).href;
      const reporterArgs = [`--test-reporter=${reporter}`, `--test-reporter-destination=${out}`];
      execFileSync(process.execPath, ["--test", ...reporterArgs, "slow.test.mjs"], {
        cwd: dir,
        // Under node --test, a nested runner would report to this one instead.
        env: { ...process.env, NODE_TEST_CONTEXT: undefined },
        windowsHide: true,
      });
      const lines = readFileSync(out, "utf8").trim().split("\n");
      assert.equal(lines.length, 1);
      const { file, ms } = JSON.parse(lines[0] ?? "") as { file: string; ms: number };
      assert.equal(file, join(dir, "slow.test.mjs"));
      assert.ok(ms >= 300, String(ms));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("a file's shard weight", () => {
  it("is its listed time when it's on the list, else a small default", () => {
    const ceilings = { "slow.test.ts": 40 };
    assert.equal(weightOf("slow.test.ts", "", ceilings).weight, 40_000);
    const other = weightOf("quick.test.ts", "x".repeat(100_000), ceilings).weight;
    assert.ok(other > 0 && other < 5000, String(other));
  });

  it("keeps the heavy marker for a file that needs a shard of its own", () => {
    assert.equal(weightOf("a.test.ts", "// ci: heavy\n", {}).heavy, true);
    assert.equal(weightOf("a.test.ts", "const x = 1;", {}).heavy, false);
  });

  it("weighs a heavy file several times its time, since it keeps the runner busy", () => {
    const ceilings = { "a.test.ts": 10 };
    assert.equal(weightOf("a.test.ts", "// ci: heavy\n", ceilings).weight, 10_000 * HEAVY_FACTOR);
    assert.equal(weightOf("a.test.ts", "const x = 1;", ceilings).weight, 10_000);
  });
});

describe("the repository's suites", () => {
  it("hold every package with tests, and the root's scripts tests", () => {
    const suites = loadSuites();
    const dirs = suites.map((s) => s.dir).toSorted();
    for (const dir of [".", "apps/desktop", "apps/mobile", "packages/client", "packages/core"])
      assert.ok(dirs.includes(dir), dir);
    for (const suite of suites) assert.ok(suite.tests.length > 0, suite.dir);
    assert.ok(suites.find((s) => s.dir === ".")?.tests.includes("scripts/ci/run-tests.test.ts"));
  });
});

it("uses the WaveNeon2280Tests mutex for a full run or a global change only", () => {
  assert.equal(needsGlobalTestMutex(true, []), true);
  assert.equal(needsGlobalTestMutex(false, ["pnpm-lock.yaml"]), true);
  assert.equal(needsGlobalTestMutex(false, ["scripts/ci/run-tests.ts"]), true);
  assert.equal(needsGlobalTestMutex(false, ["packages/core/src/queue.ts"]), false);
});

it("isolates process-heavy gate fixtures without changing selection or dropping sibling files", () => {
  const suite = { dir: ".", name: "scripts", options: [], tests: [], workspaceDeps: [] };
  const a = "scripts/ci/gate.test.ts";
  const b = "scripts/ci/gate-reuse.test.ts";
  const files = [a, "other.test.ts", b];
  assert.deepEqual(scheduleTests([{ suite, files }]), [
    { suite, files: [a], alone: true },
    { suite, files: [b], alone: true },
    { suite, files: ["other.test.ts"], alone: false },
  ]);
  assert.deepEqual(scheduleTests([{ suite, files: [b] }]), [{ suite, files: [b], alone: true }]);
});

describe("local gate file retries", () => {
  const suite = (dir: string, files: string[]) => ({
    dir,
    name: dir,
    options: [],
    tests: files,
    workspaceDeps: [],
  });
  const scripts = suite(".", ["scripts/ci/gate.test.ts", "quick.ts", "slow.ts"]);
  const core = suite("packages/core", ["packages/core/other.ts"]);
  const plan = scheduleTests([scripts, core].map((suite) => ({ suite, files: suite.tests })));
  const policy = { ceilings: { "slow.ts": 7 }, margin: 2, retrySlowFiles: true };
  it("runs selected fixtures first, then retries only slow files once in isolation in their own packages", async () => {
    const calls: string[] = [];
    let active = 0;
    const result = await executeTests(plan, policy, async (suite, files) => {
      calls.push(suite.dir + " " + files.join(" "));
      const retry = calls.length > 3;
      if (retry) assert.equal(active, 0);
      active++;
      await Promise.resolve();
      active--;
      return {
        code: 0,
        times: files.map((file) => ({
          file,
          ms:
            file === "slow.ts"
              ? retry
                ? 14000
                : 14001
              : file === "packages/core/other.ts"
                ? retry
                  ? 9999
                  : 10001
                : 1,
        })),
      };
    });
    assert.deepEqual(calls, [
      ". scripts/ci/gate.test.ts",
      ". quick.ts slow.ts",
      "packages/core packages/core/other.ts",
      "packages/core packages/core/other.ts",
      ". slow.ts",
    ]);
    assert.equal(result.failed, false);
    assert.deepEqual(
      result.over.map((v) => v.ms),
      [10001, 14001],
    );
    assert.deepEqual(
      result.retries.map((r) => r.ms),
      [9999, 14000],
    );
  });

  const initial = (files: string[]) =>
    files.map((file) => ({ file, ms: file === "slow.ts" ? 14001 : 1 }));
  it("keeps an isolated failure even if every sibling passes and another file is slow", async () => {
    const result = await executeTests(plan, policy, async (_, files) => ({
      code: files.includes("scripts/ci/gate.test.ts") ? 1 : 0,
      times: initial(files),
    }));
    assert.equal(result.failed, true);
    assert.deepEqual(result.failedSuites, ["."]);
    assert.deepEqual(result.retries, []);
  });
  it("preserves ordinary and hosted executions without retry", async () => {
    const result = await executeTests(
      plan,
      { ...policy, retrySlowFiles: false },
      async (_, files) => ({ code: 0, times: initial(files) }),
    );
    assert.deepEqual(result.retries, []);
    assert.equal(result.over.length, 1);
  });
  it("rejects another overrun, a failed test, or missing, mismatched and invalid evidence", async () => {
    const row = { file: "slow.ts", ms: 1 };
    for (const retry of [
      { code: 0, times: initial(["slow.ts"]) },
      { code: 1, times: [row] },
      { code: 0, times: [] },
      { code: 0, times: [{ ...row, file: "quick.ts" }] },
      { code: 0, times: [row, row] },
      { code: 0, times: [{ ...row, ms: -1 }] },
    ]) {
      const result = await executeTests(plan, policy, async (_, files) =>
        files.length === 1 && files[0] === "slow.ts" ? retry : { code: 0, times: initial(files) },
      );
      assert.equal(result.failed, true, JSON.stringify(retry));
      assert.equal(result.retries.length, 1);
    }
  });
  it("refuses incomplete local timing evidence before retrying", async () => {
    const result = await executeTests(plan, policy, async (_, files) => ({
      code: 0,
      times: initial(files).filter((t) => t.file !== "quick.ts"),
    }));
    assert.equal(result.failed, true);
    assert.deepEqual(result.retries, []);
  });
});
