import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  DEFAULT_GLASS_SETTINGS,
  DEFAULT_THEME,
  LOOK_SAMPLE_COVER,
  contrastRatio,
  lookSample,
  type ThemeColors,
} from "./index.ts";

const dark = DEFAULT_THEME.dark;
const light = DEFAULT_THEME.light;
const glass = DEFAULT_GLASS_SETTINGS;

const sample = (colours: ThemeColors, over: Partial<Parameters<typeof lookSample>[0]> = {}) =>
  lookSample({
    colours,
    gradient: "off",
    nowPlayingColours: false,
    topColour: null,
    glass,
    ...over,
  });

describe("lookSample", () => {
  test("draws a Look that reads in its own colours: primary on the controls, secondary on the star", () => {
    const drawn = sample(dark);
    assert.equal(drawn.ground, dark.background);
    assert.equal(drawn.title, dark.foreground);
    assert.equal(drawn.star, dark.highlight);
    assert.equal(drawn.controls, dark.accent);
  });

  test("lays the controls' pill in the surface at the glass tint over the ground", () => {
    assert.equal(sample(dark, { glass: { ...glass, tint: 100 } }).panel, dark.surface);
    assert.equal(sample(dark, { glass: { ...glass, tint: 0 } }).panel, dark.background);
  });

  test("shows the rim as a hairline only while Rim is on", () => {
    assert.equal(sample(dark, { glass: { ...glass, rim: 0 } }).rim, 0);
    assert.ok(sample(dark, { glass: { ...glass, rim: 100 } }).rim > 0);
  });

  test("tints the top in Colour at the Top: none off, the highlight for cover colours, the custom colour", () => {
    assert.equal(sample(dark).top, null);
    for (const gradient of ["off", "cover", "custom"] as const) {
      const plain = sample(dark, { gradient });
      const tinted = sample(dark, { gradient, nowPlayingColours: true });
      assert.equal(plain.playerCorners, null);
      assert.deepEqual(tinted.playerCorners, [LOOK_SAMPLE_COVER.stops[1], LOOK_SAMPLE_COVER.sun]);
      assert.equal(tinted.top, plain.top);
    }
    assert.equal(sample(dark, { gradient: "cover" }).top, dark.highlight);
    assert.equal(sample(dark, { gradient: "custom", topColour: "#336699" }).top, "#336699");
    assert.equal(sample(dark, { gradient: "custom" }).top, dark.accent);
  });

  test("every shipped palette reads: the title 4.5:1 on the ground, the star and controls 3:1 on theirs", () => {
    for (const colours of [dark, light]) {
      const drawn = sample(colours);
      assert.ok(contrastRatio(drawn.title, drawn.ground) >= 4.5);
      assert.ok(contrastRatio(drawn.star, drawn.ground) >= 3);
      assert.ok(contrastRatio(drawn.controls, drawn.panel) >= 3);
    }
  });

  test("a palette that falls short keeps its colour's hue, pushed until it reads", () => {
    const faint: ThemeColors = {
      ...dark,
      background: "#101010",
      surface: "#202020",
      foreground: "#2a2a2a",
      accent: "#203040",
      highlight: "#3a1a10",
    };
    const drawn = sample(faint, { glass: { ...glass, tint: 100 } });
    assert.ok(contrastRatio(drawn.title, drawn.ground) >= 4.5);
    assert.ok(contrastRatio(drawn.star, drawn.ground) >= 3);
    assert.ok(contrastRatio(drawn.controls, drawn.panel) >= 3);
    // Still the Look's colours, lifted: blue stays bluer than red, the star redder than blue.
    const [r, , b] = [1, 3, 5].map((i) => parseInt(drawn.controls.slice(i, i + 2), 16));
    assert.ok((b ?? 0) > (r ?? 0));
    const [sr, , sb] = [1, 3, 5].map((i) => parseInt(drawn.star.slice(i, i + 2), 16));
    assert.ok((sr ?? 0) > (sb ?? 0));
  });

  test("a light palette that falls short darkens toward black", () => {
    const pale: ThemeColors = { ...light, background: "#fafafa", highlight: "#f0e0a0" };
    const drawn = sample(pale);
    assert.ok(contrastRatio(drawn.star, drawn.ground) >= 3);
    assert.ok(contrastRatio(drawn.star, "#000000") < contrastRatio(pale.highlight, "#000000"));
  });
});

describe("LOOK_SAMPLE_COVER", () => {
  test("is one fixed cover for every Look, so the cards compare fairly", () => {
    assert.ok(LOOK_SAMPLE_COVER.stops.length >= 2);
    for (const colour of [
      ...LOOK_SAMPLE_COVER.stops,
      LOOK_SAMPLE_COVER.sun,
      LOOK_SAMPLE_COVER.hill,
    ])
      assert.match(colour, /^#[0-9a-f]{6}$/);
  });
});
