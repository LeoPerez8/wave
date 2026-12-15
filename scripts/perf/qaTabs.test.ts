import assert from "node:assert/strict";
import { test } from "node:test";
import { tabPositions } from "./qaTabs.ts";

test("the accessibility tree exposes exactly one selected tab and all five targets", () => {
  const tree = (selected: string[]) =>
    ["Home", "Library", "Playlists", "Artists", "Search"]
      .map(
        (name, i) =>
          `<node content-desc="${name}" selected="${selected.includes(name)}" bounds="[${100 * i},1500][${100 * i + 100},1580]" />`,
      )
      .join("");
  assert.deepEqual(tabPositions(tree(["Artists"]), "Artists").Home, { x: 50, y: 1540 });
  assert.throws(() => tabPositions(tree([]), "Artists"), /selected/);
  assert.throws(() => tabPositions(tree(["Artists", "Library"]), "Artists"), /selected/);
  assert.throws(() => tabPositions(tree(["Home"]), "Artists"), /selected/);
  assert.throws(
    () => tabPositions(tree(["Artists"]).replace('desc="Home"', 'desc=""'), "Artists"),
    /Home/,
  );
});
