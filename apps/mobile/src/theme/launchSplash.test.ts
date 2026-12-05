/// <reference types="node" />
// Android draws the launch splash from resources before Wave's code runs, so
// every splash theme Core can pick (`launchTheme`) has to ship as a style. The
// config plugin generates them; this checks what it generates resolves to
// Core's colours in each mode, and that the shipped splash draws the moving
// logo in the shipped theme's.
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { DEFAULT_THEME_CHOICE, launchSplashThemes, launchTheme } from "@wave/core";

import {
  addLaunchSplashColors,
  addLaunchSplashStyles,
  type ResourcesXml,
} from "../../plugins/launchSplashResources.ts";

const SHIPPED_SPLASH = "Theme.App.SplashScreen";
const LAUNCH_SPLASH_THEMES = launchSplashThemes();

/** Resources prebuild already wrote (expo-splash-screen's splash among them), which the plugin must keep. */
const existing = (): ResourcesXml => ({
  resources: {
    style: [
      { $: { name: "AppTheme", parent: "Theme.AppCompat.DayNight.NoActionBar" }, item: [] },
      {
        $: { name: SHIPPED_SPLASH, parent: "Theme.SplashScreen" },
        item: [
          { $: { name: "windowSplashScreenBackground" }, _: "@color/splashscreen_background" },
          { $: { name: "windowSplashScreenAnimatedIcon" }, _: "@drawable/splashscreen_logo" },
          { $: { name: "postSplashScreenTheme" }, _: "@style/AppTheme" },
        ],
      },
    ],
    color: [{ $: { name: "splashscreen_background" }, _: "#e0ecef" }],
  },
});

const styles = addLaunchSplashStyles(existing());
const colors = {
  light: addLaunchSplashColors(existing(), "light"),
  dark: addLaunchSplashColors(existing(), "dark"),
};

const stylesByName = new Map(styles.resources.style?.map((style) => [style.$.name, style]));
const colorsByName = {
  light: new Map(colors.light.resources.color?.map((color) => [color.$.name, color._])),
  dark: new Map(colors.dark.resources.color?.map((color) => [color.$.name, color._])),
};

const style = (name: string) => stylesByName.get(name);

/** A style's item, following its parent when it doesn't set it. */
const item = (styleName: string, itemName: string): string | undefined => {
  const found = style(styleName);
  const own = found?.item?.find((candidate) => candidate.$.name === itemName)?._;
  return own ?? (found?.$.parent ? item(found.$.parent, itemName) : undefined);
};

/** A style's colour item resolved through one mode's colour resources. */
const colour = (styleName: string, itemName: string, scheme: "light" | "dark") => {
  const name = /^@color\/(\w+)$/.exec(item(styleName, itemName) ?? "")?.[1];
  return name === undefined ? undefined : colorsByName[scheme].get(name);
};

/** The ground and the logo's colours a splash style shows in one mode. */
const shows = (styleName: string, scheme: "light" | "dark") => ({
  background: colour(styleName, "windowSplashScreenBackground", scheme),
  primary: colour(styleName, "waveLaunchPrimary", scheme),
  secondary: colour(styleName, "waveLaunchSecondary", scheme),
});

describe("launch splash styles", () => {
  test("palette styles share short colour names for identical light and dark tones", () => {
    const pairs = new Set<string>();
    for (const [name, light] of colorsByName.light) {
      if (name === "splashscreen_background") continue;
      const dark = colorsByName.dark.get(name);
      assert.ok(dark, `${name} exists in both modes`);
      const pair = `${light}/${dark}`;
      assert.equal(pairs.has(pair), false, `duplicate tones ${pair}`);
      pairs.add(pair);
      assert.ok(name.length <= 6, name);
    }
    assert.deepEqual([...colorsByName.light.keys()], [...colorsByName.dark.keys()]);
  });

  test("every splash theme Core picks shows its ground and logo colours in light and dark mode", () => {
    for (const theme of LAUNCH_SPLASH_THEMES) {
      assert.deepEqual(shows(theme.name, "light"), theme.light, `${theme.name} in light`);
      assert.deepEqual(shows(theme.name, "dark"), theme.dark, `${theme.name} in dark`);
    }
  });

  test("the shipped splash shows the shipped theme's ground and logo colours", () => {
    const shipped = launchTheme(DEFAULT_THEME_CHOICE);
    assert.deepEqual(
      { ...shows(SHIPPED_SPLASH, "light"), background: shipped.light.background },
      shipped.light,
    );
    assert.deepEqual(
      { ...shows(SHIPPED_SPLASH, "dark"), background: shipped.dark.background },
      shipped.dark,
    );
  });

  test("the shipped splash draws white waves in dark mode and the text colour in light (#793)", () => {
    assert.deepEqual(
      {
        primary: shows(SHIPPED_SPLASH, "dark").primary,
        secondary: shows(SHIPPED_SPLASH, "dark").secondary,
      },
      { primary: "#ffffff", secondary: "#ffffff" },
    );
    assert.deepEqual(
      {
        primary: shows(SHIPPED_SPLASH, "light").primary,
        secondary: shows(SHIPPED_SPLASH, "light").secondary,
      },
      { primary: "#121b1d", secondary: "#121b1d" },
    );
  });

  test("white waves ship on the other grounds, and teal over ember gets a style of its own", () => {
    // White over white on fog and Slate (positions 0 and 1; white is ink 24, "o").
    assert.deepEqual(shows("Wl.0.1.o.o", "dark"), {
      background: "#0a1113",
      primary: "#ffffff",
      secondary: "#ffffff",
    });
    // Teal over ember on fog and true black was the manifest's splash before white.
    assert.deepEqual(shows("Wl.0.0.0.6", "light"), {
      background: "#e0ecef",
      primary: "#006a5f",
      secondary: "#a14f09",
    });
    assert.deepEqual(shows("Wl.0.0.0.6", "dark"), {
      background: "#000000",
      primary: "#14b7a6",
      secondary: "#f5b83d",
    });
    assert.equal(style("Wl.0.0.o.o"), undefined);
  });

  test("every style of the 25 earlier inks keeps its name; the oranges add the rest (#1005)", () => {
    const names = [...stylesByName.keys()].filter((name) => name.startsWith("Wl."));
    // Light background has only fog left as a preset (#1776).
    assert.equal(names.length, 6 * 27 * 27 - 1);
    for (let light = 0; light < 1; light++)
      for (let dark = 0; dark < 6; dark++)
        for (let primary = 0; primary < 25; primary++)
          for (let secondary = 0; secondary < 25; secondary++) {
            const name = `Wl.${light}.${dark}.${primary.toString(36)}.${secondary.toString(36)}`;
            if (name !== "Wl.0.0.o.o") assert.ok(stylesByName.has(name), name);
          }
    assert.ok(stylesByName.has("Wl.0.0.p.o"), "vivid39 over white");
  });

  test("every splash draws the moving logo and hands over to the app theme", () => {
    for (const name of [SHIPPED_SPLASH, ...LAUNCH_SPLASH_THEMES.map((theme) => theme.name)]) {
      assert.equal(item(name, "windowSplashScreenAnimatedIcon"), "@drawable/launch_logo", name);
      assert.equal(item(name, "postSplashScreenTheme"), "@style/AppTheme", name);
    }
  });

  test("Android 12, which stops the logo after a set time, lets it move for ten seconds", () => {
    assert.equal(item(SHIPPED_SPLASH, "windowSplashScreenAnimationDuration"), "10000");
  });

  test("leaves the other resources prebuild wrote alone", () => {
    assert.deepEqual(styles.resources.style?.[0], existing().resources.style?.[0]);
    assert.deepEqual(colors.light.resources.color?.[0], existing().resources.color?.[0]);
  });

  test("running twice doesn't duplicate anything", () => {
    assert.deepEqual(addLaunchSplashStyles(addLaunchSplashStyles(existing())), styles);
    assert.deepEqual(
      addLaunchSplashColors(addLaunchSplashColors(existing(), "dark"), "dark"),
      colors.dark,
    );
  });
});
