import assert from "node:assert/strict";
import test from "node:test";
import { findBugs } from "./bugs.ts";
import { couldNotice, readTrace } from "./coverage.ts";

const SOURCE = "const a = (x) => { if (x) { save(); } send(); };";
const [condition, save, send] = findBugs("a.ts", SOURCE);
const bugs = new Map([["a.ts", [condition!, save!, send!]]]);
const at = (text: string): number => SOURCE.indexOf(text);
const ranges = [
  [0, SOURCE.length, 1],
  [at("(x) =>"), SOURCE.length - 1, 1],
  [at("{ save"), at(" send"), 0],
];
const written = (path: string, of: readonly (readonly number[])[]): string =>
  `started\n${JSON.stringify([{ path, ranges: of }])}\n`;
const noticed = (text: string, length = SOURCE.length, names = false) =>
  [condition, save, send].map((bug) =>
    couldNotice(
      readTrace(text, bugs, () => length),
      bug!,
      names,
    ),
  );

test("a test could notice only a bug in code it ran", () => {
  assert.deepEqual(noticed(written("a.ts", ranges)), [true, false, true]);
  assert.deepEqual(noticed(written("b.ts", ranges)), [false, false, false]);
  // Two processes ran it, and one went into the block.
  const inside = [...ranges.slice(0, 2), [at("{ save"), at(" send"), 2]];
  assert.ok(noticed(written("a.ts", ranges) + written("a.ts", inside)).every(Boolean));
});

test("a test could notice any bug when nobody knows what it ran", () => {
  const all = [true, true, true];
  assert.deepEqual(noticed("started\n"), all);
  assert.deepEqual(noticed(`${written("a.ts", ranges)}started\n`), all);
  // Compiled another way, so its places are others.
  assert.deepEqual(noticed(written("a.ts", ranges), SOURCE.length + 5), all);
  // It names the file and never loaded it as a module.
  assert.deepEqual(noticed(written("b.ts", ranges), SOURCE.length, true), all);
});
