import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  DEFAULT_THEME,
  DEFAULT_THEME_CHOICE,
  NIGHT_SLATE,
  SELECTION_OPACITY,
  SWITCH_COLOURS,
  SWITCH_TRACK_OPACITY,
  THEME_SWATCHES,
  contrastRatio,
  hsvToHex,
  hexToHsv,
  backgroundPickerColour,
  isDefaultThemeChoice,
  chooseCustomInk,
  chooseSavedInk,
  chooseThemeSwatch,
  customInkPreview,
  inkSaveState,
  pulledThemeChoice,
  readThemeChoice,
  removeSavedInk,
  resetThemeChoice,
  restoreSavedInk,
  sameThemeChoice,
  saveInk,
  storedThemeOnStart,
  themeContrastIssues,
  themeFor,
  themeSwatchRows,
  lightBackgroundColourAllowed,
  LIGHT_BACKGROUND_PICKER_RANGE,
  darkBackgroundColourAllowed,
  DARK_BACKGROUND_PICKER_RANGE,
  type ThemeChoice,
} from "./index.ts";

/** The page-top colours (#1866) a theme stored without them reads as. */
const TOP_DEFAULTS = {
  topLight: DEFAULT_THEME_CHOICE.topLight,
  topDark: DEFAULT_THEME_CHOICE.topDark,
  customTopLight: null,
  customTopDark: null,
  savedTopLight: [],
  savedTopDark: [],
  unsavedTopLight: null,
  unsavedTopDark: null,
};

const choose = (change: Partial<ThemeChoice>): ThemeChoice => ({
  ...DEFAULT_THEME_CHOICE,
  ...change,
});

/** The saved primaries Wave reads from `savedPrimary` as stored. */
const read = (savedPrimary: unknown) =>
  readThemeChoice(JSON.stringify({ ...DEFAULT_THEME_CHOICE, savedPrimary })).savedPrimary;

/** A choice as Wave stored it before saved colours, read as Wave reads it now. */
const former = (stored: Record<string, string>): ThemeChoice =>
  readThemeChoice(JSON.stringify({ ...DEFAULT_THEME_CHOICE, ...stored }));

const FORMER_PRIMARIES = ["teal", "blue", "violet", "green", "rose", "lime"];
const FORMER_SECONDARIES = ["ember", "gold", "coral", "magenta", "sky", "lemon"];

/** Lighter than `b`, measured by contrast against black. */
const brighter = (a: string, b: string): boolean =>
  contrastRatio(a, "#000000") > contrastRatio(b, "#000000");

describe("themeFor", () => {
  test("the default choice is the shipped neutrals with white inks: white in dark, the text colour in light (#793)", () => {
    const theme = themeFor(DEFAULT_THEME_CHOICE);
    assert.deepEqual(theme.dark, {
      ...DEFAULT_THEME.dark,
      accent: "#ffffff",
      highlight: "#ffffff",
    });
    assert.deepEqual(theme.light, {
      ...DEFAULT_THEME.light,
      accent: "#121b1d",
      highlight: "#121b1d",
    });
  });

  test("Teal and Ember, stored before saved colours, still give the theme Wave shipped before", () => {
    assert.deepEqual(themeFor(former({ primary: "teal", secondary: "ember" })), DEFAULT_THEME);
  });

  test("the default inks take each light ground's own text colour and stay white on every dark ground", () => {
    for (const light of THEME_SWATCHES.light)
      for (const dark of THEME_SWATCHES.dark) {
        const theme = themeFor(choose({ light: light.id, dark: dark.id }));
        assert.equal(theme.light.accent, theme.light.foreground, light.id);
        assert.equal(theme.light.highlight, theme.light.foreground, light.id);
        assert.equal(theme.dark.accent, "#ffffff", dark.id);
        assert.equal(theme.dark.highlight, "#ffffff", dark.id);
      }
  });

  test("every background with Default or a former preset meets WCAG AA in both schemes", () => {
    const failures: string[] = [];
    for (const light of THEME_SWATCHES.light)
      for (const dark of THEME_SWATCHES.dark)
        for (const primary of ["white", ...FORMER_PRIMARIES])
          for (const secondary of ["white", ...FORMER_SECONDARIES]) {
            const choice = { light: light.id, dark: dark.id, primary, secondary };
            const theme = themeFor(former(choice));
            for (const scheme of ["light", "dark"] as const)
              for (const issue of themeContrastIssues(theme[scheme]))
                failures.push(
                  `${scheme} ${Object.values(choice).join("/")}: ${issue.ink} on ${issue.on}`,
                );
          }
    assert.deepEqual(failures, []);
  });

  test("a settings switch shows off at 3:1 on every background, black, Slate and light alike (#1681)", () => {
    const failures: string[] = [];
    for (const light of THEME_SWATCHES.light)
      for (const dark of THEME_SWATCHES.dark) {
        const theme = themeFor(choose({ light: light.id, dark: dark.id }));
        for (const scheme of ["light", "dark"] as const) {
          const colours = theme[scheme];
          for (const ground of ["background", "grouped", "surface"] as const) {
            const ratio = contrastRatio(colours[SWITCH_COLOURS.off.thumb], colours[ground]);
            if (ratio < 3) failures.push(`${scheme} ${light.id}/${dark.id} on ${ground}: ${ratio}`);
          }
        }
      }
    assert.deepEqual(failures, []);
  });

  /** Every background preset, former ones included, with the default primary and a spread of custom ones. */
  const drawnSchemes = () => {
    const steps = ["00", "55", "aa", "ff"];
    const primaries = steps.flatMap((r) =>
      steps.flatMap((g) =>
        steps.map((b) => ({ primary: "custom", customPrimary: `#${r}${g}${b}` })),
      ),
    );
    const grounds = [
      { light: "fog", dark: "black" },
      { light: "sand", dark: "slate" },
      { light: "sage", dark: "graphite" },
      { light: "blush", dark: "navy" },
      { light: "lilac", dark: "forest" },
      { light: "paper", dark: "plum" },
    ];
    return grounds.flatMap((ground) =>
      [{}, ...primaries].flatMap((primary) => {
        const theme = themeFor(former({ ...ground, ...primary }));
        return (["light", "dark"] as const).map((scheme) => ({
          name: `${scheme} ${JSON.stringify({ ...ground, ...primary })}`,
          colours: theme[scheme],
        }));
      }),
    );
  };
  /** [ink] laid at [opacity] over [ground], as Android blends it. */
  const over = (ink: string, opacity: number, ground: string): string => {
    const channel = (hex: string, at: number) => Number.parseInt(hex.slice(at, at + 2), 16);
    return `#${[1, 3, 5]
      .map((at) => Math.round(channel(ink, at) * opacity + channel(ground, at) * (1 - opacity)))
      .map((value) => value.toString(16).padStart(2, "0"))
      .join("")}`;
  };

  test("a switch's thumb stands 3:1 off its track and its ground, on and off, with any primary (#2740)", () => {
    const failures: string[] = [];
    for (const { name, colours } of drawnSchemes())
      for (const state of ["on", "off"] as const)
        for (const ground of ["background", "grouped", "surface"] as const) {
          const thumb = colours[SWITCH_COLOURS[state].thumb];
          const track = over(
            colours[SWITCH_COLOURS[state].track],
            SWITCH_TRACK_OPACITY,
            colours[ground],
          );
          if (contrastRatio(thumb, track) < 3) failures.push(`${name} ${state} on its track`);
          if (contrastRatio(thumb, colours[ground]) < 3)
            failures.push(`${name} ${state} on ${ground}`);
        }
    assert.deepEqual(failures, []);
  });

  test("selected text reads at 4.5:1 on the page and on cards, with any primary (#2740)", () => {
    const failures: string[] = [];
    for (const { name, colours } of drawnSchemes())
      for (const ground of ["background", "surface"] as const) {
        const selection = over(colours.accent, SELECTION_OPACITY, colours[ground]);
        if (contrastRatio(colours.foreground, selection) < 4.5)
          failures.push(`${name} on ${ground}`);
      }
    assert.deepEqual(failures, []);
  });

  test("former dark presets become their saved custom colour", () => {
    const presets = [
      ["slate", "#0a1113"],
      ["graphite", "#141414"],
      ["navy", "#0a0f1f"],
      ["forest", "#0a130d"],
      ["plum", "#140c17"],
    ] as const;
    for (const [id, colour] of presets) {
      const choice = readThemeChoice(JSON.stringify({ dark: id }));
      assert.equal(choice.dark, "custom");
      assert.equal(choice.customDark, colour);
      assert.deepEqual(choice.savedDark, [colour]);
      assert.equal(themeFor(choice).dark.background, colour);
    }
  });

  test("the chosen background is the ground, and grouped areas share a tinted dark ground", () => {
    const theme = themeFor(former({ light: "sand", dark: "navy" }));
    assert.equal(theme.light.background, "#ede6da");
    assert.equal(theme.dark.background, "#0a0f1f");
    assert.equal(theme.dark.grouped, "#0a0f1f");
  });

  test("on another dark ground, cards and hairlines keep Night Slate's contrast steps", () => {
    const graphite = themeFor(former({ dark: "slate" })).dark;
    for (const token of ["surface", "fill", "separator"] as const) {
      const expected = contrastRatio(NIGHT_SLATE[token], NIGHT_SLATE.background);
      const actual = contrastRatio(graphite[token], graphite.background);
      assert.ok(Math.abs(actual - expected) < 0.03, `${token}: ${actual} vs ${expected}`);
    }
    assert.ok(brighter(graphite.separator, graphite.surface));
  });

  test("a light ground derives cards lighter, and groups, fills and hairlines darker, than itself", () => {
    const sand = themeFor(former({ light: "sand" })).light;
    assert.ok(brighter(sand.surface, sand.background));
    for (const token of ["grouped", "fill", "separator"] as const) {
      assert.ok(brighter(sand.background, sand[token]), token);
    }
  });

  test("a former preset keeps both of its tones as a custom colour", () => {
    const theme = themeFor(former({ primary: "blue", secondary: "coral" }));
    assert.equal(theme.light.accent, "#1f5fb8");
    assert.equal(theme.dark.accent, "#7aaef5");
    assert.equal(theme.light.highlight, "#b2402c");
    assert.equal(theme.dark.highlight, "#f5917e");
  });

  test("a swatch too light for a light ground is darkened until it reads, with a readable label on it", () => {
    const light = themeFor(former({ secondary: "lemon", primary: "lime" })).light;
    assert.notEqual(light.highlight, "#f2d22e");
    assert.ok(contrastRatio(light.highlight, light.background) >= 4.5);
    assert.ok(contrastRatio(light.highlight, light.surface) >= 4.5);
    assert.notEqual(light.accent, "#8cc63f");
    assert.ok(contrastRatio(light["on-accent"], light.accent) >= 4.5);
  });

  test("the dialog scrim follows the ground in dark mode and the text in light mode", () => {
    const theme = themeFor(former({ light: "paper", dark: "navy" }));
    assert.equal(theme.dark.scrim, "#0a0f1f");
    assert.equal(theme.light.scrim, theme.light.foreground);
  });
});

describe("readThemeChoice", () => {
  test("a fresh install has no stored choice and gets the default theme", () => {
    assert.deepEqual(readThemeChoice(null), DEFAULT_THEME_CHOICE);
  });

  test("reads back a stored choice", () => {
    const stored = {
      light: "sage",
      dark: "black",
      primary: "custom",
      secondary: "white",
      customPrimary: "#3a7bd5",
      customSecondary: null,
      savedPrimary: ["#3a7bd5", "#a99af0"],
      savedSecondary: ["#e8c454"],
      unsavedPrimary: null,
      unsavedSecondary: null,
    };
    assert.deepEqual(readThemeChoice(JSON.stringify(stored)), {
      ...stored,
      light: "custom",
      customLight: "#e1eadc",
      customDark: null,
      savedLight: ["#e1eadc"],
      savedDark: [],
      unsavedLight: null,
      unsavedDark: null,
      ...TOP_DEFAULTS,
    });
  });

  test("a choice stored before custom colours existed reads back with its presets saved", () => {
    const stored = { light: "sage", dark: "black", primary: "violet", secondary: "white" };
    assert.deepEqual(readThemeChoice(JSON.stringify(stored)), {
      ...stored,
      light: "custom",
      customLight: "#e1eadc",
      customDark: null,
      primary: "custom",
      customPrimary: "#a99af0",
      customSecondary: null,
      savedLight: ["#e1eadc"],
      savedDark: [],
      savedPrimary: ["#a99af0"],
      savedSecondary: [],
      unsavedLight: null,
      unsavedDark: null,
      ...TOP_DEFAULTS,
      unsavedPrimary: null,
      unsavedSecondary: null,
    });
  });

  test("unknown swatches and unreadable JSON fall back to the default, group by group", () => {
    assert.deepEqual(
      readThemeChoice(JSON.stringify({ light: "neon", dark: "black", primary: 3 })),
      choose({ dark: "black" }),
    );
    assert.deepEqual(readThemeChoice("{not json"), DEFAULT_THEME_CHOICE);
  });
});

describe("storedThemeOnStart", () => {
  const ranBefore = { storedTheme: null, storedIcon: null, launchThemeSaved: true };

  test("an install that ran an older Wave with nothing stored keeps teal over ember (#793)", () => {
    const stored = storedThemeOnStart(ranBefore);
    assert.notEqual(stored, null);
    assert.deepEqual(readThemeChoice(stored), {
      light: "fog",
      dark: "black",
      customLight: null,
      customDark: null,
      primary: "custom",
      secondary: "custom",
      customPrimary: "#59c0ad",
      customSecondary: "#ec9d53",
      savedLight: [],
      savedDark: [],
      savedPrimary: ["#59c0ad"],
      savedSecondary: ["#ec9d53"],
      unsavedLight: null,
      unsavedDark: null,
      ...TOP_DEFAULTS,
      unsavedPrimary: null,
      unsavedSecondary: null,
    });
    // Stored in the shape this Wave writes, so nothing is left to migrate.
    assert.deepEqual(JSON.parse(stored ?? ""), readThemeChoice(stored));
  });

  test("a fresh install stores nothing and starts on the white default", () => {
    assert.equal(storedThemeOnStart({ ...ranBefore, launchThemeSaved: false }), null);
  });

  test("a stored theme is kept as it is", () => {
    const storedTheme = JSON.stringify(choose({ primary: "custom", customPrimary: "#f08cb0" }));
    assert.equal(storedThemeOnStart({ ...ranBefore, storedTheme }), null);
  });

  test("once this Wave has stored its icon, nothing stored means the white default", () => {
    assert.equal(storedThemeOnStart({ ...ranBefore, storedIcon: "white_white" }), null);
  });
});

describe("themeSwatchRows", () => {
  test("lists light and dark backgrounds, primary and secondary, with the current choice marked", () => {
    const rows = themeSwatchRows(former({ dark: "slate", light: "sand" }), "dark");
    assert.deepEqual(
      rows.map((row) => [row.group, row.swatches.filter((s) => s.selected).map((s) => s.id)]),
      [
        ["light", []],
        ["dark", []],
        ["primary", ["white"]],
        ["secondary", ["white"]],
      ],
    );
    assert.equal(rows[0]?.saved[0]?.selected, true);
    assert.equal(rows[1]?.saved[0]?.selected, true);
  });

  test("True black is the only preset in the dark row", () => {
    const [, dark] = themeSwatchRows(DEFAULT_THEME_CHOICE, "dark");
    assert.deepEqual(
      dark?.swatches.map(({ label, colour, selected }) => ({ label, colour, selected })),
      [{ label: "True black", colour: "#000000", selected: true }],
    );
    assert.ok(dark?.custom);
  });

  test("Primary and Secondary start with a Default swatch: white in dark mode, the text colour in light (#793)", () => {
    for (const [scheme, colour, mark] of [
      ["dark", "#ffffff", "#000000"],
      ["light", "#121b1d", "#ffffff"],
    ] as const) {
      const [, , primary, secondary] = themeSwatchRows(DEFAULT_THEME_CHOICE, scheme);
      for (const row of [primary, secondary])
        assert.deepEqual(row?.swatches[0], {
          id: "white",
          label: "Default",
          colour,
          selected: true,
          mark,
        });
    }
    const [, , primary, secondary] = themeSwatchRows(
      choose({ primary: "custom", customPrimary: "#59c0ad" }),
      "dark",
    );
    assert.equal(primary?.swatches[0]?.selected, false);
    assert.equal(secondary?.swatches[0]?.selected, true);
  });

  test("Primary and Secondary offer Default and no presets (#794)", () => {
    const [, , primary, secondary] = themeSwatchRows(DEFAULT_THEME_CHOICE, "light");
    assert.deepEqual(
      primary?.swatches.map((s) => s.label),
      ["Default"],
    );
    assert.deepEqual(
      secondary?.swatches.map((s) => s.label),
      ["Default"],
    );
  });

  test("the chosen swatch's check mark is black on a pale swatch and white on a deep one", () => {
    const rows = themeSwatchRows(DEFAULT_THEME_CHOICE, "light");
    const swatch = (group: number, id: string) => rows[group]?.swatches.find((s) => s.id === id);
    assert.equal(
      themeSwatchRows(former({ light: "paper" }), "light")[0]?.saved[0]?.mark,
      "#000000",
    );
    assert.equal(swatch(1, "black")?.mark, "#ffffff");
    assert.equal(swatch(1, "black")?.mark, "#ffffff");
  });
});

describe("custom light backgrounds", () => {
  test("former light presets become the applied custom colour and the first saved colour", () => {
    const colours = ["#ede6da", "#e1eadc", "#f1e3e3", "#e6e3f1", "#f5f5f3"];
    for (const [id, colour] of ["sand", "sage", "blush", "lilac", "paper"].map((id, i) => [
      id,
      colours[i],
    ])) {
      const choice = readThemeChoice(JSON.stringify({ light: id }));
      assert.equal(choice.light, "custom");
      assert.equal(choice.customLight, colour);
      assert.deepEqual(choice.savedLight, [colour]);
      assert.equal(themeFor(choice).light.background, colour);
      assert.equal(readThemeChoice(JSON.stringify(choice)).customLight, colour);
    }
  });

  test("saved light colours share the swatch row actions and Reset keeps them", () => {
    const choice = saveInk(DEFAULT_THEME_CHOICE, "light", "#f2e9e7");
    assert.deepEqual(choice.savedLight, ["#f2e9e7"]);
    const row = themeSwatchRows(
      choose({ ...choice, light: "custom", customLight: "#f2e9e7" }),
      "light",
    )[0];
    assert.equal(row?.swatches[0]?.id, "fog");
    assert.equal(row?.swatches[0]?.selected, false);
    assert.deepEqual(
      row?.saved.map(({ hex, selected }) => ({ hex, selected })),
      [{ hex: "#f2e9e7", selected: true }],
    );
    assert.equal(
      themeSwatchRows(choose({ ...choice, light: "custom", customLight: "#f2e9e7" }), "dark")[0]
        ?.saved[0]?.colour,
      "#f2e9e7",
    );
    assert.deepEqual(resetThemeChoice(choice).savedLight, ["#f2e9e7"]);
    const applied = chooseSavedInk(choice, "light", "#f2e9e7");
    assert.equal(themeFor(applied).light.background, "#f2e9e7");
    const removed = removeSavedInk(applied, "light", "#f2e9e7");
    assert.deepEqual(removed.savedLight, []);
    assert.equal(themeFor(removed).light.background, "#f2e9e7");
  });

  test("every colour in the picker range applies unchanged and meets contrast requirements", () => {
    const { minSaturation, maxSaturation, minValue, maxValue } = LIGHT_BACKGROUND_PICKER_RANGE;
    // Many points of the grid round to one hex: each is checked once.
    const colours = new Set<string>();
    for (let hue = 0; hue < 360; hue += 1)
      for (let saturation = minSaturation; saturation <= maxSaturation + 1e-9; saturation += 0.01)
        for (let value = minValue; value <= maxValue + 1e-9; value += 0.01)
          colours.add(hsvToHex({ h: hue, s: saturation, v: value }));
    const failures: string[] = [];
    for (const hex of colours) {
      if (!lightBackgroundColourAllowed(hex)) continue;
      const theme = themeFor(chooseCustomInk(DEFAULT_THEME_CHOICE, "light", hex)).light;
      assert.equal(theme.background, hex);
      for (const issue of themeContrastIssues(theme))
        failures.push(`${hex}: ${issue.ink} on ${issue.on}`);
    }
    assert.deepEqual(failures, []);
  });
});

describe("custom dark backgrounds", () => {
  test("the stored dark id of a custom colour is one an older Wave reads as Default black", () => {
    const stored = JSON.parse(
      JSON.stringify(chooseCustomInk(DEFAULT_THEME_CHOICE, "dark", "#10131a")),
    );
    assert.equal(stored.dark, "custom");
    assert.equal(stored.customDark, "#10131a");
    // Older Waves keep `dark` only when it names a swatch they offer; "custom" was never one.
    for (const old of ["black", "slate", "graphite", "navy", "forest", "plum"])
      assert.notEqual(stored.dark, old);
    assert.equal(readThemeChoice(JSON.stringify(stored)).customDark, "#10131a");
  });

  test("the dark range takes the old presets and leaves out black, grey-light and vivid colours", () => {
    for (const hex of ["#0a1113", "#141414", "#0a0f1f", "#0a130d", "#140c17", "#10131a"])
      assert.equal(darkBackgroundColourAllowed(hex), true, hex);
    for (const hex of ["#000000", "#333333", "#abcdef", "#200000", "#ff0000"])
      assert.equal(darkBackgroundColourAllowed(hex), false, hex);
    assert.equal(chooseCustomInk(DEFAULT_THEME_CHOICE, "dark", "#abcdef"), DEFAULT_THEME_CHOICE);
  });

  test("Reset returns Dark background to Default", () => {
    const choice = chooseCustomInk(DEFAULT_THEME_CHOICE, "dark", "#10131a");
    const reset = resetThemeChoice(choice);
    assert.equal(reset.dark, "black");
    assert.equal(themeFor(reset).dark.background, "#000000");
  });

  test("saved dark colours apply unchanged, and Reset keeps them", () => {
    const choice = saveInk(DEFAULT_THEME_CHOICE, "dark", "#10131a");
    const applied = chooseSavedInk(choice, "dark", "#10131a");
    assert.equal(themeFor(applied).dark.background, "#10131a");
    assert.equal(themeSwatchRows(applied, "dark")[1]?.saved[0]?.selected, true);
    assert.deepEqual(resetThemeChoice(applied).savedDark, ["#10131a"]);
  });

  test("every colour in the dark picker range applies unchanged and meets contrast requirements", () => {
    const { minSaturation, maxSaturation, minValue, maxValue } = DARK_BACKGROUND_PICKER_RANGE;
    const failures: string[] = [];
    // Deep colours span few hex steps, so a coarser grid still reaches every corner of the range;
    // many of its points round to one hex, and each is checked once.
    const colours = new Set<string>();
    for (let hue = 0; hue < 360; hue += 3)
      for (let saturation = minSaturation; saturation <= maxSaturation + 1e-9; saturation += 0.02)
        for (let value = minValue; value <= maxValue + 1e-9; value += 0.01)
          colours.add(hsvToHex({ h: hue, s: saturation, v: value }));
    let checked = 0;
    for (const hex of colours) {
      if (!darkBackgroundColourAllowed(hex)) continue;
      checked++;
      const theme = themeFor(chooseCustomInk(DEFAULT_THEME_CHOICE, "dark", hex)).dark;
      assert.equal(theme.background, hex);
      for (const issue of themeContrastIssues(theme))
        failures.push(`${hex}: ${issue.ink} on ${issue.on}`);
    }
    assert.ok(checked > 1000, `${checked} colours checked`);
    assert.deepEqual(failures, []);
  });
});

describe("isDefaultThemeChoice", () => {
  test("only the shipped choice is the default, so Reset is off until something changes", () => {
    assert.equal(isDefaultThemeChoice(DEFAULT_THEME_CHOICE), true);
    assert.equal(isDefaultThemeChoice(readThemeChoice(null)), true);
    assert.equal(
      isDefaultThemeChoice(choose({ secondary: "custom", customSecondary: "#e8c454" })),
      false,
    );
    assert.equal(isDefaultThemeChoice(choose({ dark: "slate" })), false);
  });

  test("a kept custom colour leaves Reset on, so Reset clears it", () => {
    assert.equal(isDefaultThemeChoice(choose({ customPrimary: "#2456a8" })), false);
    assert.equal(isDefaultThemeChoice(choose({ light: "custom", customLight: "#f2e9e7" })), false);
    assert.equal(isDefaultThemeChoice(choose({ dark: "custom", customDark: "#10131a" })), false);
  });
});

describe("custom primary and secondary", () => {
  test("a stored custom colour is read back as lowercase hex and chosen", () => {
    const stored = JSON.stringify({
      ...DEFAULT_THEME_CHOICE,
      primary: "custom",
      customPrimary: "#3A7BD5",
    });
    const choice = readThemeChoice(stored);
    assert.equal(choice.primary, "custom");
    assert.equal(choice.customPrimary, "#3a7bd5");
    assert.equal(choice.customSecondary, null);
  });

  test("a custom choice without a readable colour falls back to Default", () => {
    for (const customSecondary of [undefined, "orange", "#12345", 42]) {
      const choice = readThemeChoice(
        JSON.stringify({ ...DEFAULT_THEME_CHOICE, secondary: "custom", customSecondary }),
      );
      assert.equal(choice.secondary, "white", String(customSecondary));
      assert.equal(choice.customSecondary, null);
    }
  });

  test("a custom colour applies to both schemes, as it is when it reads", () => {
    const theme = themeFor(choose({ primary: "custom", customPrimary: "#2456a8" }));
    assert.equal(theme.light.accent, "#2456a8");
    // Too deep for a black ground: brightened until it reads, as a preset would be.
    assert.notEqual(theme.dark.accent, "#2456a8");
    assert.ok(brighter(theme.dark.accent, "#2456a8"));
  });

  test("a kept custom colour doesn't apply while Default is chosen", () => {
    assert.deepEqual(
      themeFor(choose({ customSecondary: "#ff00ff" })),
      themeFor(DEFAULT_THEME_CHOICE),
    );
  });

  test("picking a custom or saved colour keeps it as hex and chooses it, the saved ones kept", () => {
    const choice = chooseCustomInk(choose({ savedPrimary: ["#f08cb0"] }), "primary", "F0A");
    assert.deepEqual(
      choice,
      choose({ primary: "custom", customPrimary: "#ff00aa", savedPrimary: ["#f08cb0"] }),
    );
    assert.equal(chooseCustomInk(choice, "primary", "not a colour"), choice);
  });

  test("the picker shows the colour that will apply in each mode", () => {
    // Pale yellow can't read on a light ground, so light mode gets a deepened tone.
    const { light, dark } = customInkPreview(
      choose({ dark: "custom", customDark: "#0a0f1f" }),
      "secondary",
      "#fff3a0",
    );
    assert.deepEqual(dark, { colour: "#fff3a0", ground: "#0a0f1f", adjusted: false });
    assert.equal(light.ground, DEFAULT_THEME.light.background);
    assert.equal(light.adjusted, true);
    assert.notEqual(light.colour, "#fff3a0");
    assert.ok(contrastRatio(light.colour, DEFAULT_THEME.light.background) >= 4.5);
    assert.ok(contrastRatio(light.colour, DEFAULT_THEME.light.surface) >= 4.5);
  });

  test("every row ends with a custom swatch, empty until a colour is picked", () => {
    const rows = themeSwatchRows(DEFAULT_THEME_CHOICE, "light");
    assert.deepEqual(
      rows.map((row) => row.custom),
      [1, 2, 3, 4].map(() => ({ picked: null, colour: null, selected: false, mark: null })),
    );
  });

  test("the custom swatch shows its colour as it applies, marked while chosen", () => {
    const rows = themeSwatchRows(
      choose({ secondary: "custom", customSecondary: "#fff3a0", customPrimary: "#2456a8" }),
      "dark",
    );
    const [, , primary, secondary] = rows;
    assert.equal(secondary?.custom?.colour, "#fff3a0");
    assert.equal(primary?.custom?.picked, "#2456a8");
    assert.equal(secondary?.custom?.selected, true);
    assert.equal(secondary?.custom?.mark, "#000000");
    assert.deepEqual(
      secondary?.swatches.filter((s) => s.selected),
      [],
    );
    // Kept but not chosen; brightened for the dark ground like the rest of the row.
    assert.equal(primary?.custom?.selected, false);
    assert.ok(primary?.custom?.colour && brighter(primary.custom.colour, "#2456a8"));
  });

  test("custom colours at the extremes still meet WCAG AA in both schemes", () => {
    const failures: string[] = [];
    for (const light of THEME_SWATCHES.light)
      for (const dark of THEME_SWATCHES.dark)
        for (const hex of ["#ffffff", "#000000", "#ffff00", "#0000ff", "#808080", "#ff0000"]) {
          const choice = choose({
            light: light.id,
            dark: dark.id,
            primary: "custom",
            customPrimary: hex,
            secondary: "custom",
            customSecondary: hex,
          });
          const theme = themeFor(choice);
          for (const scheme of ["light", "dark"] as const)
            for (const issue of themeContrastIssues(theme[scheme]))
              failures.push(`${scheme} ${light.id}/${dark.id} ${hex}: ${issue.ink} on ${issue.on}`);
        }
    assert.deepEqual(failures, []);
  });
});

describe("saved colours (#794)", () => {
  test("a preset stored before saved colours becomes the custom colour and the group's first saved one", () => {
    const stored = { light: "sand", dark: "slate", primary: "teal", secondary: "gold" };
    assert.deepEqual(readThemeChoice(JSON.stringify(stored)), {
      light: "custom",
      dark: "custom",
      customLight: "#ede6da",
      customDark: "#0a1113",
      primary: "custom",
      secondary: "custom",
      customPrimary: "#59c0ad",
      customSecondary: "#e8c454",
      savedLight: ["#ede6da"],
      savedDark: ["#0a1113"],
      savedPrimary: ["#59c0ad"],
      savedSecondary: ["#e8c454"],
      unsavedLight: null,
      unsavedDark: null,
      ...TOP_DEFAULTS,
      unsavedPrimary: null,
      unsavedSecondary: null,
    });
  });

  test("a colour kept beside a former preset is saved after it, so it can be picked again", () => {
    const choice = former({
      primary: "rose",
      customPrimary: "#2456A8",
      customSecondary: "#ffeeaa",
    });
    assert.equal(choice.primary, "custom");
    assert.equal(choice.customPrimary, "#f08cb0");
    assert.deepEqual(choice.savedPrimary, ["#f08cb0", "#2456a8"]);
    // Default secondary: its kept colour stays kept, nothing is saved.
    assert.equal(choice.secondary, "white");
    assert.equal(choice.customSecondary, "#ffeeaa");
    assert.deepEqual(choice.savedSecondary, []);
  });

  test("saved colours that aren't colours, repeats and any past four are dropped", () => {
    for (const bad of [null, "#ff0000", 7, { 0: "#ff0000" }]) assert.deepEqual(read(bad), []);
    assert.deepEqual(read(["#FF0000", "red", 3, null, "#f00", "#00ff00"]), ["#ff0000", "#00ff00"]);
    assert.deepEqual(read(["#000001", "#000002", "#000003", "#000004", "#000005"]), [
      "#000001",
      "#000002",
      "#000003",
      "#000004",
    ]);
  });

  test("Primary and Secondary show Default, the saved colours as they apply, then Custom", () => {
    const choice = choose({
      primary: "custom",
      customPrimary: "#8cc63f",
      savedPrimary: ["#2456a8", "#8cc63f"],
      savedSecondary: ["#fff3a0"],
    });
    const [light, dark, primary, secondary] = themeSwatchRows(choice, "light");
    assert.deepEqual(light?.saved, []);
    assert.deepEqual(dark?.saved, []);
    // Lime is too pale for the light ground, so its swatch shows the deepened tone.
    const lime = customInkPreview(choice, "primary", "#8cc63f").light.colour;
    assert.notEqual(lime, "#8cc63f");
    assert.deepEqual(primary?.saved, [
      { hex: "#2456a8", colour: "#2456a8", selected: false, mark: "#ffffff" },
      { hex: "#8cc63f", colour: lime, selected: true, mark: "#ffffff" },
    ]);
    assert.equal(primary?.swatches[0]?.selected, false);
    // Its colour is a saved one, which is marked: the custom swatch shows the hue wheel.
    assert.deepEqual(primary?.custom, {
      picked: "#8cc63f",
      colour: null,
      selected: false,
      mark: null,
    });
    assert.equal(secondary?.saved[0]?.selected, false);
    assert.equal(secondary?.swatches[0]?.selected, true);
  });

  test("a custom colour that isn't saved is marked on the custom swatch", () => {
    const choice = choose({
      secondary: "custom",
      customSecondary: "#ff00aa",
      savedSecondary: ["#e8c454"],
    });
    const [, , , secondary] = themeSwatchRows(choice, "dark");
    assert.equal(secondary?.custom?.selected, true);
    assert.equal(secondary?.custom?.colour, "#ff00aa");
    assert.deepEqual(
      secondary?.saved.map((s) => s.selected),
      [false],
    );
  });

  test("Save adds the picker's colour to its group's saved colours without applying it", () => {
    const choice = saveInk(DEFAULT_THEME_CHOICE, "primary", "#3A7BD5");
    assert.deepEqual(choice, choose({ savedPrimary: ["#3a7bd5"] }));
    assert.deepEqual(themeFor(choice), themeFor(DEFAULT_THEME_CHOICE));
    assert.deepEqual(saveInk(choice, "primary", "#a99af0").savedPrimary, ["#3a7bd5", "#a99af0"]);
    assert.deepEqual(saveInk(choice, "secondary", "#a99af0").savedSecondary, ["#a99af0"]);
  });

  test("Save takes up to four colours, each once", () => {
    const four = choose({ savedSecondary: ["#000001", "#000002", "#000003", "#000004"] });
    assert.equal(inkSaveState(four, "secondary", "#ff0000"), "full");
    assert.equal(saveInk(four, "secondary", "#ff0000"), four);
    assert.equal(inkSaveState(four, "primary", "#ff0000"), "ready");
    const one = choose({ savedPrimary: ["#3a7bd5"] });
    assert.equal(inkSaveState(one, "primary", "#3A7BD5"), "saved");
    assert.equal(saveInk(one, "primary", "#3A7BD5"), one);
    assert.equal(inkSaveState(one, "primary", "not a colour"), "invalid");
    assert.equal(saveInk(one, "primary", "not a colour"), one);
    // A colour already saved says so, even in a full row.
    assert.equal(inkSaveState(four, "secondary", "#000002"), "saved");
  });

  test("Remove takes a saved colour out and leaves the colours in use as they are", () => {
    const choice = choose({
      primary: "custom",
      customPrimary: "#a99af0",
      savedPrimary: ["#3a7bd5", "#a99af0", "#59c0ad"],
    });
    const removed = removeSavedInk(choice, "primary", "#A99AF0");
    assert.deepEqual(removed.savedPrimary, ["#3a7bd5", "#59c0ad"]);
    assert.deepEqual(themeFor(removed), themeFor(choice));
    // The colour still applies, now from the custom swatch.
    const [, , primary] = themeSwatchRows(removed, "dark");
    assert.equal(primary?.custom?.selected, true);
    assert.equal(primary?.custom?.colour, "#a99af0");
    assert.equal(removeSavedInk(removed, "primary", "#ffffff"), removed);
  });

  test("Reset to defaults keeps the saved colours, which leave nothing to reset", () => {
    const choice = choose({
      dark: "plum",
      primary: "custom",
      customPrimary: "#a99af0",
      savedPrimary: ["#a99af0"],
      savedSecondary: ["#e8c454", "#ff00aa"],
    });
    const reset = resetThemeChoice(choice);
    assert.deepEqual(
      reset,
      choose({ savedPrimary: ["#a99af0"], savedSecondary: ["#e8c454", "#ff00aa"] }),
    );
    assert.equal(isDefaultThemeChoice(reset), true);
    assert.equal(isDefaultThemeChoice(choice), false);
  });

  test("two choices are the same when every group and saved colour is, in order", () => {
    const choice = choose({ savedPrimary: ["#3a7bd5", "#a99af0"] });
    assert.equal(sameThemeChoice(choice, readThemeChoice(JSON.stringify(choice))), true);
    assert.equal(sameThemeChoice(choice, choose({ savedPrimary: ["#a99af0", "#3a7bd5"] })), false);
    assert.equal(sameThemeChoice(choice, { ...choice, savedSecondary: ["#3a7bd5"] }), false);
    assert.equal(sameThemeChoice(choice, { ...choice, dark: "navy" }), false);
  });
});

describe("a saved colour over an unsaved custom one", () => {
  // #3366ff picked and kept with Done, never saved; #ff8800 saved.
  const picked = chooseCustomInk(choose({ savedPrimary: ["#ff8800"] }), "primary", "#3366ff");
  const onSaved = chooseSavedInk(picked, "primary", "#ff8800");
  const customSwatch = (choice: ThemeChoice) => themeSwatchRows(choice, "dark")[2]?.custom;

  test("tapping a saved colour applies it and the Custom swatch keeps the unsaved colour", () => {
    assert.deepEqual(themeFor(onSaved), themeFor(chooseCustomInk(picked, "primary", "#ff8800")));
    const [, , primary] = themeSwatchRows(onSaved, "dark");
    assert.deepEqual(
      primary?.saved.map((swatch) => swatch.selected),
      [true],
    );
    const colour = customInkPreview(onSaved, "primary", "#3366ff").dark.colour;
    assert.equal(primary?.custom?.picked, "#3366ff");
    assert.equal(primary?.custom?.colour, colour);
    assert.equal(primary?.custom?.selected, false);
    // A Wave from before saved colours reads the saved colour as the custom one it shows.
    assert.equal(onSaved.primary, "custom");
    assert.equal(onSaved.customPrimary, "#ff8800");
  });

  test("the unsaved colour stays through another saved colour and comes back with Default", () => {
    const both = choose({ ...picked, savedPrimary: ["#ff8800", "#00aa55"] });
    const second = chooseSavedInk(chooseSavedInk(both, "primary", "#ff8800"), "primary", "#00aa55");
    assert.equal(customSwatch(second)?.picked, "#3366ff");
    const back = chooseThemeSwatch(second, "primary", "white");
    assert.deepEqual(back, { ...both, primary: "white" });
    assert.equal(customSwatch(back)?.picked, "#3366ff");
    // Tapped from Default, a saved colour keeps the custom colour Default kept.
    assert.equal(customSwatch(chooseSavedInk(back, "primary", "#ff8800"))?.picked, "#3366ff");
  });

  test("Done in the picker replaces the unsaved colour", () => {
    const done = chooseCustomInk(onSaved, "primary", "#123456");
    assert.deepEqual(done, { ...picked, customPrimary: "#123456" });
  });

  test("nothing extra is kept when the custom colour is saved too", () => {
    const savedToo = choose({
      primary: "custom",
      customPrimary: "#3366ff",
      savedPrimary: ["#3366ff", "#ff8800"],
    });
    const tapped = chooseSavedInk(savedToo, "primary", "#ff8800");
    assert.deepEqual(tapped, { ...savedToo, customPrimary: "#ff8800" });
    // Saving the unsaved colour leaves its saved swatch to show it.
    const saved = saveInk(onSaved, "primary", "#3366ff");
    assert.deepEqual(saved, {
      ...onSaved,
      unsavedPrimary: null,
      savedPrimary: ["#ff8800", "#3366ff"],
    });
    assert.equal(customSwatch(saved)?.colour, null);
  });

  test("a colour that isn't saved applies as the custom colour", () => {
    assert.deepEqual(
      chooseSavedInk(picked, "primary", "#00aa55"),
      chooseCustomInk(picked, "primary", "#00aa55"),
    );
  });

  test("removing the saved colour in use keeps it on as the custom colour", () => {
    const removed = removeSavedInk(onSaved, "primary", "#ff8800");
    assert.deepEqual(themeFor(removed), themeFor(onSaved));
    assert.deepEqual(removed, { ...onSaved, unsavedPrimary: null, savedPrimary: [] });
    const other = choose({ ...onSaved, savedPrimary: ["#ff8800", "#00aa55"] });
    assert.equal(removeSavedInk(other, "primary", "#00aa55").unsavedPrimary, "#3366ff");
  });

  test("Undo of a removal puts the colour back in its place, the custom swatch as it was", () => {
    const before = choose({ ...onSaved, savedPrimary: ["#00aa55", "#ff8800", "#111111"] });
    const removed = removeSavedInk(before, "primary", "#ff8800");
    const undo = (choice: ThemeChoice) => restoreSavedInk(choice, before, "primary", "#FF8800");
    assert.deepEqual(undo(removed), before);
    // What was chosen since stays; the custom swatch still gets back the colour it kept.
    assert.deepEqual(
      undo(chooseThemeSwatch(removed, "primary", "white")),
      chooseThemeSwatch(before, "primary", "white"),
    );
    assert.deepEqual(
      undo(chooseSavedInk(removed, "primary", "#00aa55")),
      chooseSavedInk(before, "primary", "#00aa55"),
    );
    const repicked = undo(chooseCustomInk(removed, "primary", "#222222"));
    assert.deepEqual([repicked.customPrimary, repicked.unsavedPrimary], ["#222222", null]);
    assert.deepEqual(repicked.savedPrimary, before.savedPrimary);
  });

  test("Undo of a removal leaves a colour saved again since, or a full row, alone", () => {
    const before = choose({ savedPrimary: ["#000001", "#000002", "#000003", "#000004"] });
    const removed = removeSavedInk(before, "primary", "#000001");
    for (const hex of ["#000001", "#000005"]) {
      const since = saveInk(removed, "primary", hex);
      assert.equal(restoreSavedInk(since, before, "primary", "#000001"), since);
    }
  });

  test("it is stored, read back, compared and cleared by Reset", () => {
    assert.deepEqual(readThemeChoice(JSON.stringify(onSaved)), onSaved);
    assert.equal(sameThemeChoice(onSaved, { ...onSaved, unsavedPrimary: null }), false);
    assert.equal(isDefaultThemeChoice(choose({ unsavedSecondary: "#3366ff" })), false);
    assert.equal(resetThemeChoice(onSaved).unsavedPrimary, null);
  });

  test("a stored unsaved colour reads only while a saved colour applies", () => {
    const stored = (change: Record<string, unknown>) =>
      readThemeChoice(JSON.stringify({ ...onSaved, ...change })).unsavedPrimary;
    assert.equal(stored({}), "#3366ff");
    assert.equal(stored({ unsavedPrimary: "#3366FF" }), "#3366ff");
    assert.equal(stored({ primary: "white" }), null);
    assert.equal(stored({ customPrimary: "#00aa55" }), null);
    assert.equal(stored({ unsavedPrimary: "#ff8800" }), null);
    assert.equal(stored({ unsavedPrimary: "blue" }), null);
    assert.equal(stored({ unsavedPrimary: undefined }), null);
  });
});

describe("pulledThemeChoice", () => {
  const four = ["#000001", "#000002", "#000003", "#000004"];
  const local = choose({ savedPrimary: four, savedSecondary: ["#ff00aa"] });

  test("a theme from a Wave before saved colours keeps this phone's saved colours", () => {
    // That phone picked the Blue preset and kept a custom secondary.
    const pulled = JSON.stringify({
      light: "fog",
      dark: "navy",
      primary: "blue",
      secondary: "custom",
      customPrimary: null,
      customSecondary: "#123456",
    });
    const choice = pulledThemeChoice(pulled, local);
    assert.equal(choice.dark, "custom");
    assert.equal(choice.customDark, "#0a0f1f");
    assert.equal(choice.customPrimary, "#7aaef5");
    assert.equal(choice.customSecondary, "#123456");
    // The former preset's colour goes first, as on this phone's own update.
    assert.deepEqual(choice.savedPrimary, ["#7aaef5", "#000001", "#000002", "#000003"]);
    assert.deepEqual(choice.savedSecondary, ["#ff00aa"]);
    assert.deepEqual(pulledThemeChoice(null, local).savedPrimary, four);
    const lightSaved = saveInk(DEFAULT_THEME_CHOICE, "light", "#f2e9e7");
    assert.deepEqual(pulledThemeChoice(pulled, lightSaved).savedLight, ["#f2e9e7"]);
  });

  test("a theme with saved colours takes them as they are, even none", () => {
    const pulled = JSON.stringify(choose({ savedPrimary: [], savedSecondary: ["#00aa55"] }));
    assert.deepEqual(pulledThemeChoice(pulled, local), readThemeChoice(pulled));
    const one = JSON.stringify({
      ...choose({}),
      savedPrimary: ["#00aa55"],
      savedSecondary: undefined,
    });
    assert.deepEqual(pulledThemeChoice(one, local).savedSecondary, ["#ff00aa"]);
    assert.deepEqual(pulledThemeChoice(one, local).savedPrimary, ["#00aa55"]);
  });
});

describe("backgroundPickerColour (#1778)", () => {
  test("a colour inside the row's range comes back as it is", () => {
    assert.equal(backgroundPickerColour("light", hexToHsv("#ede6da")), "#ede6da");
    assert.equal(backgroundPickerColour("dark", hexToHsv("#0a0f1f")), "#0a0f1f");
  });

  test("a colour outside the row's range comes back inside it, keeping its hue", () => {
    const light = backgroundPickerColour("light", hexToHsv("#ff0000"));
    assert.equal(lightBackgroundColourAllowed(light), true);
    assert.equal(light, "#ffe0e0");
    const dark = backgroundPickerColour("dark", hexToHsv("#000000"));
    assert.equal(darkBackgroundColourAllowed(dark), true);
    const deepBlue = backgroundPickerColour("dark", { h: 240, s: 1, v: 1 });
    assert.equal(darkBackgroundColourAllowed(deepBlue), true);
    assert.equal(hexToHsv(deepBlue).h, 240);
  });

  test("every hue, tint and brightness the picker offers is a colour the row accepts", () => {
    for (const [group, range, allowed] of [
      ["light", LIGHT_BACKGROUND_PICKER_RANGE, lightBackgroundColourAllowed],
      ["dark", DARK_BACKGROUND_PICKER_RANGE, darkBackgroundColourAllowed],
    ] as const) {
      for (let h = 0; h < 360; h += 7)
        for (let i = 0; i <= 20; i++)
          for (let j = 0; j <= 20; j++) {
            const s = range.minSaturation + ((range.maxSaturation - range.minSaturation) * i) / 20;
            const v = range.minValue + ((range.maxValue - range.minValue) * j) / 20;
            const hex = backgroundPickerColour(group, { h, s, v });
            assert.equal(allowed(hex), true, `${group} ${h} ${s} ${v} gave ${hex}`);
          }
    }
  });

  test("a background row's preview of text that isn't a colour shows the current theme's grounds", () => {
    const choice = readThemeChoice(JSON.stringify({ ...DEFAULT_THEME_CHOICE, light: "sand" }));
    const theme = themeFor(choice);
    for (const group of ["light", "dark"] as const) {
      const { light, dark } = customInkPreview(choice, group, "not a colour");
      assert.deepEqual(light, {
        colour: theme.light.background,
        ground: theme.light.background,
        adjusted: false,
      });
      assert.deepEqual(dark, {
        colour: theme.dark.background,
        ground: theme.dark.background,
        adjusted: false,
      });
    }
  });
});
