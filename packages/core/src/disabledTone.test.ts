import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  DEFAULT_THEME,
  DEFAULT_THEME_CHOICE,
  NIGHT_SLATE,
  contrastRatio,
  disabledTone,
  themeFor,
} from "./index.ts";

const schemes = {
  light: DEFAULT_THEME.light,
  dark: DEFAULT_THEME.dark,
  "Night Slate": NIGHT_SLATE,
  "a custom ground": themeFor({ ...DEFAULT_THEME_CHOICE, dark: "#3a2f5c" }).dark,
};

describe("disabledTone", () => {
  test("an unavailable row's words stay readable on the ground, quieter than ink", () => {
    for (const [name, colors] of Object.entries(schemes)) {
      const ink = colors[disabledTone("text")];
      assert.ok(contrastRatio(ink, colors.background) >= 4.5, `${name}: ${ink} reads`);
      assert.notEqual(ink, colors.foreground, `${name}: quieter than ink`);
    }
  });

  test("an unavailable glyph still shows as a mark, quieter than the words", () => {
    for (const [name, colors] of Object.entries(schemes)) {
      const glyph = colors[disabledTone("glyph")];
      assert.ok(contrastRatio(glyph, colors.background) >= 3, `${name}: ${glyph} shows`);
      assert.ok(
        contrastRatio(glyph, colors.background) <
          contrastRatio(colors[disabledTone("text")], colors.background),
        `${name}: quieter than the words`,
      );
    }
  });
});
