import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { contrastRatio, lyricsDimOpacity, paletteGradient, topButtonInk } from "./index.ts";

// Wave's own tokens (apps/mobile/global.css): the ground, then the text and
// control colours Now Playing sets on the gradient (ink, graphite, teal).
const dark = { scheme: "dark", ground: "#121b1d", ink: ["#e0ecef", "#a5b0b3", "#59c0ad"] } as const;
const light = {
  scheme: "light",
  ground: "#e0ecef",
  ink: ["#121b1d", "#454f52", "#006a5f"],
} as const;

/** Every ink colour reads at WCAG AA (4.5:1) on both stops. */
const readableOn = (gradient: { top: string; bottom: string }, ink: readonly string[]) =>
  ink.every(
    (colour) =>
      contrastRatio(colour, gradient.top) >= 4.5 && contrastRatio(colour, gradient.bottom) >= 4.5,
  );

describe("contrastRatio", () => {
  test("black on white is the WCAG maximum of 21:1", () => {
    assert.equal(contrastRatio("#000000", "#ffffff"), 21);
  });

  test("#767676 on white just passes 4.5:1, the usual reference grey", () => {
    assert.equal(contrastRatio("#767676", "#ffffff").toFixed(2), "4.54");
  });

  test("is the same whichever colour is in front", () => {
    assert.equal(contrastRatio("#ffffff", "#767676"), contrastRatio("#767676", "#ffffff"));
  });
});

describe("paletteGradient", () => {
  test("artwork without a palette leaves the plain ground", () => {
    assert.deepEqual(paletteGradient(null, dark), { top: "#121b1d", bottom: "#121b1d" });
    assert.deepEqual(paletteGradient({}, light), { top: "#e0ecef", bottom: "#e0ecef" });
  });

  // A navy-and-slate cover, as Android Palette reports it.
  const navy = {
    dominant: "#22436a",
    vibrant: "#3a78c4",
    darkVibrant: "#1d3b5a",
    lightVibrant: "#9cc3f0",
    muted: "#5d7189",
    darkMuted: "#2a2f3a",
    lightMuted: "#b8c4d2",
  };

  test("in dark mode it runs from the dark vibrant swatch down to the dark muted one", () => {
    assert.deepEqual(paletteGradient(navy, dark), { top: "#1d3b5a", bottom: "#2a2f3a" });
  });

  test("in light mode, a swatch too dark for the teal controls is lifted toward the ground", () => {
    // The light vibrant blue leaves the teal at about 3.6:1 as it is.
    const gradient = paletteGradient(navy, light);
    assert.ok(readableOn(gradient, light.ink), JSON.stringify(gradient));
    assert.notEqual(gradient.top, light.ground);
  });

  test("a palette of one bright colour fades from a toned version of it into the ground", () => {
    const gradient = paletteGradient({ dominant: "#e74c3c" }, dark);
    assert.ok(readableOn(gradient, dark.ink), JSON.stringify(gradient));
    assert.notEqual(gradient.top, dark.ground);
    assert.equal(gradient.bottom, dark.ground);
  });

  test("a swatch that isn't a #rrggbb colour is skipped", () => {
    const gradient = paletteGradient({ darkVibrant: "blue", darkMuted: "#2a2f3a" }, dark);
    assert.deepEqual(gradient, { top: "#2a2f3a", bottom: "#121b1d" });
  });
});

// Composite the returned alpha as an 8-bit sRGB renderer does.
const over = (ink: string, ground: string, alpha: number): string =>
  "#" +
  [1, 3, 5]
    .map((at) =>
      Math.round(
        parseInt(ink.slice(at, at + 2), 16) * alpha +
          parseInt(ground.slice(at, at + 2), 16) * (1 - alpha),
      )
        .toString(16)
        .padStart(2, "0"),
    )
    .join("");

describe("lyricsDimOpacity", () => {
  test("chooses the faintest readable ink on either stop in both themes", () => {
    for (const theme of [light, dark]) {
      for (const palette of [
        null,
        { dominant: "#ffffff" },
        { dominant: "#000000" },
        { vibrant: "#ff0088", muted: "#528983" },
      ]) {
        const gradient = paletteGradient(palette, theme);
        const ink = theme.ink[0];
        const alpha = lyricsDimOpacity([gradient.top, gradient.bottom], ink);
        const stops = [gradient.top, gradient.bottom];
        assert.ok(alpha > 0 && alpha < 1);
        assert.ok(stops.every((stop) => contrastRatio(over(ink, stop, alpha), stop) >= 3));
        assert.ok(stops.some((stop) => contrastRatio(over(ink, stop, alpha - 1 / 255), stop) < 3));
        assert.equal(lyricsDimOpacity([gradient.bottom, gradient.top], ink), alpha);
      }
    }
  });
});

describe("topButtonInk", () => {
  // Dark mode's text ink and its ground, then light mode's.
  const darkInks = ["#e0ecef", "#000000"] as const;
  const lightInks = ["#121b1d", "#e0ecef"] as const;

  test("keeps the text ink on a dark cover", () => {
    assert.equal(topButtonInk(["#2a1030"], darkInks), "#e0ecef");
  });

  test("keeps the text ink on a cover as light as a violet primary colour", () => {
    // Violet (#a99af0) reads only 3.4:1 on this red; the text ink reads well.
    assert.equal(topButtonInk(["#8c2c2a"], darkInks), "#e0ecef");
    assert.ok(contrastRatio("#e0ecef", "#8c2c2a") >= 3);
  });

  test("takes the dark ink on a light cover", () => {
    assert.equal(topButtonInk(["#f2f0ea"], darkInks), "#000000");
    assert.equal(topButtonInk(["#f5d742"], darkInks), "#000000");
  });

  test("in light mode, takes the light ink on a dark cover", () => {
    assert.equal(topButtonInk(["#f2f0ea"], lightInks), "#121b1d");
    assert.equal(topButtonInk(["#1a1a40"], lightInks), "#e0ecef");
  });

  test("during a crossfade, reads on both the colour fading out and the one fading in", () => {
    // Dark to light yellow: black would vanish on the dark one; the text ink stays readable on both.
    assert.equal(topButtonInk(["#101010", "#f5d742"], darkInks), "#e0ecef");
    assert.equal(topButtonInk(["#f2f0ea", "#f5d742"], darkInks), "#000000");
  });

  test("keeps the text ink with no colour to go by", () => {
    assert.equal(topButtonInk([], darkInks), "#e0ecef");
  });

  test("keeps the text ink while a colour isn't plain hex", () => {
    assert.equal(topButtonInk(["transparent"], darkInks), "#e0ecef");
  });
});
