import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { mobileSources } from "../perf/sourceAudit.mjs";
import { workletCalls } from "../perf/workletCalls.mjs";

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

/** What `workletCalls` finds in a screen of [code] beside a module of plain functions and worklets. */
const calledIn = (code: string, more: Record<string, string> = {}): string[] =>
  workletCalls({
    "motion/pace.ts": `
      export const plain = (ms) => ms;
      export const steps = { go: (ms) => ms };
      export const moves = (ms) => { "worklet"; return ms; };`,
    "motion/index.ts": `export { plain as renamed } from "./pace";`,
    "screen.tsx": `
      import * as Haptics from "expo-haptics";
      import { withTiming, useAnimatedStyle } from "react-native-reanimated";
      import { plain, moves, steps } from "@/motion/pace";
      import { renamed } from "./motion";
      ${code}`,
    ...more,
  }).map((found) => found.replace("screen.tsx: ", ""));

test("a worklet's call to what isn't one is found, however the worklet is made", () => {
  for (const code of [
    `const a = () => { "worklet"; plain(1); };`,
    `useAnimatedStyle(() => ({ opacity: plain(1) }));`,
    `const read = () => plain(1); useDerivedValue(read);`,
    `useAnimatedReaction(() => 1, () => plain(1));`,
    `usePanGesture({ onUpdate: () => { plain(1); } });`,
    `const config = { onUpdate() { plain(1); } }; usePanGesture(config);`,
    `value.set(withTiming(1, {}, () => plain(1)));`,
    `const a = () => { "worklet"; later(() => plain(1)); };`,
    `const a = () => { "worklet"; return withTiming(1, { easing: plain }); };`,
  ])
    assert.deepEqual(calledIn(code), ["plain"], code);
  assert.deepEqual(calledIn(`const a = () => { "worklet"; renamed(1); };`), ["renamed"]);
  assert.deepEqual(calledIn(`const a = () => { "worklet"; steps.go(1); };`), ["steps.go"]);
  assert.deepEqual(calledIn(`const a = () => { "worklet"; Haptics.tick(); };`), ["Haptics.tick"]);
  assert.deepEqual(
    calledIn(`function Page() { const own = () => 1; useAnimatedStyle(() => own()); }`),
    ["own"],
  );
});

test("a worklet may call another, hand a function to the JS thread, and name its own", () => {
  for (const code of [
    `const a = () => { "worklet"; moves(1); withTiming(1); };`,
    `const a = () => { "worklet"; scheduleOnRN(plain, 1); };`,
    `const a = () => { "worklet"; const plain = () => 1; plain(); };`,
    `const a = (plain) => { "worklet"; plain(1); };`,
    `usePanGesture({ runOnJS: true, onUpdate: () => plain(1) });`,
    `const a = () => plain(1);`,
  ])
    assert.deepEqual(calledIn(code), [], code);
});

test("a module's Android file is the one a worklet calls", () => {
  const code = `const a = () => { "worklet"; moves(1); };`;
  const android = { "motion/pace.android.ts": `export const moves = (ms) => ms;` };
  assert.deepEqual(calledIn(code, android), ["moves"]);
});

test("no worklet calls a function that only the JS thread has", () => {
  const files = mobileSources(SRC);
  const core = join(SRC, "../../../packages/core/src");
  for (const file of readdirSync(core, { recursive: true, encoding: "utf8" }))
    if (/(?<!\.test)\.ts$/.test(file))
      files[`@wave/core/${file.replaceAll("\\", "/")}`] = readFileSync(join(core, file), "utf8");
  assert.deepEqual(workletCalls(files), []);
});
