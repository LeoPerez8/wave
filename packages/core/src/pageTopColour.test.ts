import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  DEFAULT_THEME_CHOICE,
  PAGE_GRADIENT_MODES,
  PAGE_TOP_FADE,
  PAGE_TOP_PRIMARY,
  chooseCustomInk,
  chooseSavedInk,
  chooseThemeSwatch,
  customInkAllowed,
  groundGradient,
  isDefaultThemeChoice,
  pageTopCustomColour,
  pageTopSwatchRows,
  pageTopTint,
  pulledThemeChoice,
  readPageGradient,
  readThemeChoice,
  removeSavedInk,
  resetThemeChoice,
  samePageTopColours,
  sameThemeChoice,
  sameThemeColours,
  saveInk,
  storedPageGradient,
  themeFor,
  themeSwatchRows,
} from "./index.ts";
import { ptBR } from "./cataloguePtBr.ts";

const roundTrip = (choice: typeof DEFAULT_THEME_CHOICE) => readThemeChoice(JSON.stringify(choice));

describe("Colour at the Top of Pages' choices (#1866)", () => {
  test("are No colour, Album colour and Custom colour, in that order", () => {
    assert.deepEqual(PAGE_GRADIENT_MODES, ["off", "cover", "custom"]);
  });

  test("Custom colour is stored as Primary colour was, so nothing changes for whoever had it", () => {
    assert.equal(readPageGradient("primary"), "custom");
    assert.equal(storedPageGradient("custom"), "primary");
    assert.equal(readPageGradient("on"), "cover");
    assert.equal(readPageGradient(null), "off");
    assert.equal(storedPageGradient("off"), null);
  });
});

describe("the top colours in the theme choice (#1866)", () => {
  test("start on the Primary colour swatch in both modes", () => {
    assert.equal(DEFAULT_THEME_CHOICE.topLight, PAGE_TOP_PRIMARY);
    assert.equal(DEFAULT_THEME_CHOICE.topDark, PAGE_TOP_PRIMARY);
    assert.equal(pageTopCustomColour(DEFAULT_THEME_CHOICE, "light"), null);
    assert.equal(pageTopCustomColour(DEFAULT_THEME_CHOICE, "dark"), null);
  });

  test("a stored theme from before them reads as the Primary colour swatch", () => {
    const choice = readThemeChoice(JSON.stringify({ primary: "custom", customPrimary: "#ff0055" }));
    assert.equal(choice.topLight, PAGE_TOP_PRIMARY);
    assert.equal(choice.topDark, PAGE_TOP_PRIMARY);
    assert.deepEqual(choice.savedTopLight, []);
  });

  test("any colour applies, to its own mode only, and reads back as stored", () => {
    assert.equal(customInkAllowed(DEFAULT_THEME_CHOICE, "topDark", "#fafafa"), true);
    const choice = chooseCustomInk(DEFAULT_THEME_CHOICE, "topDark", "#3355ff");
    assert.equal(pageTopCustomColour(choice, "dark"), "#3355ff");
    assert.equal(pageTopCustomColour(choice, "light"), null);
    assert.deepEqual(roundTrip(choice), choice);
  });

  test("don't change the theme's colours", () => {
    const choice = chooseCustomInk(DEFAULT_THEME_CHOICE, "topLight", "#ff8800");
    assert.deepEqual(themeFor(choice), themeFor(DEFAULT_THEME_CHOICE));
    assert.equal(sameThemeColours(choice, DEFAULT_THEME_CHOICE), true);
    assert.equal(samePageTopColours(choice, DEFAULT_THEME_CHOICE), false);
    assert.equal(sameThemeChoice(choice, DEFAULT_THEME_CHOICE), false);
  });

  test("save up to four colours per mode, applied and removed as the theme's are", () => {
    let choice = DEFAULT_THEME_CHOICE;
    for (const hex of ["#000011", "#000022", "#000033", "#000044", "#000055"])
      choice = saveInk(choice, "topLight", hex);
    assert.deepEqual(choice.savedTopLight, ["#000011", "#000022", "#000033", "#000044"]);
    assert.deepEqual(choice.savedTopDark, []);
    choice = chooseSavedInk(choice, "topLight", "#000022");
    assert.equal(pageTopCustomColour(choice, "light"), "#000022");
    choice = removeSavedInk(choice, "topLight", "#000022");
    assert.equal(pageTopCustomColour(choice, "light"), "#000022");
    assert.deepEqual(roundTrip(choice), choice);
  });

  test("the Primary colour swatch goes back to following the primary colour", () => {
    const custom = chooseCustomInk(DEFAULT_THEME_CHOICE, "topLight", "#ff8800");
    const back = chooseThemeSwatch(custom, "topLight", PAGE_TOP_PRIMARY);
    assert.equal(pageTopCustomColour(back, "light"), null);
    // The custom swatch keeps its colour, to pick again.
    assert.equal(back.customTopLight, "#ff8800");
  });

  test("Reset to defaults leaves them alone and doesn't count them", () => {
    const choice = chooseCustomInk(
      saveInk(DEFAULT_THEME_CHOICE, "topDark", "#123456"),
      "topDark",
      "#3355ff",
    );
    assert.equal(isDefaultThemeChoice(choice), true);
    const reset = resetThemeChoice(chooseCustomInk(choice, "primary", "#ff0000"));
    assert.equal(pageTopCustomColour(reset, "dark"), "#3355ff");
    assert.deepEqual(reset.savedTopDark, ["#123456"]);
    assert.equal(reset.customPrimary, null);
  });

  test("a pulled theme without them keeps this phone's", () => {
    const local = chooseCustomInk(
      saveInk(DEFAULT_THEME_CHOICE, "topDark", "#123456"),
      "topDark",
      "#3355ff",
    );
    const older = JSON.stringify({
      light: "fog",
      dark: "black",
      primary: "custom",
      customPrimary: "#00ff00",
    });
    const pulled = pulledThemeChoice(older, local);
    assert.equal(pulled.customPrimary, "#00ff00");
    assert.equal(samePageTopColours(pulled, local), true);
    // One that holds them takes them as they are.
    const newer = JSON.stringify(DEFAULT_THEME_CHOICE);
    assert.equal(pageTopCustomColour(pulledThemeChoice(newer, local), "dark"), null);
  });

  test("Settings' theme rows leave them out", () => {
    const groups = themeSwatchRows(DEFAULT_THEME_CHOICE, "dark").map((row) => row.group);
    assert.deepEqual(groups, ["light", "dark", "primary", "secondary"]);
  });
});

describe("pageTopSwatchRows (#1866)", () => {
  test("a Light mode and a Dark mode row, each leading with Primary colour in its own mode", () => {
    const choice = chooseCustomInk(DEFAULT_THEME_CHOICE, "primary", "#ff0055");
    const rows = pageTopSwatchRows(choice);
    assert.deepEqual(
      rows.map((row) => row.group),
      ["topLight", "topDark"],
    );
    const theme = themeFor(choice);
    assert.equal(rows[0]!.swatches[0]!.id, PAGE_TOP_PRIMARY);
    assert.equal(rows[0]!.swatches[0]!.label, "Primary colour");
    assert.equal(rows[0]!.swatches[0]!.colour, theme.light.accent);
    assert.equal(rows[1]!.swatches[0]!.colour, theme.dark.accent);
    assert.equal(rows[0]!.swatches[0]!.selected, true);
    assert.equal(pageTopSwatchRows(choice, ptBR)[0]!.swatches[0]!.label, "Cor primária");
  });

  test("saved and custom colours show as picked, the chosen one checked", () => {
    const choice = chooseCustomInk(
      saveInk(DEFAULT_THEME_CHOICE, "topDark", "#123456"),
      "topDark",
      "#3355ff",
    );
    const dark = pageTopSwatchRows(choice)[1]!;
    assert.equal(dark.swatches[0]!.selected, false);
    assert.deepEqual(
      dark.saved.map((swatch) => [swatch.hex, swatch.colour, swatch.selected]),
      [["#123456", "#123456", false]],
    );
    assert.equal(dark.custom?.colour, "#3355ff");
    assert.equal(dark.custom?.selected, true);
    assert.equal(pageTopSwatchRows(choice)[0]!.custom?.colour, null);
  });
});

describe("pageTopTint (#1866)", () => {
  test("is the top of the page's tint for that colour in the mode, on that mode's ground", () => {
    const theme = themeFor(DEFAULT_THEME_CHOICE);
    for (const scheme of ["light", "dark"] as const) {
      const colours = theme[scheme];
      const expected = groundGradient(
        { vibrant: "#e8573a" },
        {
          scheme,
          ground: colours.background,
          ink: [colours.foreground, colours.secondary],
          primary: colours.accent,
        },
        PAGE_TOP_FADE,
      )[0]!.color;
      assert.deepEqual(pageTopTint(DEFAULT_THEME_CHOICE, scheme, "#e8573a"), {
        tint: expected,
        ground: colours.background,
        ink: colours.foreground,
      });
    }
  });
});
