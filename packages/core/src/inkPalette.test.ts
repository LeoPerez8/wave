import assert from "node:assert/strict";
import { test } from "node:test";

import {
  DEFAULT_THEME_CHOICE,
  INK_PALETTE,
  inkPairs,
  launcherIcons,
  PASTEL_CHROMA_THRESHOLD,
  THEME_SWATCHES,
  chooseCustomInk,
  inkPairFor,
  launcherIconFor,
  paletteSplashThemeFor,
  contrastRatio,
  readThemeChoice,
} from "./index.ts";

const LAUNCHER_ICONS = launcherIcons();
const INK_PAIRS = inkPairs();

/** The orange tones (#1005) as [id, light, dark]; the dark tone sits on the icon. */
const ORANGE_TONES: readonly (readonly [string, string, string])[] = [
  ["vivid39", "#b93e00", "#ff5600"],
  ["vivid49", "#a64d00", "#ff7600"],
];

test("custom cyan and red take the vivid inks their dark theme shows (#654)", () => {
  const choice = chooseCustomInk(
    chooseCustomInk(DEFAULT_THEME_CHOICE, "primary", "#00e9ff"),
    "secondary",
    "#ff0d00",
  );
  const pair = inkPairFor(choice);
  assert.equal(pair.id, "vivid209_vivid29");
  assert.equal(pair.primary.dark, "#00e5ff");
  assert.equal(pair.secondary.dark, "#ff1a1d");
});

test("pastel cyan, mint and pink stay light in either wave", () => {
  for (const group of ["primary", "secondary"] as const) {
    for (const [hex, expected] of [
      ["#b5ecf5", "#ffffff"],
      ["#bdf2d5", "#bdf2d5"],
      ["#f8c8dc", "#f8c8dc"],
    ] as const) {
      const pair = inkPairFor(chooseCustomInk(DEFAULT_THEME_CHOICE, group, hex));
      assert.equal(pair[group].dark, expected, `${group} ${hex}`);
    }
  }
});

test("a custom colour close to white takes the white ink in either wave (#793)", () => {
  // Cream, beige, ivory, linen, snow and a light grey: light, with little chroma.
  for (const hex of ["#fffdd0", "#f5f5dc", "#fffff0", "#faf0e6", "#fffafa", "#e0e0e0", "#ffffff"])
    for (const group of ["primary", "secondary"] as const) {
      const pair = inkPairFor(
        chooseCustomInk(
          readThemeChoice(JSON.stringify({ primary: "teal", secondary: "ember" })),
          group,
          hex,
        ),
      );
      assert.equal(pair[group].id, "white", `${group} ${hex}`);
    }
});

test("saturated or darker colours never take the white ink", () => {
  // Yellow, lemon, peach, two pastel pinks, mid grey and the vivid tones' own sources.
  for (const hex of [
    "#ffff00",
    "#f5d742",
    "#ffe5b4",
    "#ffc0cb",
    "#f8c8dc",
    "#9e9e9e",
    "#00e5ff",
    "#ff0004",
  ])
    for (const group of ["primary", "secondary"] as const) {
      const pair = inkPairFor(chooseCustomInk(DEFAULT_THEME_CHOICE, group, hex));
      assert.notEqual(pair[group].id, "white", `${group} ${hex}`);
    }
});

test("the pastel guard ends at dark-ink OKLCH chroma 0.12", () => {
  assert.equal(PASTEL_CHROMA_THRESHOLD, 0.12);
  // These corrected dark inks have chroma 0.11989 and 0.12099, respectively.
  assert.equal(
    inkPairFor(chooseCustomInk(DEFAULT_THEME_CHOICE, "primary", "#47d5e5")).primary.id,
    "ink44bbcc",
  );
  assert.equal(
    inkPairFor(chooseCustomInk(DEFAULT_THEME_CHOICE, "primary", "#45d5e6")).primary.id,
    "vivid209",
  );
});

test("matching uses the corrected dark ink rather than the raw pick", () => {
  // This dark navy displays as #798693 in the app. The closest ink to that corrected tone is grey.
  assert.equal(
    inkPairFor(chooseCustomInk(DEFAULT_THEME_CHOICE, "primary", "#001932")).primary.id,
    "ink858585",
  );
});

test("a custom primary can take Sky from the secondary presets", () => {
  const choice = chooseCustomInk(DEFAULT_THEME_CHOICE, "primary", "#89cff0");
  assert.equal(inkPairFor(choice).id, "sky_white");
});

/** The 25 inks before the oranges, in their places; style and alias names count on them (#793). */
const FIRST_25 = [
  "teal",
  "blue",
  "violet",
  "green",
  "rose",
  "lime",
  "ember",
  "gold",
  "coral",
  "magenta",
  "sky",
  "lemon",
  ...[29, 59, 89, 119, 149, 179, 209, 239, 269, 299, 329, 359].map((hue) => `vivid${hue}`),
  "white",
];

test("the palette supplies 63 inks, the first 27 where they were, and all 3969 uniquely named pairs (#1005)", () => {
  assert.deepEqual(
    INK_PALETTE.slice(0, 27).map((ink) => ink.id),
    [...FIRST_25, "vivid39", "vivid49"],
  );
  assert.equal(new Set(INK_PALETTE.map((ink) => ink.dark)).size, 63);
  assert.equal(
    launcherIconFor(chooseCustomInk(DEFAULT_THEME_CHOICE, "primary", "#aaaaaa")).top,
    "#aaaaaa",
  );
  assert.deepEqual(INK_PALETTE[24], {
    id: "white",
    kind: "preset",
    light: "#121b1d",
    dark: "#ffffff",
  });
  assert.equal(INK_PAIRS.length, 3969);
  assert.equal(new Set(INK_PAIRS.map((pair) => pair.id)).size, 3969);
  for (const primary of INK_PALETTE) {
    for (const secondary of INK_PALETTE) {
      const pair = INK_PAIRS.find((candidate) => candidate.id === `${primary.id}_${secondary.id}`);
      assert.deepEqual(pair, { id: `${primary.id}_${secondary.id}`, primary, secondary });
      assert.match(pair.id, /^[a-z][a-z0-9_]*$/);
    }
  }
  for (const id of ["white_white", "white_teal", "teal_white", "vivid29_white", "white_lemon"])
    assert.ok(
      INK_PAIRS.some((pair) => pair.id === id),
      id,
    );
});

test("the 12 former presets keep their inks, ids and light tones in the palette (#794)", () => {
  assert.deepEqual(
    INK_PALETTE.filter((ink) => ink.kind === "preset" && ink.id !== "white").map(
      ({ id, light, dark }) => [id, light, dark],
    ),
    [
      ["teal", "#006a5f", "#14b7a6"],
      ["blue", "#1f5fb8", "#7aaef5"],
      ["violet", "#5b4bb7", "#a99af0"],
      ["green", "#2f6b1f", "#8fcf6e"],
      ["rose", "#a8325e", "#f08cb0"],
      ["lime", "#8cc63f", "#b5e36b"],
      ["ember", "#a14f09", "#f5b83d"],
      ["gold", "#866600", "#e8c454"],
      ["coral", "#b2402c", "#f5917e"],
      ["magenta", "#9c2d8a", "#e78fd6"],
      ["sky", "#1b6a93", "#7cc4ea"],
      ["lemon", "#f2d22e", "#f5d742"],
    ],
  );
});

test("a former preset's colour keeps its ink in either wave, even where matching would differ", () => {
  // Ember's colour on its own would match the vivid orange.
  for (const [hex, ink] of [
    ["#ec9d53", "ember"],
    ["#59c0ad", "teal"],
    ["#e8c454", "gold"],
    ["#a99af0", "violet"],
  ] as const)
    for (const group of ["primary", "secondary"] as const)
      assert.equal(
        inkPairFor(chooseCustomInk(DEFAULT_THEME_CHOICE, group, hex))[group].id,
        ink,
        `${group} ${hex}`,
      );
});

test("the 14 vivid tones carry the custom-ink corrections in both modes", () => {
  const expected = [
    ["vivid29", "#d20003", "#ff1a1d"],
    ["vivid59", "#995500", "#ff8e00"],
    ["vivid89", "#806500", "#ffc900"],
    ["vivid119", "#5e6c00", "#ddff00"],
    ["vivid149", "#007936", "#00ff71"],
    ["vivid179", "#007364", "#00ffdf"],
    ["vivid209", "#007380", "#00e5ff"],
    ["vivid239", "#006f9f", "#00b1ff"],
    ["vivid269", "#2b00ff", "#856cff"],
    ["vivid299", "#9000ff", "#b453ff"],
    ["vivid329", "#b900b7", "#ff00fc"],
    ["vivid359", "#cc006f", "#ff008b"],
    // The oranges (#1005): the nearest full-saturation sRGB colours to OKLCH
    // hues 39° and 49°, corrected the same way.
    ...ORANGE_TONES,
  ];
  assert.deepEqual(
    INK_PALETTE.filter((ink) => ink.kind === "vivid").map(({ id, light, dark }) => [
      id,
      light,
      dark,
    ]),
    expected,
  );
});

test("a vivid orange gets an orange ink, not red (#1005)", () => {
  for (const [hex, ink] of [
    ["#ff5500", "vivid39"],
    ["#ff4500", "vivid39"],
    ["#ff5722", "vivid39"],
    ["#ea580c", "vivid39"],
    ["#f97316", "vivid49"],
    ["#ff8000", "vivid49"],
  ] as const)
    for (const group of ["primary", "secondary"] as const)
      assert.equal(
        inkPairFor(chooseCustomInk(DEFAULT_THEME_CHOICE, group, hex))[group].id,
        ink,
        `${group} ${hex}`,
      );
});

test("colours already near an ink keep it with the oranges", () => {
  for (const [hex, ink] of [
    ["#ff0d00", "vivid29"],
    ["#00e9ff", "vivid209"],
    ["#ff8e00", "vivid59"],
    ["#2b00ff", "vivid269"],
    ["#9000ff", "vivid299"],
    ["#ff008b", "vivid359"],
    ["#89cff0", "sky"],
    ["#f8c8dc", "inkf8c8dc"],
    ["#001932", "ink858585"],
  ] as const)
    assert.equal(
      inkPairFor(chooseCustomInk(DEFAULT_THEME_CHOICE, "primary", hex)).primary.id,
      ink,
      hex,
    );
});

test("kept custom colours and unknown ids fall back to white independently by group", () => {
  assert.equal(inkPairFor({ ...DEFAULT_THEME_CHOICE, customPrimary: "#00e9ff" }).id, "white_white");
  const sky = chooseCustomInk(DEFAULT_THEME_CHOICE, "secondary", "#7cc4ea");
  assert.equal(inkPairFor({ ...sky, primary: "teal" }).id, "white_sky");
  assert.equal(inkPairFor({ ...sky, secondary: "unknown" }).id, "white_white");
});

test("launcher icons use the shared palette for both waves", () => {
  const choice = chooseCustomInk(
    chooseCustomInk(DEFAULT_THEME_CHOICE, "primary", "#00e9ff"),
    "secondary",
    "#ff0d00",
  );
  assert.deepEqual(launcherIconFor(choice), {
    id: "vivid209_vivid29",
    primary: "vivid209",
    secondary: "vivid29",
    top: "#00e5ff",
    bottom: "#ff1a1d",
  });
  assert.equal(LAUNCHER_ICONS.length, 3969);
  for (const pair of INK_PAIRS) {
    assert.deepEqual(
      LAUNCHER_ICONS.find((icon) => icon.id === pair.id),
      {
        id: pair.id,
        primary: pair.primary.id,
        secondary: pair.secondary.id,
        top: pair.primary.dark,
        bottom: pair.secondary.dark,
      },
    );
  }
});

test("the splash can use the same matched pair with its light and dark inks", () => {
  const choice = chooseCustomInk(
    chooseCustomInk(DEFAULT_THEME_CHOICE, "primary", "#00e9ff"),
    "secondary",
    "#ff0d00",
  );
  const splash = paletteSplashThemeFor(choice);
  assert.equal(splash?.name, "Wl.0.0.i.c");
  assert.equal(splash?.choice.primary, "vivid209");
  assert.equal(splash?.choice.secondary, "vivid29");
  assert.equal(splash?.choice.customPrimary, null);
  assert.equal(splash?.choice.customSecondary, null);
  assert.deepEqual(splash?.light, {
    background: "#e0ecef",
    primary: "#007380",
    secondary: "#d20003",
  });
  assert.deepEqual(splash?.dark, {
    background: "#000000",
    primary: "#00e5ff",
    secondary: "#ff1a1d",
  });
});

test("palette splash resources cover every background and ink pair with readable waves", () => {
  const names = new Set<string>();
  for (const light of THEME_SWATCHES.light) {
    for (const dark of THEME_SWATCHES.dark) {
      const choice = { ...DEFAULT_THEME_CHOICE, light: light.id, dark: dark.id };
      for (const pair of INK_PAIRS) {
        const splash = paletteSplashThemeFor(choice, pair);
        if (splash === null) {
          assert.equal(pair.id, "white_white");
          assert.equal(light.id, "fog");
          assert.equal(dark.id, "black");
          continue;
        }
        assert.equal(names.has(splash.name), false, splash.name);
        names.add(splash.name);
        assert.match(splash.name, /^[A-Za-z][A-Za-z0-9_.]*$/);
        assert.equal(splash.light.background, light.colour);
        assert.equal(splash.dark.background, dark.colour);
        for (const scheme of ["light", "dark"] as const) {
          const colours = splash[scheme];
          for (const ink of [colours.primary, colours.secondary]) {
            assert.ok(
              contrastRatio(ink, colours.background) >= 3,
              `${splash.name} ${scheme} ${ink}`,
            );
          }
        }
      }
    }
  }
  assert.equal(
    names.size,
    THEME_SWATCHES.light.length * THEME_SWATCHES.dark.length * INK_PAIRS.length - 1,
  );
});
