import assert from "node:assert/strict";
import test from "node:test";

import { lookReveal, rememberThemeRevealOrigin, takeThemeRevealOrigin } from "./themeReveal.ts";

test("theme reveal starts at the pressed swatch and consumes its origin once", () => {
  rememberThemeRevealOrigin(24, 80, 500);
  assert.deepEqual(takeThemeRevealOrigin(700), { x: 24, y: 80 });
  assert.equal(takeThemeRevealOrigin(700), null);
});

test("theme reveal ignores missing, invalid, stale and future press geometry", () => {
  rememberThemeRevealOrigin(Number.NaN, 20, 500);
  assert.equal(takeThemeRevealOrigin(500), null);
  rememberThemeRevealOrigin(20, 30, 500);
  assert.equal(takeThemeRevealOrigin(1_500), null);
  rememberThemeRevealOrigin(20, 30, 500);
  assert.equal(takeThemeRevealOrigin(499), null);
});

const WINDOW = { width: 384, height: 832 };
const CARD = { left: 24, top: 390, right: 136, bottom: 550, radius: 16 };
const TOUCH = { x: 300, y: 700 };

test("a Look grows out of its card, and goes back into the card where it is by then", () => {
  let place = CARD;
  const origin = { card: () => place, touch: null };
  assert.deepEqual(lookReveal(true, origin, TOUCH, WINDOW), {
    kind: "card",
    card: CARD,
    opening: true,
  });
  place = { ...CARD, top: 90, bottom: 250 };
  assert.deepEqual(lookReveal(false, origin, TOUCH, WINDOW), {
    kind: "card",
    card: place,
    opening: false,
  });
});

test("with its card gone or scrolled away a Look spreads from the finger, else from where it came", () => {
  const away = { ...CARD, left: -200, right: -88 };
  for (const card of [undefined, () => undefined, () => away]) {
    const origin = { card, touch: { x: 10, y: 20 } };
    assert.deepEqual(lookReveal(false, origin, TOUCH, WINDOW), { kind: "point", at: TOUCH });
    assert.deepEqual(lookReveal(false, origin, null, WINDOW), {
      kind: "point",
      at: { x: 10, y: 20 },
    });
    assert.equal(lookReveal(false, { card, touch: null }, null, WINDOW), null);
  }
});
