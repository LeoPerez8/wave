import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

// A press whose tap the UI thread takes must be the touch's own target: React Native drops the
// lift of a view that the tap's change took away, and the next tap was lost (#3358).
test("every press under a UI-thread tap takes the touch itself", () => {
  const src = join(import.meta.dirname, "..");
  const surfaces = globSync("**/*.tsx", { cwd: src }).filter((file) =>
    readFileSync(join(src, file), "utf8").includes("= useUiTap("),
  );
  assert.ok(surfaces.length >= 4, surfaces.join());
  for (const file of surfaces)
    assert.match(readFileSync(join(src, file), "utf8"), /\{(\.\.\.)?UI_TAP_FACE\}/, file);
});
