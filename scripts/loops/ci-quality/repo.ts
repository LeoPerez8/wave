// The packages whose tests run in Node, read from a copy: their code, their tests, and which tests
// reach each file.
import { globSync, readFileSync } from "node:fs";
import { join, matchesGlob, posix } from "node:path";
import { parseTestCommand } from "../../ci/run-tests.ts";
import { testsReaching } from "./sample.ts";

export type Suite = {
  /** Where its test script runs: a package, or "." for the scripts. */
  readonly dir: string;
  /** Its files share one process, as its own test script has it. */
  readonly oneProcess: boolean;
  readonly tests: ReadonlySet<string>;
  /** The source of each file, by its path from the copy's root. */
  readonly files: ReadonlyMap<string, string>;
  /** The files a bug may go in. */
  readonly code: readonly string[];
  /** The tests that can notice a bug in a file, those that import it first. */
  readonly reaching: (file: string) => { readonly direct: string[]; readonly others: string[] };
};

/** What only tests use, declarations, and this loop, which can't judge itself. */
const NOT_CODE =
  /\.d\.[cm]?ts$|(?:^|\/)(?:test[-.A-Z]|testing|fake)[^/]*$|(?:Testing|Fixture|Harness|Stubs)\.[^/]*$|\/(?:fixtures|testing)\/|\/perf\/(?:reactCompilerBuilds|frozenReads)\.ts$|^scripts\/loops\/ci-quality\//;
const TEST = /\.(?:test|spec)\.[cm]?[jt]sx?$/;

const testCommand = (copy: string, dir: string) => {
  const { scripts = {} } = JSON.parse(readFileSync(join(copy, dir, "package.json"), "utf8")) as {
    readonly scripts?: Readonly<Record<string, string>>;
  };
  try {
    return parseTestCommand(scripts[dir === "." ? "test:scripts" : "test"] ?? "");
  } catch {
    // Its tests, if any, don't run in Node.
    return null;
  }
};

const folderOf = (manifest: string): string => posix.dirname(manifest.replaceAll("\\", "/"));

/** Without the tests in [audits], which only read the code's text. */
export const readSuites = (copy: string, audits: ReadonlySet<string> = new Set()): Suite[] =>
  [
    ".",
    ...globSync("{apps,packages}/*/package.json", { cwd: copy }).map(folderOf).toSorted(),
  ].flatMap((dir) => {
    const command = testCommand(copy, dir);
    if (command === null) return [];
    const files = new Map(
      globSync(`${dir === "." ? "scripts" : dir}/**/*.{ts,tsx,mts,js,mjs,cjs,sh}`, {
        cwd: copy,
        exclude: ["**/node_modules/**"],
      })
        .map((file) => file.replaceAll("\\", "/"))
        .toSorted()
        .map((file) => [file, readFileSync(join(copy, file), "utf8")]),
    );
    const isTest = (file: string): boolean =>
      command.patterns.length === 0
        ? /\.test\.[cm]?[jt]sx?$/.test(file)
        : command.patterns.some((pattern) => matchesGlob(posix.relative(dir, file), pattern));
    const tests = new Set([...files.keys()].filter((file) => isTest(file) && !audits.has(file)));
    return [
      {
        dir,
        oneProcess: command.options.includes("--test-isolation=none"),
        tests,
        files,
        code: [...files.keys()].filter(
          (file) => !file.endsWith(".sh") && !TEST.test(file) && !NOT_CODE.test(file),
        ),
        reaching: testsReaching(files, tests, `${dir}/src/`),
      },
    ];
  });
