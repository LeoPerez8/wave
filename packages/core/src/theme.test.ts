import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  DEFAULT_THEME,
  NIGHT_SLATE,
  RECAP_COLOURS,
  RECAP_INK,
  SWITCH_COLOURS,
  TONES,
  contrastRatio,
  themeContrastIssues,
} from "./index.ts";

describe("DEFAULT_THEME", () => {
  test("on the black ground, groups, cards, fills and separators each stand off it", () => {
    const dark = DEFAULT_THEME.dark;
    for (const token of ["grouped", "surface", "fill", "separator"] as const) {
      assert.ok(contrastRatio(dark[token], dark.background) > 1.05, token);
    }
    assert.ok(
      contrastRatio(dark.separator, dark.background) > contrastRatio(dark.surface, dark.background),
    );
  });
});

describe("NIGHT_SLATE", () => {
  test("its ground is the deepest ramp step, darker than light mode's text", () => {
    assert.equal(TONES.at(-1), NIGHT_SLATE.background);
    assert.notEqual(DEFAULT_THEME.light.foreground, NIGHT_SLATE.background);
  });
});

describe("themeContrastIssues", () => {
  test("the default themes meet WCAG AA: text 4.5:1 on ground, cards and groups, non-text 3:1", () => {
    assert.deepEqual(themeContrastIssues(DEFAULT_THEME.light), []);
    assert.deepEqual(themeContrastIssues(DEFAULT_THEME.dark), []);
  });

  test("dark text, accent and highlight stay comfortably readable on the deeper ground", () => {
    const dark = DEFAULT_THEME.dark;
    for (const ink of [dark.foreground, dark.secondary, dark.accent, dark.highlight]) {
      assert.ok(contrastRatio(ink, dark.background) >= 7, ink);
      assert.ok(contrastRatio(ink, dark.surface) >= 7, ink);
    }
  });

  test("names each pair that falls short, with its ratio and the minimum it needs", () => {
    const dim = { ...DEFAULT_THEME.dark, secondary: "#454f52", tertiary: "#293235" };
    assert.deepEqual(
      themeContrastIssues(dim).map(({ ink, on, minimum }) => `${ink} on ${on} < ${minimum}`),
      [
        "secondary on background < 4.5",
        "secondary on surface < 4.5",
        "secondary on grouped < 4.5",
        "tertiary on background < 3",
        "tertiary on surface < 3",
        "secondary on background < 3",
        "secondary on grouped < 3",
        "secondary on surface < 3",
      ],
    );
    const [first] = themeContrastIssues(dim);
    assert.ok(first !== undefined && first.ratio > 1 && first.ratio < 4.5);
  });

  test("a settings switch's off state stands 3:1 off the ground, groups and cards (#1681)", () => {
    assert.deepEqual(SWITCH_COLOURS.off, { track: "tertiary", thumb: "secondary" });
    const faint = { ...DEFAULT_THEME.dark, secondary: "#454f52" };
    const offThumb = themeContrastIssues(faint)
      .filter(({ ink, minimum }) => ink === SWITCH_COLOURS.off.thumb && minimum === 3)
      .map(({ on }) => on);
    assert.deepEqual(offThumb, ["background", "grouped", "surface"]);
  });

  test("text on the accent fill needs 4.5:1 too", () => {
    const flat = { ...DEFAULT_THEME.dark, "on-accent": "#a5b0b3" };
    assert.deepEqual(
      themeContrastIssues(flat).map(({ ink, on }) => `${ink} on ${on}`),
      ["on-accent on accent"],
    );
  });
});

describe("RECAP_COLOURS", () => {
  /** [ink] laid at [opacity] over [ground], as the app's `opacity-80` lines draw it. */
  const over = (ink: string, opacity: number, ground: string): string => {
    const channel = (hex: string, at: number) => Number.parseInt(hex.slice(at, at + 2), 16);
    return `#${[1, 3, 5]
      .map((at) =>
        Math.round(channel(ink, at) * opacity + channel(ground, at) * (1 - opacity))
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")}`;
  };

  test("keeps a Recap's white ink readable as text on every colour (4.5:1)", () => {
    assert.equal(RECAP_INK, "#ffffff");
    for (const [name, colour] of Object.entries(RECAP_COLOURS)) {
      const ratio = contrastRatio(RECAP_INK, colour);
      assert.ok(ratio >= 4.5, `white on ${name} is ${ratio.toFixed(2)}:1`);
    }
  });

  test("keeps the quieter lines, the ink at 80%, readable as text too", () => {
    for (const [name, colour] of Object.entries(RECAP_COLOURS)) {
      const ratio = contrastRatio(over(RECAP_INK, 0.8, colour), colour);
      assert.ok(ratio >= 4.5, `80% white on ${name} is ${ratio.toFixed(2)}:1`);
    }
  });

  test("takes the grey from the tone ramp (no ad-hoc greys)", () => {
    assert.ok((TONES as readonly string[]).includes(RECAP_COLOURS.grey));
  });
});
