import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  importSpecifiers,
  isGlobalChange,
  isScanner,
  loadSuites,
  parseTestCommand,
  selectAffected,
  shardFiles,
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

  it("give each heavy file a shard of its own, and the rest to the other shards", () => {
    const heavy = [
      ...files,
      { file: "heavy.test.ts", weight: 50, heavy: true },
      { file: "heavier.test.ts", weight: 60, heavy: true },
    ];
    const shards = [1, 2, 3, 4].map((i) => [...shardFiles(heavy, i, 4)]);
    assert.deepEqual(shards[0], ["heavier.test.ts"]);
    assert.deepEqual(shards[1], ["heavy.test.ts"]);
    assert.equal((shards[2]?.length ?? 0) + (shards[3]?.length ?? 0), files.length);
    assert.ok(Math.abs((shards[2]?.length ?? 0) - (shards[3]?.length ?? 0)) <= 1);
  });

  it("refuse a shard outside the count", () => {
    assert.throws(() => shardFiles(files, 0, 4));
    assert.throws(() => shardFiles(files, 5, 4));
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
