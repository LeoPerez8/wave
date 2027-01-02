import assert from "node:assert/strict";
import { test } from "node:test";

import { compareHalves, readShot } from "./rowIcons.ts";

const GROUND = 0x101010ff;
/** A 6 × 5 screen: a status line, the page between its magenta lines, and a row below. */
const screen = (page: readonly (readonly number[])[]) => {
  const rows = [
    [1, 2, 3, 4, 5, 6],
    Array<number>(6).fill(0xff00ffff),
    ...page,
    Array<number>(6).fill(0xff00ffff),
    [6, 5, 4, 3, 2, 1],
  ];
  const raw = Buffer.alloc(16 + rows.length * 24);
  raw.writeUInt32LE(6, 0);
  raw.writeUInt32LE(rows.length, 4);
  rows.flat().forEach((pixel, i) => raw.writeUInt32BE(pixel, 16 + i * 4));
  return readShot(raw);
};

test("equal halves have no pixel off, whatever is outside the lines", () => {
  const row = [0xaabbccff, GROUND, GROUND];
  assert.deepEqual(compareHalves(screen([[...row, ...row]])), {
    inked: 1,
    off: 0,
    worst: 0,
    ground: GROUND,
  });
});

test("one step of one channel is a difference", () => {
  const { off, worst } = compareHalves(
    screen([[0xaabbccff, GROUND, GROUND, 0xaabbcdff, GROUND, GROUND]]),
  );
  assert.deepEqual({ off, worst }, { off: 1, worst: 1 });
});

test("a missing or blank page is no pass", () => {
  assert.throws(() => compareHalves(screen([Array<number>(6).fill(GROUND)])), /blank/);
  const shot = screen([]);
  shot.pixels.fill(GROUND);
  assert.throws(() => compareHalves(shot), /isn't on screen/);
});
