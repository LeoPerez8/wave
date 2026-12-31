import assert from "node:assert/strict";
import test from "node:test";

import { flightAt, flightFrame, homeFrom, keptUnder, type FlightLeg } from "./flightPath.ts";

const row = { left: 24, top: 480, right: 72, bottom: 528 };
const page = { left: 0, top: 0, right: 384, bottom: 384 };
const leg: FlightLeg = {
  from: row,
  base: { width: 384, height: 384 },
  radius: { from: 24, to: 0 },
  opacity: { from: 1, to: 1 },
  lift: 0,
  window: [0, 1],
  ease: "inOut",
};

/** The box a view of [leg]'s size covers once its transform applies. */
const seen = (at: number, of: FlightLeg, to = page) => {
  const { translateX, translateY, scaleX, scaleY } = flightFrame(at, of, to);
  const { width, height } = of.base;
  const left = translateX + (width * (1 - scaleX)) / 2;
  const top = translateY + (height * (1 - scaleY)) / 2;
  return { left, top, right: left + width * scaleX, bottom: top + height * scaleY };
};

test("a copy covers its source exactly at the start and its destination at the end", () => {
  assert.deepEqual(seen(0, leg), row);
  assert.deepEqual(seen(1, leg), page);
});

test("the corner seen on screen is each end's own, however small the copy is drawn", () => {
  const start = flightFrame(0, leg, page);
  assert.equal(start.borderRadius * start.scaleX, 24);
  assert.equal(flightFrame(1, leg, page).borderRadius, 0);
});

test("a text keeps its letters' proportions and its left edge while its size changes", () => {
  const title = { left: 60, top: 40, right: 360, bottom: 72 };
  const text: FlightLeg = {
    ...leg,
    from: { left: 24, top: 200, right: 104, bottom: 220 },
    base: { width: 300, height: 32 },
    text: { from: 15, to: 30 },
  };
  const start = flightFrame(0, text, title);
  assert.equal(start.scaleX, 0.5);
  assert.equal(start.scaleY, 0.5);
  const from = seen(0, text, title);
  assert.equal(from.left, 24);
  assert.equal((from.top + from.bottom) / 2, 210);
  assert.deepEqual(seen(1, text, title), title);
});

test("a lifted path arcs up in the middle and leaves both ends alone", () => {
  const lifted = { ...leg, lift: 26 };
  assert.equal(seen(0, lifted).top, 480);
  assert.ok(Math.abs(seen(1, lifted).top) < 1e-9);
  assert.equal(seen(0.5, leg).top - seen(0.5, lifted).top, 26);
});

test("a copy moves only within its part of the flight", () => {
  const late = { window: [0.2, 0.6], ease: "inOut" } as const;
  assert.equal(flightAt(0.1, late), 0);
  assert.equal(Math.round(flightAt(0.4, late) * 1e6) / 1e6, 0.5);
  assert.equal(flightAt(0.8, late), 1);
  assert.equal(flightAt(0.5, { window: [0, 1], ease: "out" }), 0.875);
});

test("a copy takes off from where its source had moved to, at the size it had shrunk to", () => {
  const moved = { left: 100, top: 600, right: 124, bottom: 624 };
  const start = flightFrame(0, leg, page, moved);
  assert.equal(start.scaleX * leg.base.width, 24);
  assert.equal(start.translateY + leg.base.height / 2, 612);
  assert.equal(start.borderRadius * start.scaleX, 12, "its corner shrank with it");
  assert.deepEqual(seen(1, leg), page);
});

test("turned round, it starts back from its own path and ends on its source wherever that is", () => {
  const now = { left: 0, top: 700, right: 40, bottom: 740 };
  assert.deepEqual(homeFrom(0.4, 0.4, row, now), row);
  assert.deepEqual(homeFrom(0, 0.4, row, now), now);
  assert.equal(homeFrom(0.2, 0.4, row, now).top, 590);
});

test("a destination may say how much of the copy shows there", () => {
  assert.equal(flightFrame(1, leg, { ...page, opacity: 0 }).opacity, 0);
  assert.equal(flightFrame(0.5, leg, { ...page, opacity: 0 }).opacity, 0.5);
});

test("a swinging path steps aside in the middle and leaves both ends alone", () => {
  const swung = { ...leg, swing: 80 };
  assert.equal(flightFrame(0, swung, page).translateX, flightFrame(0, leg, page).translateX);
  assert.equal(
    Math.round(flightFrame(0.5, swung, page).translateX - flightFrame(0.5, leg, page).translateX),
    80,
  );
});

test("a playlist's name goes under its growing cover and never touches it, whatever row it leaves", () => {
  const cover = { left: 24, top: 160, right: 360, bottom: 496 };
  const title = { left: 24, top: 512, right: 214, bottom: 546 };
  const window = [0.12, 0.9] as const;
  for (const top of [120, 284, 480, 650]) {
    const small = { left: 24, top, right: 72, bottom: top + 48 };
    const words = { left: 84, top: top + 5, right: 190, bottom: top + 25 };
    const own = { leg: { from: words, window, ease: "inOut" as const }, to: title };
    const over = { leg: { from: small, window, ease: "inOut" as const }, to: cover };
    const mix = (from: number, to: number, at: number) => from + (to - from) * at;
    for (let step = 0; step <= 100; step++) {
      const at = flightAt(step / 100, over.leg);
      const down = keptUnder(step / 100, own, over);
      const beside = mix(words.left, title.left, at) >= mix(small.right, cover.right, at);
      const under = mix(words.top, title.top, at) + down >= mix(small.bottom, cover.bottom, at);
      assert.ok(beside || under, `row at ${top}, ${step}% of the way`);
    }
    assert.ok(Math.abs(keptUnder(0, own, over)) < 1e-9, "it leaves from its row");
    assert.ok(Math.abs(keptUnder(1, own, over)) < 1e-9, "and lands in its place");
  }
});
