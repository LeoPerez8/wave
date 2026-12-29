import { test } from "node:test";
import assert from "node:assert/strict";
import { catalogueOf, followIconLegend, followLevelEntries, followLevelIcons } from "./index.ts";

test("a followed artist's row shows both levels, its own filled, and Unfollow outlined", () => {
  assert.deepEqual(
    followLevelIcons("shows", { artist: "Beyoncé", showsAvailable: true, country: "Brazil" }),
    [
      {
        action: "releases",
        filled: false,
        accessibilityLabel: "New releases, Beyoncé",
      },
      {
        action: "shows",
        filled: true,
        accessibilityLabel: "New releases and shows in Brazil, Beyoncé",
      },
      { action: "unfollow", filled: false, accessibilityLabel: "Unfollow, Beyoncé" },
    ],
  );
});

test("an artist the owner doesn't follow shows the two levels, neither filled, and no Unfollow", () => {
  assert.deepEqual(
    followLevelIcons(null, { artist: "Aurora", showsAvailable: true, country: "Brazil" }).map(
      (icon) => [icon.action, icon.filled],
    ),
    [
      ["releases", false],
      ["shows", false],
    ],
  );
});

test("without a signed-in account or a country there's no ticket icon", () => {
  assert.deepEqual(
    followLevelIcons("releases", { artist: "Aurora" }).map((icon) => [icon.action, icon.filled]),
    [
      ["releases", true],
      ["unfollow", false],
    ],
  );
  assert.deepEqual(
    followLevelIcons(null, { artist: "Aurora", showsAvailable: true, country: "" }).map(
      (icon) => icon.action,
    ),
    ["releases"],
  );
});

test("the legend says what each icon does, the ticket's line only with a signed-in account", () => {
  assert.deepEqual(followIconLegend({ showsAvailable: true, country: "Brazil" }), [
    { action: "releases", label: "New releases" },
    { action: "shows", label: "New releases and shows in Brazil" },
    { action: "unfollow", label: "Unfollow" },
  ]);
  assert.deepEqual(
    followIconLegend({ showsAvailable: false, country: "Brazil" }).map((line) => line.label),
    ["New releases", "Unfollow"],
  );
});

test("the icons and legend read in Portuguese", () => {
  const strings = catalogueOf("pt-BR");
  assert.deepEqual(
    followIconLegend({ showsAvailable: true, country: "Brasil", strings }).map((l) => l.label),
    ["Novos lançamentos", "Novos lançamentos e shows em Brasil", "Deixar de seguir"],
  );
  assert.deepEqual(
    followLevelIcons("releases", { artist: "Aurora", strings }).map((i) => i.accessibilityLabel),
    ["Novos lançamentos, Aurora", "Deixar de seguir, Aurora"],
  );
});

test("a follow at shows keeps its filled ticket without a signed-in account or a country", () => {
  assert.deepEqual(followLevelIcons("shows", { artist: "Aurora", country: "Brazil" }), [
    { action: "releases", filled: false, accessibilityLabel: "New releases, Aurora" },
    {
      action: "shows",
      filled: true,
      accessibilityLabel: "New releases and shows in Brazil, Aurora",
    },
    { action: "unfollow", filled: false, accessibilityLabel: "Unfollow, Aurora" },
  ]);
  assert.deepEqual(
    followLevelIcons("shows", { artist: "Aurora", showsAvailable: true, country: "" }).map(
      (icon) => [icon.action, icon.filled, icon.accessibilityLabel],
    ),
    [
      ["releases", false, "New releases, Aurora"],
      ["shows", true, "New releases and shows, Aurora"],
      ["unfollow", false, "Unfollow, Aurora"],
    ],
  );
});

test("the legend keeps the ticket's line while a follow is at shows", () => {
  assert.deepEqual(
    followIconLegend({ country: "Brazil", followsAtShows: true }).map((line) => line.label),
    ["New releases", "New releases and shows in Brazil", "Unfollow"],
  );
  assert.deepEqual(
    followIconLegend({ followsAtShows: true, strings: catalogueOf("pt-BR") }).map((l) => l.label),
    ["Novos lançamentos", "Novos lançamentos e shows", "Deixar de seguir"],
  );
});

test("the level card and the icons offer the same levels", () => {
  const cases = [
    { showsAvailable: true, country: "Brazil" },
    { showsAvailable: false, country: "Brazil" },
    { showsAvailable: true, country: "" },
    {},
  ];
  for (const options of cases) {
    for (const level of [null, "releases", "shows"] as const) {
      assert.deepEqual(
        followLevelIcons(level, { artist: "Aurora", ...options }).map((icon) => icon.action),
        followLevelEntries(level, options).map((entry) => entry.action),
        `${level} ${JSON.stringify(options)}`,
      );
    }
  }
  assert.deepEqual(
    followLevelEntries("shows", {}).map((entry) => [entry.action, entry.checked]),
    [
      ["releases", false],
      ["shows", true],
      ["unfollow", false],
    ],
  );
});
