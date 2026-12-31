import assert from "node:assert/strict";
import { test } from "node:test";

import { libraryOpening } from "./libraryOpening.ts";

test("a slow opening says what each of its steps held, and a fast one says nothing", () => {
  let at = 0;
  const lines: string[] = [];
  const opening = libraryOpening(
    () => at,
    (line) => lines.push(line),
  );
  const run = (steps: readonly (readonly [string, number])[]) => {
    opening.begin();
    for (const [name, ms] of steps) {
      at += ms;
      opening.mark(name);
    }
    opening.end();
  };
  run([
    ["open the file", 4],
    ["set up and migrate", 20],
  ]);
  assert.deepEqual(lines, []);
  run([
    ["open the file", 4],
    ["set up and migrate", 700],
  ]);
  assert.deepEqual(lines, [
    "The Library's opening held JS 704 ms: open the file 4, set up and migrate 700",
  ]);
});
