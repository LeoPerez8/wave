import assert from "node:assert/strict";
import test from "node:test";
import { findBugs, inject, KINDS } from "./bugs.ts";

const found = (source: string): string[] =>
  findBugs("a.ts", source).map((bug) => `${bug.kind}: ${inject(source, bug)}`);

test("each kind of bug changes the code it names", () => {
  assert.deepEqual(found("x = a < b;"), [
    "flipped comparison: x = a >= b;",
    "off by one: x = a <= b;",
  ]);
  assert.deepEqual(found("x = n - 1;"), ["off by one: x = n;", "wrong arithmetic: x = n + 1;"]);
  assert.deepEqual(found("x = a && b;"), ["removed condition: x = a;"]);
  assert.deepEqual(found("if (a) x = 2;"), ["removed condition: if (true) x = 2;"]);
  assert.deepEqual(found("if (a) x = 2; else x = 3;"), [
    "swapped branch: if (!(a)) x = 2; else x = 3;",
  ]);
  assert.deepEqual(found("x = a ? 2 : 3;"), ["swapped branch: x = !(a) ? 2 : 3;"]);
  assert.deepEqual(found("x = a ?? 2;"), ["missing fallback: x = a;"]);
  assert.deepEqual(found("x = true;"), ["wrong constant: x = false;"]);
  assert.deepEqual(found("await save();"), ["skipped step: ;"]);
  assert.equal(KINDS.length, 8);
});

test("text, types and console output get no bug", () => {
  assert.deepEqual(found('x = "a < b" + name + `c`; // a && b'), []);
  assert.deepEqual(found("type A = { ok: true }; const x = y as false;"), []);
  assert.deepEqual(found("console.error(a ? b : c);"), []);
});

test("windowsHide gets no bug, since only a person could see the window", () => {
  assert.deepEqual(found("x = { windowsHide: true, shell: false };"), [
    "wrong constant: x = { windowsHide: true, shell: true };",
  ]);
});

test("a bug says where it is", () => {
  const [bug] = findBugs("a.ts", "const x = 2;\n  if (a)\n    b = 3;\n");
  assert.deepEqual([bug?.line, bug?.before, bug?.after], [2, "if (a)", "if (true)"]);
  const [long] = findBugs("a.ts", "x =\n  a &&\n  b;\n");
  assert.deepEqual([long?.before, long?.after], ["a && b;", "a;"]);
});
