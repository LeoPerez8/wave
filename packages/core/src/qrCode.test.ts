import assert from "node:assert/strict";
import { test } from "node:test";

import { qrModules } from "./qrCode.ts";

const finderAt = (modules: boolean[][], x0: number, y0: number): boolean =>
  Array.from({ length: 7 }, (_, dy) =>
    Array.from({ length: 7 }, (_, dx) => {
      const ring = Math.max(Math.abs(dx - 3), Math.abs(dy - 3));
      return modules[y0 + dy]![x0 + dx] === (ring !== 2);
    }).every(Boolean),
  ).every(Boolean);

test("a party address fits version 4 with its three finder patterns", () => {
  const modules = qrModules("http://192.168.0.12:8417/f/Xb3kP9qLm2Zt7Vw4Nc8Rd1")!;
  assert.equal(modules.length, 33);
  assert.ok(finderAt(modules, 0, 0));
  assert.ok(finderAt(modules, 26, 0));
  assert.ok(finderAt(modules, 0, 26));
  // The dark module beside the lower format bits.
  assert.equal(modules[33 - 8]![8], true);
});

test("the size follows the length: version 1 for a short text, null past version 6", () => {
  assert.equal(qrModules("hi")!.length, 21);
  assert.equal(qrModules("x".repeat(106))!.length, 41);
  assert.equal(qrModules("x".repeat(107)), null);
});

test("both copies of the format bits agree, whatever mask is forced", () => {
  for (let mask = 0; mask < 8; mask++) {
    const modules = qrModules("wave", mask)!;
    const size = modules.length;
    const first = [
      ...[0, 1, 2, 3, 4, 5, 7, 8].map((y) => modules[y]![8]),
      ...[7, 5, 4, 3, 2, 1, 0].map((x) => modules[8]![x]),
    ];
    const second = [
      ...Array.from({ length: 8 }, (_, i) => modules[8]![size - 1 - i]),
      ...Array.from({ length: 7 }, (_, i) => modules[size - 7 + i]![8]),
    ];
    assert.deepEqual(first, second, `mask ${mask}`);
  }
});
