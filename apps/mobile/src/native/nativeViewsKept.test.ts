/**
 * Expo builds a native view through its constructor, found by reflection. In a release build R8
 * keeps an `ExpoView`'s constructor and drops a plain view's, and mounting it takes the app down.
 */
import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const modules = join(import.meta.dirname, "../../modules");
const sources = globSync("*/android/src/main/**/*.kt", { cwd: modules }).map((path) =>
  readFileSync(join(modules, path), "utf8"),
);

test("every native view a module registers can be built in a release", () => {
  const views = sources.flatMap((text) =>
    [...text.matchAll(/\bView\((\w+)::class\)/g)].map(([, name]) => name!),
  );
  assert.ok(views.length > 10);
  const lost = views.filter((name) => {
    const declared = new RegExp(`(@Keep\\s+)?class ${name}\\([^)]*\\)\\s*:\\s*(\\w+)`);
    const [, kept, parent] = sources.map((text) => declared.exec(text)).find(Boolean) ?? [];
    return kept === undefined && parent !== "ExpoView";
  });
  assert.deepEqual(lost, [], "extend ExpoView, or mark the class @Keep");
});
