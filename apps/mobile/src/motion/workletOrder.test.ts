import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const SRC = join(import.meta.dirname, "..");

/**
 * The names a module's own worklets use before the module defines them. A worklet takes what it
 * uses with it as it is defined, so on the phone such a name is undefined and the call crashes;
 * a unit test, where the worklet is a plain function, passes (#3354).
 */
const usedTooEarly = (source: string): string[] => {
  // A top-level statement starts a line; what is inside one is indented.
  const statements = source.split(/^(?=(?:export )?(?:const|function|let) )/m);
  const names = statements.map(
    (statement) => /^(?:export )?(?:const|let) (\w+)/.exec(statement)?.[1],
  );
  return statements.flatMap((statement, at) => {
    if (!/^ {2}"worklet";$/m.test(statement)) return [];
    const code = statement.replace(/\/\*[^]*?\*\/|\/\/.*$/gm, "");
    return names
      .slice(at + 1)
      .filter((name): name is string => name !== undefined)
      .filter((name) => new RegExp(`(?<![.\\w])${name}\\b(?!\\??:)`).test(code));
  });
};

test("a worklet's names are found when they are defined after it", () => {
  const later = `const early = () => {\n  "worklet";\n  return late(1);\n};\nconst late = 2;\n`;
  assert.deepEqual(usedTooEarly(later), ["late"]);
  assert.deepEqual(
    usedTooEarly(
      later
        .split(/(?=const late)/)
        .reverse()
        .join(""),
    ),
    [],
  );
});

test("no worklet uses what its module defines after it", () => {
  const found = readdirSync(SRC, { recursive: true, encoding: "utf8" })
    .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file))
    .flatMap((file) =>
      usedTooEarly(readFileSync(join(SRC, file), "utf8")).map((name) => `${file}: ${name}`),
    );
  assert.deepEqual(found, []);
});
