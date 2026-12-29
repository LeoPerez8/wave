import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  DEFAULT_THEME,
  RECAP_FIELD_GROUND,
  RECAP_FIELD_COLOURS,
  applyColourMatrix,
  contrastRatio,
  hexToHsv,
  hsvToHex,
  hueRotateMatrix,
  recapEntryField,
  recapPosterField,
  recapPosterTint,
  recapTint,
} from "./index.ts";

const teal = DEFAULT_THEME.dark.accent;
const ember = DEFAULT_THEME.dark.highlight;
const hueGap = (a: number, b: number) => Math.abs(((((a - b) % 360) + 540) % 360) - 180);

describe("recapTint", () => {
  test("the summary and album fields take the primary's hue, the artist field the secondary's", () => {
    const theme = { accent: "#7aaef5", highlight: "#e8c454" };
    for (const field of ["summary", "album"] as const) {
      const tint = recapTint(field, theme);
      assert.ok(hueGap(tint.hue, hexToHsv("#7aaef5").h) < 1, field);
    }
    assert.ok(hueGap(recapTint("artist", theme).hue, hexToHsv("#e8c454").h) < 1);
  });

  test("the turn lands each field's band colour on the theme's hue", () => {
    for (const theme of [
      { accent: "#59c0ad", highlight: "#ec9d53" },
      { accent: "#7aaef5", highlight: "#e8c454" },
      { accent: "#f08cb0", highlight: "#b5e36b" },
    ]) {
      for (const field of ["summary", "artist", "album"] as const) {
        const tint = recapTint(field, theme);
        const turned = applyColourMatrix(
          RECAP_FIELD_COLOURS[field],
          hueRotateMatrix(tint.rotation),
        );
        assert.ok(hueGap(hexToHsv(turned).h, tint.hue) < 3, `${field} → ${tint.hue}: ${turned}`);
        assert.ok(tint.rotation > -180 && tint.rotation <= 180 && Number.isInteger(tint.rotation));
      }
    }
  });

  test("a white or grey ink has no hue, so the default theme falls back to teal and ember", () => {
    const white = { accent: "#ffffff", highlight: "#121b1d" };
    assert.ok(hueGap(recapTint("summary", white).hue, hexToHsv(teal).h) < 1);
    assert.ok(hueGap(recapTint("artist", white).hue, hexToHsv(ember).h) < 1);
  });

  test("the pastel ink keeps the hue and reads on the fields' dark reading area at every hue", () => {
    for (let hue = 0; hue < 360; hue += 5) {
      const tint = recapTint("summary", {
        accent: hsvToHex({ h: hue, s: 0.6, v: 0.8 }),
        highlight: teal,
      });
      assert.ok(contrastRatio(tint.ink, RECAP_FIELD_GROUND) >= 4.5, `hue ${hue}: ${tint.ink}`);
      assert.ok(hueGap(hexToHsv(tint.ink).h, hue) < 8, `hue ${hue}: ${tint.ink}`);
    }
  });
});

describe("a field's turn", () => {
  /** The search as first written: every turn tried on the band colour, through hex. */
  const searched = (colour: string, hue: number): number => {
    let best = 0;
    let bestGap = Number.POSITIVE_INFINITY;
    for (let turn = -179; turn <= 180; turn += 1) {
      const turned = hexToHsv(applyColourMatrix(colour, hueRotateMatrix(turn))).h;
      const gap = Math.abs(((turned - hue + 540) % 360) - 180);
      if (gap < bestGap) {
        best = turn;
        bestGap = gap;
      }
    }
    return best;
  };

  test("is the one the whole search finds, for every field and hues all round the wheel", () => {
    for (const field of ["summary", "artist", "album"] as const)
      for (let hue = 0; hue < 360; hue += 3) {
        const ink = hsvToHex({ h: hue, s: 0.7, v: 0.85 });
        const tint = recapTint(field, { accent: ink, highlight: ink });
        assert.equal(
          tint.rotation,
          searched(RECAP_FIELD_COLOURS[field], tint.hue),
          `${field} at ${hue}`,
        );
      }
  });

  test("is found without trying the turns again (#2691)", (context) => {
    const theme = { accent: "#7aaef5", highlight: "#e8c454" };
    recapTint("summary", theme);
    const cos = context.mock.method(Math, "cos");
    recapTint("summary", theme);
    recapTint("summary", { accent: "#f08cb0", highlight: teal });
    assert.equal(cos.mock.callCount(), 0, "Stats asks for each tile it draws, on every open");
  });
});

describe("Recap fields", () => {
  test("song shares the artist field, habits and age use the primary, album closes the set", () => {
    assert.deepEqual([0, 1, 2, 3, 4, 5].map(recapPosterField), [
      "summary",
      "artist",
      "artist",
      "summary",
      "summary",
      "album",
    ]);
    assert.equal(recapPosterField(7), "summary");
    assert.equal(recapEntryField("month"), "summary");
    assert.equal(recapEntryField("year"), "artist");
  });
});

describe("hueRotateMatrix", () => {
  test("no rotation is the identity, and a rotation keeps greys grey", () => {
    assert.deepEqual(
      hueRotateMatrix(0).map((v) => Math.round(v * 1e6) / 1e6),
      [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0],
    );
    const m = hueRotateMatrix(137);
    for (const row of [0, 5, 10]) {
      assert.ok(Math.abs(m[row]! + m[row + 1]! + m[row + 2]! - 1) < 1e-9);
    }
  });
});

test("neutral inks keep the artwork's colours, custom inks turn the fields", () => {
  const neutral = { accent: "#ffffff", highlight: "#121b1d" };
  assert.deepEqual(
    [0, 1, 2, 3, 4, 5].map((index) => recapPosterTint(index, neutral).ink),
    ["#9bffec", "#ffce98", "#ffad85", "#9bffec", "#dfc8ff", "#9bffec"],
  );
  assert.equal(recapPosterTint(3, neutral).rotation, 0);
  const custom = { accent: "#7aaef5", highlight: "#e8c454" };
  assert.deepEqual(recapPosterTint(5, custom), recapTint("album", custom));
  assert.deepEqual(recapPosterTint(1, custom), recapTint("artist", custom));
});
