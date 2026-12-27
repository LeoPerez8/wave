import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  contrastRatio,
  cornerGround,
  crossfadeGround,
  groundColourAt,
  groundGradient,
  groundTops,
  NOW_PLAYING_FADE,
  plainGround,
  sameGround,
  topButtonInk,
  type Ground,
} from "./index.ts";

// Wave's own tokens (apps/mobile/global.css): the ground, then ink, graphite and teal.
const dark = {
  scheme: "dark",
  ground: "#000000",
  ink: ["#e0ecef", "#a5b0b3"],
  primary: "#59c0ad",
} as const;
const light = {
  scheme: "light",
  ground: "#e0ecef",
  ink: ["#121b1d", "#454f52"],
  primary: "#006a5f",
} as const;

// The mock's Linkin Park cover: a pink main colour and a teal second, deep or pale per scheme.
const fromZero = { vibrant: "#c06a95", darkVibrant: "#2d6a70", lightVibrant: "#8fd0cf" };
const secondOf = { dark: "#2d6a70", light: "#8fd0cf" } as const;

// System Of A Down's Toxicity as Android's Palette reads it: a cream sky and letters, the red
// "TOXICITY", the beige-brown hills (most of their browns fall in Palette's skin-tone filter), and
// the shadows' near-black maroon as the dark vibrant swatch.
const toxicity = {
  dominant: "#e8e8d0",
  vibrant: "#b82030",
  darkVibrant: "#401818",
  lightVibrant: "#e0e0b8",
  muted: "#b0a070",
  darkMuted: "#786840",
  lightMuted: "#e8e8d0",
};

const channels = (hex: string) =>
  [0, 1, 2].map((i) => Number.parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16));
const distance = (a: string, b: string) => {
  const [x, y] = [channels(a), channels(b)];
  return Math.hypot(x[0]! - y[0]!, x[1]! - y[1]!, x[2]! - y[2]!);
};

/** Every point from [from] down to the foot, across the whole width. */
const below = (from: number) => {
  const points: [number, number][] = [];
  for (let y = from; y <= 1.0001; y += 0.01) {
    for (let x = 0; x <= 1.0001; x += 0.05) points.push([x, Math.min(1, y)]);
  }
  return points;
};

describe("cornerGround: Now Playing's open view", () => {
  test("puts the main colour in the top-left corner and the second in the top-right", () => {
    for (const theme of [dark, light]) {
      const ground = cornerGround(fromZero, theme);
      assert.equal(ground.corners.length, 2);
      const left = groundColourAt(ground, 0.05, 0.15);
      const right = groundColourAt(ground, 0.95, 0.15);
      // The pink leans left, the teal right.
      const [pink, teal] = ["#c06a95", secondOf[theme.scheme]];
      assert.ok(distance(left, pink) < distance(left, teal), `${theme.scheme} left ${left}`);
      assert.ok(distance(right, teal) < distance(right, pink), `${theme.scheme} right ${right}`);
    }
  });

  test("the corners ease out before the controls, which sit on the plain ground", () => {
    for (const theme of [dark, light]) {
      const ground = cornerGround(fromZero, theme);
      for (const [x, y] of below(NOW_PLAYING_FADE.reach)) {
        assert.equal(groundColourAt(ground, x, y), theme.ground, `${theme.scheme} at ${x},${y}`);
      }
      // Above the controls there is still colour.
      assert.notEqual(groundColourAt(ground, 0.5, 0.5), theme.ground);
    }
  });

  test("text from the title down keeps 4.5:1 everywhere across the width, for any palette", () => {
    const palettes = [
      fromZero,
      { vibrant: "#ffffff", darkVibrant: "#000000" },
      { vibrant: "#000000", lightVibrant: "#ffffff" },
      { vibrant: "#ffff00", lightVibrant: "#00ffff", darkVibrant: "#ff00ff" },
      { vibrant: "#ff0088", muted: "#528983" },
      { vibrant: "#1f5fa8", lightVibrant: "#49b6c9", darkVibrant: "#0c2340" },
      { vibrant: "#8fbf6a", darkVibrant: "#2e5e3a", lightMuted: "#e8e2c8" },
      { vibrant: "#ffd400", darkVibrant: "#f6f6f6" },
      toxicity,
      { dominant: "#8a6a3a", lightMuted: "#c9b48a", muted: "#a09aa8", vibrant: "#c8202a" },
    ];
    for (const theme of [dark, light]) {
      for (const palette of palettes) {
        const ground = cornerGround(palette, theme);
        for (const [x, y] of below(NOW_PLAYING_FADE.legibleFrom)) {
          const colour = groundColourAt(ground, x, y);
          for (const ink of [...theme.ink, theme.primary]) {
            assert.ok(
              contrastRatio(ink, colour) >= 4.5,
              `${theme.scheme} ${JSON.stringify(palette)} ${ink} on ${colour} at ${x},${y}`,
            );
          }
        }
      }
    }
  });

  test("a second colour too dark to show on the ground gives way to the next that shows", () => {
    // Toxicity in dark mode: its dark vibrant swatch would leave the top-right corner black.
    const ground = cornerGround(toxicity, dark);
    assert.equal(ground.corners.length, 2);
    const left = groundColourAt(ground, 0, 0.05);
    const right = groundColourAt(ground, 1, 0.05);
    // Both top corners show a colour of their own, the red on the left and the hills' olive on the right.
    for (const corner of [left, right]) {
      assert.ok(contrastRatio(corner, dark.ground) >= 1.5, `${corner} shows on black`);
    }
    assert.ok(distance(left, "#b82030") < distance(left, "#786840"), `left ${left}`);
    assert.ok(distance(right, "#786840") < distance(right, "#b82030"), `right ${right}`);
    // A deep second colour that shows keeps its place (the mock's teal).
    assert.ok(distance(groundColourAt(cornerGround(fromZero, dark), 1, 0.05), "#2d6a70") < 80);
    // In light mode the pale second colours stay, as in the mock.
    const pale = groundColourAt(cornerGround(fromZero, light), 1, 0.05);
    assert.ok(distance(pale, "#8fd0cf") < distance(pale, "#c06a95"), `light right ${pale}`);
  });

  test("the top buttons' ink reads over each corner", () => {
    // A pale corner on the left and a deep one on the right, in dark mode.
    const split = { vibrant: "#f4e9c8", darkVibrant: "#1a2a5a" };
    const ground = cornerGround(split, dark);
    const tops = groundTops(ground);
    // The top row samples both corners.
    assert.ok(tops.some((top) => distance(top, groundColourAt(ground, 0, 0)) < 2));
    assert.ok(tops.some((top) => distance(top, groundColourAt(ground, 1, 0)) < 2));
    // The ink picked for the worst of them reads better there than the other would.
    const inks = ["#e0ecef", "#000000"] as const;
    const ink = topButtonInk(tops, inks);
    const other = ink === inks[0] ? inks[1] : inks[0];
    const worst = (colour: string) => Math.min(...tops.map((top) => contrastRatio(colour, top)));
    assert.ok(worst(ink) >= worst(other));
  });

  test("a palette of one colour falls back to today's vertical fade, with no corners", () => {
    for (const theme of [dark, light]) {
      const ground = cornerGround({ dominant: "#e74c3c" }, theme);
      assert.deepEqual(
        ground,
        plainGround(groundGradient({ dominant: "#e74c3c" }, theme, NOW_PLAYING_FADE)),
      );
    }
  });

  test("no artwork (or Now Playing cover colours off) leaves the plain ground, with no corners", () => {
    for (const theme of [dark, light]) {
      const ground = cornerGround(null, theme);
      assert.equal(ground.corners.length, 0);
      assert.ok(ground.stops.every((stop) => stop.color === theme.ground));
    }
  });
});

describe("crossfadeGround with corners", () => {
  const pink = cornerGround(fromZero, dark);
  const blue = cornerGround({ vibrant: "#1f5fa8", darkVibrant: "#0c2340" }, dark);
  const flat = cornerGround(null, dark);

  test("a change over a settled ground fades the new corners in over the old ones", () => {
    assert.deepEqual(crossfadeGround({ base: pink, incoming: null }, blue, 1, false), {
      base: pink,
      incoming: blue,
    });
  });

  test("mid-fade, the base blends the corners on screen", () => {
    const { base } = crossfadeGround({ base: pink, incoming: blue }, flat, 0.5, false);
    for (const [x, y] of [
      [0.05, 0.1],
      [0.95, 0.1],
      [0.5, 0.3],
    ] as const) {
      const shown = groundColourAt(base, x, y);
      const from = channels(groundColourAt(pink, x, y));
      const to = channels(groundColourAt(blue, x, y));
      const half = from.map((c, i) => (c + to[i]!) / 2);
      const off = Math.hypot(...channels(shown).map((c, i) => c - half[i]!));
      // Within a few steps of the halfway colour.
      assert.ok(off < 12, `${shown} at ${x},${y}`);
    }
  });

  test("a corner only one side has fades with the blend", () => {
    const { base } = crossfadeGround({ base: flat, incoming: pink }, blue, 0.5, false);
    const shown = groundColourAt(base, 0.05, 0.1);
    assert.notEqual(shown, groundColourAt(flat, 0.05, 0.1));
    assert.notEqual(shown, groundColourAt(pink, 0.05, 0.1));
    assert.ok(
      distance(shown, groundColourAt(pink, 0.05, 0.1)) <
        distance("#000000", groundColourAt(pink, 0.05, 0.1)),
    );
  });

  test("two grounds are the same only with the same corners", () => {
    assert.ok(sameGround(pink, cornerGround(fromZero, dark)));
    assert.ok(!sameGround(pink, blue));
    const noCorners: Ground = { stops: pink.stops, corners: [] };
    assert.ok(!sameGround(pink, noCorners));
  });
});
