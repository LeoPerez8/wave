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

test("the time an opening gives the thread up is not held, and a step's parts add up", async () => {
  let at = 0;
  const lines: string[] = [];
  const opening = libraryOpening(
    () => at,
    (line) => lines.push(line),
  );
  const waits = async (held: number, away: number) => {
    at += held;
    await opening.givingUpThread("recording titles", async () => {
      at += away;
    });
  };
  opening.begin();
  await waits(20, 900);
  await waits(10, 900);
  opening.mark("recording titles");
  opening.end();
  assert.deepEqual(lines, []);
  opening.begin();
  await waits(40, 900);
  await waits(30, 900);
  opening.mark("recording titles");
  opening.end();
  assert.deepEqual(lines, ["The Library's opening held JS 70 ms: recording titles 70"]);
});
