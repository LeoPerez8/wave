import assert from "node:assert/strict";
import { test } from "node:test";
import { catalogueOf } from "@wave/core";

import { flapAt, stationBoard } from "./stationFlaps.ts";

const written = (flaps: ReturnType<typeof stationBoard>["digits"]) =>
  flaps.map(({ faces }) => faces.at(-1)).join("");

test("every hour and weekday of both languages is what the board stops at", () => {
  for (const language of ["en", "pt-BR"] as const) {
    const { recap } = catalogueOf(language);
    for (let hour = 0; hour < 24; hour++) {
      const shown = recap.hour(hour);
      const { digits, suffix } = stationBoard(shown, "x");
      assert.equal(written(digits) + suffix, shown.replace(" ", ""));
      assert.ok(digits.length <= 2 && suffix.length <= 2);
    }
    for (const day of recap.dayNames) {
      const { letters } = stationBoard("9h", day);
      assert.ok(letters.length <= 9);
      assert.ok(day.toUpperCase().startsWith(written(letters)));
    }
  }
  assert.equal(written(stationBoard("9h", "Segunda-feira").letters), "SEGUNDA");
});

test("the board starts blank and every flap has stopped by the end", () => {
  const { digits, letters } = stationBoard("12 AM", "Wednesday");
  for (const { faces, start, length } of [...digits, ...letters]) {
    assert.equal(faces[flapAt(0, faces.length, start, length).from], " ");
    assert.ok(faces.length > 3, "even a zero flips");
    assert.ok(start + length <= 1);
    assert.deepEqual(flapAt(1, faces.length, start, length), {
      from: faces.length - 1,
      to: faces.length - 1,
      turn: 1,
    });
  }
});

test("a flap turns one face at a time, slower as it stops", () => {
  let last = 0;
  const changes: number[] = [];
  for (let at = 0; at <= 1000; at++) {
    const { from, turn } = flapAt(at / 1000, 6, 0, 1);
    assert.ok(turn >= 0 && turn <= 1);
    assert.ok(from === last || from === last + 1);
    if (from !== last) changes.push(at);
    last = from;
  }
  assert.equal(last, 5);
  assert.ok(changes[4]! - changes[3]! > changes[1]! - changes[0]!);
});
