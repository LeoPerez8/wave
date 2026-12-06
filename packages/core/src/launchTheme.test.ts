import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  DEFAULT_THEME_CHOICE,
  INK_PAIRS,
  launchSplashThemes,
  THEME_SWATCHES,
  contrastRatio,
  chooseCustomInk,
  launchTheme,
  launcherIconFor,
  readThemeChoice,
  themeFor,
  type ThemeChoice,
} from "./index.ts";
import * as core from "./index.ts";

/** The splash styles the build ships, built as the build plugin builds them. */
const LAUNCH_SPLASH_THEMES = launchSplashThemes();

/** A choice; a former preset id (#794) reads as Wave reads it now, custom and saved. */
const choose = (change: Partial<ThemeChoice>): ThemeChoice =>
  readThemeChoice(JSON.stringify({ ...DEFAULT_THEME_CHOICE, ...change }));

const choiceKey = (choice: ThemeChoice): string =>
  `${choice.light}/${choice.dark}/${choice.primary}/${choice.secondary}`;

/** The splash style a choice opens with. */
const named = (choice: Partial<ThemeChoice>) => launchTheme(choose(choice)).splashTheme;

/** The colours of the splash theme a choice opens with. */
const splash = (choice: ThemeChoice) => {
  const name = launchTheme(choice).splashTheme;
  const theme = LAUNCH_SPLASH_THEMES.find((candidate) => candidate.name === name);
  return theme && { light: theme.light, dark: theme.dark };
};

/** Every background with Default or a former preset's colour for each ink. */
const everyChoice = (): ThemeChoice[] =>
  THEME_SWATCHES.light.flatMap((light) =>
    THEME_SWATCHES.dark.flatMap((dark) =>
      ["white", "teal", "blue", "violet", "green", "rose", "lime"].flatMap((primary) =>
        ["white", "ember", "gold", "coral", "magenta", "sky", "lemon"].map((secondary) =>
          choose({ light: light.id, dark: dark.id, primary, secondary }),
        ),
      ),
    ),
  );

describe("launch splash list", () => {
  test("loading Core builds no splash list; only the build asks for it (#1004)", () => {
    for (const [name, value] of Object.entries(core))
      if (Array.isArray(value)) assert.ok(value.length < 1_000, `${name} holds ${value.length}`);
    assert.equal(typeof core.launchSplashThemes, "function");
  });

  test("the build ships a style per ink pair on the default grounds, and none per background preset", () => {
    assert.deepEqual(
      [THEME_SWATCHES.light.length, THEME_SWATCHES.dark.length],
      [1, 1],
      "only Fog and True black remain as background swatches",
    );
    assert.equal(LAUNCH_SPLASH_THEMES.length, INK_PAIRS.length - 1);
    const names = new Set(LAUNCH_SPLASH_THEMES.map((theme) => theme.name));
    for (const name of ["Wl.0.0.0.6", "Wl.0.0.4.7", "Wl.0.0.i.c"]) assert.ok(names.has(name), name);
    assert.equal(names.has("Wl.0.0.o.o"), false, "the manifest's splash isn't a style of its own");
    assert.equal(names.has("Wl.0.1.o.o"), false, "Slate's splash style is gone");
    for (const theme of LAUNCH_SPLASH_THEMES) {
      assert.equal(theme.light.background, "#e0ecef", theme.name);
      assert.equal(theme.dark.background, "#000000", theme.name);
    }
    // Every name from before the oranges (#1005): the first 25 inks, places 0–o.
    for (let primary = 0; primary < 25; primary++)
      for (let secondary = 0; secondary < 25; secondary++) {
        const name = `Wl.0.0.${primary.toString(36)}.${secondary.toString(36)}`;
        if (name !== "Wl.0.0.o.o") assert.ok(names.has(name), name);
      }
  });

  test("the splash styles fit in Android's generated style class (#1005)", () => {
    // R$style gets a field per style, two constant-pool entries each, and a
    // class holds 65,535: about 32,700 styles, some 1,300 of them the app's
    // and libraries' own. 29 inks (30,275 splash styles) fit; 37 inks
    // (49,283) failed the build.
    assert.ok(LAUNCH_SPLASH_THEMES.length <= 31_000, `${LAUNCH_SPLASH_THEMES.length} styles`);
  });

  test("an orange opens on its orange ink's style, after the earlier names (#1005)", () => {
    const orange = chooseCustomInk(DEFAULT_THEME_CHOICE, "primary", "#ff5500");
    assert.equal(launchTheme(orange).splashTheme, "Wl.0.0.p.o");
    assert.equal(launchTheme(orange).dark.primary, "#ff5600");
    assert.ok(LAUNCH_SPLASH_THEMES.some((theme) => theme.name === "Wl.0.0.q.q"));
  });
});

describe("launchTheme", () => {
  test("uses the stored icon's waves with the app's current grounds after No (#792)", () => {
    const choice = choose({ light: "sand", dark: "navy", primary: "rose", secondary: "gold" });
    const stored = launcherIconFor(choose({ primary: "teal", secondary: "ember" }));
    const launch = launchTheme(choice, stored);
    assert.deepEqual(launch.light, {
      background: "#e0ecef",
      primary: "#006a5f",
      secondary: "#a14f09",
    });
    assert.deepEqual(launch.dark, {
      background: "#000000",
      primary: "#14b7a6",
      secondary: "#f5b83d",
    });
    const style = LAUNCH_SPLASH_THEMES.find((theme) => theme.name === launch.splashTheme);
    assert.deepEqual(style && { light: style.light, dark: style.dark }, {
      light: launch.light,
      dark: launch.dark,
    });
  });
  test("the shipped theme opens on the manifest's splash: white waves in dark, the text colour in light (#793)", () => {
    assert.deepEqual(launchTheme(DEFAULT_THEME_CHOICE), {
      splashTheme: null,
      light: { background: "#e0ecef", primary: "#121b1d", secondary: "#121b1d" },
      dark: { background: "#000000", primary: "#ffffff", secondary: "#ffffff" },
    });
  });

  test("the white waves take each light ground's own text colour, as the app's default inks do", () => {
    for (const light of THEME_SWATCHES.light)
      for (const dark of THEME_SWATCHES.dark) {
        const choice = choose({ light: light.id, dark: dark.id });
        const theme = themeFor(choice);
        const launch = launchTheme(choice);
        assert.deepEqual(launch.light, {
          background: theme.light.background,
          primary: theme.light.foreground,
          secondary: theme.light.foreground,
        });
        assert.deepEqual(launch.dark, {
          background: theme.dark.background,
          primary: "#ffffff",
          secondary: "#ffffff",
        });
      }
  });

  test("Teal over Ember on the shipped grounds now opens on a splash style of its own", () => {
    const choice = choose({ primary: "teal", secondary: "ember" });
    assert.equal(launchTheme(choice).splashTheme, "Wl.0.0.0.6");
    assert.deepEqual(splash(choice), {
      light: { background: "#e0ecef", primary: "#006a5f", secondary: "#a14f09" },
      dark: { background: "#000000", primary: "#14b7a6", secondary: "#f5b83d" },
    });
  });

  test("splash styles keep their names; the white ones are new (#793)", () => {
    assert.equal(named({ primary: "rose", secondary: "gold" }), "Wl.0.0.4.7");
    assert.equal(
      named({ light: "sand", dark: "navy", primary: "teal", secondary: "ember" }),
      "Wl.0.0.0.6",
    );
    assert.equal(named({ dark: "slate" }), null);
    assert.equal(named({ primary: "teal" }), "Wl.0.0.0.o");
    assert.equal(named({ secondary: "sky" }), "Wl.0.0.o.a");
  });

  test("a chosen primary or secondary opens on a splash whose logo wears it", () => {
    const choice = choose({ primary: "rose", secondary: "gold" });
    const theme = themeFor(choice);
    assert.deepEqual(splash(choice)?.light, {
      background: "#e0ecef",
      primary: theme.light.accent,
      secondary: theme.light.highlight,
    });
    assert.deepEqual(splash(choice)?.dark, {
      background: "#000000",
      primary: theme.dark.accent,
      secondary: theme.dark.highlight,
    });
  });

  test("a custom Light background opens on Fog", () => {
    const custom = chooseCustomInk(DEFAULT_THEME_CHOICE, "light", "#f2e9e7");
    assert.equal(themeFor(custom).light.background, "#f2e9e7");
    assert.equal(launchTheme(custom).light.background, "#e0ecef");
  });

  test("a custom Dark background opens on black, with the icon's waves, and the app shows it once loaded", () => {
    const custom = chooseCustomInk(
      chooseCustomInk(DEFAULT_THEME_CHOICE, "primary", "#ff5500"),
      "dark",
      "#0a0f1f",
    );
    assert.equal(themeFor(custom).dark.background, "#0a0f1f");
    const launch = launchTheme(custom);
    assert.equal(launch.dark.background, "#000000");
    assert.equal(launch.splashTheme, "Wl.0.0.p.o");
    assert.deepEqual(splash(custom), { light: launch.light, dark: launch.dark });
  });

  test("a former Dark preset migrates to a custom colour and opens on black", () => {
    const navy = readThemeChoice(
      JSON.stringify({ dark: "navy", primary: "teal", secondary: "ember" }),
    );
    assert.equal(themeFor(navy).dark.background, "#0a0f1f");
    assert.equal(launchTheme(navy).dark.background, "#000000");
    assert.equal(launchTheme(navy).splashTheme, "Wl.0.0.0.6");
  });

  test("every background with Default or a former preset's colour has a splash theme Android can name", () => {
    const names = new Set(LAUNCH_SPLASH_THEMES.map((theme) => theme.name));
    const choices = everyChoice();
    for (const choice of choices) {
      const name = launchTheme(choice).splashTheme;
      if (name !== null) assert.ok(names.has(name), `${JSON.stringify(choice)}: ${name}`);
    }
    assert.equal(LAUNCH_SPLASH_THEMES.length, INK_PAIRS.length - 1);
    assert.equal(names.size, INK_PAIRS.length - 1);
    for (const name of names) {
      assert.match(name, /^[A-Za-z][A-Za-z0-9_.]*$/);
      assert.ok(name.length <= 10, `compact Android style name: ${name}`);
    }
  });

  test("every background pair and palette ink pair ships exactly once, except the manifest default", () => {
    const choices = new Set(LAUNCH_SPLASH_THEMES.map((theme) => choiceKey(theme.choice)));
    assert.equal(
      choices.size,
      THEME_SWATCHES.light.length * THEME_SWATCHES.dark.length * INK_PAIRS.length - 1,
    );
    for (const light of THEME_SWATCHES.light) {
      for (const dark of THEME_SWATCHES.dark) {
        for (const pair of INK_PAIRS) {
          const choice = {
            ...DEFAULT_THEME_CHOICE,
            light: light.id,
            dark: dark.id,
            primary: pair.primary.id,
            secondary: pair.secondary.id,
          };
          assert.equal(
            choices.has(choiceKey(choice)),
            choiceKey(choice) !== choiceKey(DEFAULT_THEME_CHOICE),
            choiceKey(choice),
          );
        }
      }
    }
  });

  test("a splash theme carries its preset inks corrected for the chosen backgrounds", () => {
    for (const choice of [
      choose({ light: "paper", dark: "slate", primary: "lime", secondary: "lemon" }),
      choose({ primary: "blue", secondary: "sky" }),
    ]) {
      const { light, dark } = launchTheme(choice);
      assert.deepEqual(splash(choice), { light, dark });
    }
  });

  test("a palette splash uses the icon's shipped teal and ember dark inks on other grounds", () => {
    assert.deepEqual(
      splash(choose({ light: "sand", dark: "navy", primary: "teal", secondary: "ember" }))?.dark,
      {
        background: "#000000",
        primary: "#14b7a6",
        secondary: "#f5b83d",
      },
    );
  });

  test("custom cyan and red use the vivid icon inks in both native splash layers", () => {
    const choice = chooseCustomInk(
      chooseCustomInk(DEFAULT_THEME_CHOICE, "primary", "#00e9ff"),
      "secondary",
      "#ff0d00",
    );
    const name = launchTheme(choice).splashTheme;
    const selected = LAUNCH_SPLASH_THEMES.find((theme) => theme.name === name);
    assert.equal(selected?.choice.primary, "vivid209");
    assert.equal(selected?.choice.secondary, "vivid29");
    assert.deepEqual(selected?.dark, {
      background: "#000000",
      primary: "#00e5ff",
      secondary: "#ff1a1d",
    });
    assert.deepEqual(selected?.light, {
      background: "#e0ecef",
      primary: "#007380",
      secondary: "#d20003",
    });
    assert.deepEqual(launchTheme(choice).dark, selected?.dark);
    assert.deepEqual(launchTheme(choice).light, selected?.light);
  });

  test("a custom colour can still match a preset ink", () => {
    const custom = choose({ light: "sand", primary: "custom", customPrimary: "#0d2350" });
    assert.equal(
      launchTheme(custom).splashTheme,
      launchTheme(choose({ light: "sand", primary: "blue" })).splashTheme,
    );
    assert.equal(launchTheme(custom).light.primary, "#1f5fb8");
  });

  test("a kept custom colour that isn't chosen leaves the shipped splash", () => {
    assert.equal(launchTheme(choose({ customSecondary: "#ff00aa" })).splashTheme, null);
  });

  test("carries the default grounds, with the primary and secondary as the app draws them there", () => {
    const choice = choose({ light: "sage", dark: "plum", primary: "lime", secondary: "sky" });
    const theme = themeFor(choice);
    assert.equal(theme.light.background, "#e1eadc");
    assert.equal(launchTheme(choice).light.background, "#e0ecef");
    assert.equal(theme.dark.background, "#140c17");
    const onDefaults = themeFor(choose({ primary: "lime", secondary: "sky" }));
    assert.deepEqual(launchTheme(choice).dark, {
      background: "#000000",
      primary: onDefaults.dark.accent,
      secondary: onDefaults.dark.highlight,
    });
    // Lime is too pale to read on sage, so the launch screen gets the deepened tone too.
    assert.notEqual(launchTheme(choice).light.primary, "#8cc63f");
  });

  test("both waves read on the ground in every choice and mode (3:1, as for any graphic)", () => {
    for (const choice of everyChoice()) {
      const theme = launchTheme(choice);
      for (const scheme of ["light", "dark"] as const) {
        const { background, primary, secondary } = theme[scheme];
        for (const ink of [primary, secondary])
          assert.ok(
            contrastRatio(ink, background) >= 3,
            `${ink} on ${background} (${JSON.stringify(choice)}, ${scheme})`,
          );
      }
    }
  });

  test("a custom background kept under Default opens on the shipped splash", () => {
    const kept = chooseCustomInk(
      chooseCustomInk(DEFAULT_THEME_CHOICE, "light", "#f2e9e7"),
      "dark",
      "#0a0f1f",
    );
    const onDefault = choose({
      ...kept,
      light: DEFAULT_THEME_CHOICE.light,
      dark: DEFAULT_THEME_CHOICE.dark,
    });
    assert.equal(onDefault.customLight, "#f2e9e7");
    assert.equal(onDefault.customDark, "#0a0f1f");
    assert.equal(launchTheme(onDefault).splashTheme, null);
    const saved = choose({
      ...DEFAULT_THEME_CHOICE,
      savedLight: ["#f2e9e7"],
      savedDark: ["#0a0f1f"],
    });
    assert.equal(launchTheme(saved).splashTheme, null);
  });
});
