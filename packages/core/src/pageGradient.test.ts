import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  contrastRatio,
  groundGradient,
  NOW_PLAYING_FADE,
  PAGE_TOP_FADE,
  pageGradientPalette,
  readPageGradient,
  storedPageGradient,
} from "./index.ts";

// Wave's own tokens (apps/mobile/global.css): the ground, then ink, graphite and teal.
const dark = { scheme: "dark", ground: "#000000", ink: ["#e0ecef", "#a5b0b3", "#59c0ad"] } as const;
const light = {
  scheme: "light",
  ground: "#e0ecef",
  ink: ["#121b1d", "#454f52", "#006a5f"],
} as const;

const sunset = { vibrant: "#e8573a", lightVibrant: "#f2a541", darkVibrant: "#6b2d5c" };

const palettes = [
  sunset,
  { vibrant: "#ff0000" },
  { vibrant: "#ffff00", muted: "#808000" },
  { dominant: "#ffffff" },
  { dominant: "#111111" },
  { lightVibrant: "#9ee6ff", darkMuted: "#20323a" },
  { vibrant: "#00ff66", darkVibrant: "#004422" },
  { muted: "#7a6a8c" },
];

describe("the page-top gradient's look (Curto bem sutil)", () => {
  test("toned 20% toward black, then 60% of the way into the ground, in dark mode", () => {
    const gradient = groundGradient(sunset, dark, PAGE_TOP_FADE);
    // #e8573a 20% to black is #ba462e; 60% of the way on to black is #4a1c12.
    assert.equal(gradient[0]!.color, "#4a1c12");
    assert.equal(gradient[0]!.at, 0);
  });

  test("in light mode, toned 70% toward white and not mixed into the ground, so it shows", () => {
    // #e8573a 70% to white is #f8cdc4, already 4.5:1 for every ink: a clear warm
    // tint on Fog. Mixing it toward Fog's grey-blue instead, as Wave once did,
    // left #e2d5d3, which hardly showed.
    const top = groundGradient(sunset, light, PAGE_TOP_FADE)[0]!.color;
    assert.equal(top, "#f8cdc4");
    for (const ink of light.ink) assert.ok(contrastRatio(ink, top) >= 4.5);
  });

  test("reaches the plain ground 42% down and stays on it", () => {
    for (const theme of [dark, light]) {
      const gradient = groundGradient(sunset, theme, PAGE_TOP_FADE);
      assert.ok(gradient.filter((stop) => stop.at >= 0.42).every((s) => s.color === theme.ground));
      assert.equal(gradient.at(-1)!.at, 1);
    }
  });

  test("passes through no second colour", () => {
    assert.equal(PAGE_TOP_FADE.second, null);
  });

  test("keeps every ink at 4.5:1 down the whole height, in both themes", () => {
    for (const theme of [dark, light]) {
      for (const palette of palettes) {
        for (const stop of groundGradient(palette, theme, PAGE_TOP_FADE)) {
          for (const ink of theme.ink) {
            assert.ok(
              contrastRatio(ink, stop.color) >= 4.5,
              `${theme.scheme} ${JSON.stringify(palette)} ${ink} on ${stop.color}`,
            );
          }
        }
      }
    }
  });

  // Paper with a mid-tone primary colour, as an owner may pick: the primary
  // colour has little room above 4.5:1 on the ground itself.
  const paper = (primary: string) =>
    ({ scheme: "light", ground: "#f5f5f3", ink: ["#222221", "#545452"], primary }) as const;
  const magenta = { vibrant: "#b12393" };

  test("the primary colour keeps 3:1, not 4.5:1, so a mid-tone primary still leaves a tint", () => {
    const theme = paper("#147389");
    const gradient = groundGradient(magenta, theme, PAGE_TOP_FADE);
    // 4.5:1 for the primary colour too toned it to #f2e7ee, hardly off the ground.
    assert.equal(gradient[0]!.color, "#e8bddf");
    for (const stop of gradient) {
      for (const ink of theme.ink) assert.ok(contrastRatio(ink, stop.color) >= 4.5);
      assert.ok(contrastRatio(theme.primary, stop.color) >= 3);
    }
  });

  test("Now Playing still keeps the primary colour at 4.5:1 from the title down", () => {
    const theme = paper("#147389");
    const gradient = groundGradient(magenta, theme, NOW_PLAYING_FADE);
    for (const stop of gradient.filter((s) => s.at >= NOW_PLAYING_FADE.legibleFrom)) {
      assert.ok(contrastRatio(theme.primary, stop.color) >= 4.5, stop.color);
    }
  });

  test("no palette gives the plain ground", () => {
    const gradient = groundGradient(null, dark, PAGE_TOP_FADE);
    assert.ok(gradient.every((stop) => stop.color === dark.ground));
  });
});

describe("the page-top gradient setting", () => {
  test("is off by default", () => {
    assert.equal(readPageGradient(null), "off");
  });

  test("reads back each mode it stored", () => {
    for (const mode of ["off", "cover", "primary"] as const) {
      assert.equal(readPageGradient(storedPageGradient(mode)), mode);
    }
  });

  test("stores nothing when off, so it syncs as the default", () => {
    assert.equal(storedPageGradient("off"), null);
  });

  test("the switch's former on reads as Cover", () => {
    assert.equal(storedPageGradient("cover"), "on");
    assert.equal(readPageGradient("on"), "cover");
  });

  test("anything unknown reads as off", () => {
    for (const stored of ["", "off", "true", "1", "ON", "PRIMARY"]) {
      assert.equal(readPageGradient(stored), "off", stored);
    }
  });
});

describe("which colours a page takes", () => {
  const playing = { vibrant: "#123456" };
  const cover = { vibrant: "#abcdef" };

  test("a page without a cover of its own takes the playing song's", () => {
    assert.equal(pageGradientPalette(null, playing), playing);
  });

  test("nothing playing leaves such a page without colour", () => {
    assert.equal(pageGradientPalette(null, null), null);
  });

  test("an album, playlist or artist page takes its cover's", () => {
    assert.equal(pageGradientPalette({ palette: cover }, playing), cover);
  });

  test("a cover with no colours known falls back to the playing song's", () => {
    assert.equal(pageGradientPalette({ palette: null }, playing), playing);
  });

  test("while its cover's colours load, the page shows none, not the playing song's", () => {
    assert.equal(pageGradientPalette("loading", playing), null);
  });

  test("with the primary colour, a page without a cover takes it, playing or not", () => {
    assert.deepEqual(pageGradientPalette(null, playing, "#a99af0"), { vibrant: "#a99af0" });
    assert.deepEqual(pageGradientPalette(null, null, "#a99af0"), { vibrant: "#a99af0" });
  });

  test("with the primary colour, an album, playlist or artist page keeps its cover's", () => {
    assert.equal(pageGradientPalette({ palette: cover }, playing, "#a99af0"), cover);
    assert.equal(pageGradientPalette("loading", playing, "#a99af0"), null);
  });

  test("with the primary colour, a cover with no colours known takes the primary colour", () => {
    assert.deepEqual(pageGradientPalette({ palette: null }, playing, "#a99af0"), {
      vibrant: "#a99af0",
    });
  });

  test("the primary colour's tint keeps every ink at 4.5:1, in both themes", () => {
    for (const theme of [dark, light]) {
      const palette = pageGradientPalette(null, null, theme.ink[2]);
      const gradient = groundGradient(palette, theme, PAGE_TOP_FADE);
      assert.notEqual(gradient[0]!.color, theme.ground, theme.scheme);
      for (const stop of gradient) {
        for (const ink of theme.ink) assert.ok(contrastRatio(ink, stop.color) >= 4.5);
      }
    }
  });
});
