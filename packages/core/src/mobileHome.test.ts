import assert from "node:assert/strict";
import { test } from "node:test";
import {
  homeItems,
  homeSectionTitle,
  parseHomeArrangement,
  parseMobileHome,
  mobileHomeHidden,
  shortHomeArrangement,
  storedMobileHome,
  editMobileHome,
  catalogueOf,
  mobileHomeSectionTitle,
} from "./index.ts";

test("phone combines each group at its first shown position and retires Community playlists", () => {
  const home = parseMobileHome(
    JSON.stringify({
      shown: [
        "most-played-artists",
        "favorites",
        "other-orbits",
        "community-playlists",
        "from-your-library",
        "most-played",
        "made-for-you",
      ],
      hidden: ["in-your-orbit", "most-played-albums", "stats"],
    }),
  );
  assert.deepEqual(home.sections, ["most-played", "in-your-orbit", "artist-mixes"]);
  assert.equal(mobileHomeHidden(home).includes("community-playlists"), false);
  assert.equal(mobileHomeHidden(home).includes("other-orbits"), false);
  assert.equal(home.newSections?.includes("stats"), false);
  assert.equal(mobileHomeSectionTitle("in-your-orbit", catalogueOf("pt-BR")), "Órbitas");
});

test("new groups stay off customized Homes, including after unrelated edits, until added once", () => {
  const old = parseMobileHome(
    JSON.stringify({
      shown: ["favorites", "discover"],
      hidden: ["stats"],
      discover: { shown: ["artist-mixes"], hidden: ["magic-queue"] },
    }),
  );
  assert.deepEqual(old.sections, ["most-played", "artist-mixes"]);
  const saved = parseMobileHome(storedMobileHome(editMobileHome(old, { remove: "most-played" })));
  assert.ok(saved.newSections?.includes("upcoming-shows"));
  assert.ok(!saved.newSections?.includes("magic-queue"));
  const accepted = editMobileHome(saved, { add: "upcoming-shows" });
  assert.deepEqual(accepted.sections, ["artist-mixes", "upcoming-shows"]);
  assert.ok(
    !parseMobileHome(
      storedMobileHome(editMobileHome(accepted, { remove: "upcoming-shows" })),
    ).newSections?.includes("upcoming-shows"),
  );
});

test("the shorter preset opts into five groups without overwriting the original", () => {
  const old = parseMobileHome(JSON.stringify({ shown: ["most-played-albums", "favorites"] }));
  assert.deepEqual(old.firstSources, ["most-played-albums"]);
  const preset = shortHomeArrangement(old);
  assert.ok(preset.firstSources?.includes("most-played-albums"));
  assert.deepEqual(preset.sections, [
    "artist-mixes",
    "dj",
    "magic-queue",
    "in-your-orbit",
    "most-played",
  ]);
  assert.deepEqual(parseMobileHome(storedMobileHome(preset)), preset);
  assert.deepEqual(parseMobileHome(storedMobileHome(old)), old);
  assert.deepEqual(preset.discoverRows, ["magic-queue", "artist-mixes"]);
});

test("a fresh install shows one shelf per group and a removed group stays removed", () => {
  const fresh = parseMobileHome(null);
  assert.deepEqual(fresh.sections, [
    "upcoming-shows",
    "dj",
    "magic-queue",
    "artist-mixes",
    "in-your-orbit",
    "most-played",
    "stats",
  ]);
  const without = editMobileHome(fresh, { remove: "artist-mixes" });
  assert.ok(!parseMobileHome(storedMobileHome(without)).sections.includes("artist-mixes"));
});

test("empty phone still offers other peoples orbits in the single joined section", () => {
  assert.deepEqual(
    homeItems(parseMobileHome(JSON.stringify({ shown: ["other-orbits", "most-played"] })), {
      empty: true,
      nothingPlayed: true,
      mobile: true,
    }),
    [{ section: "in-your-orbit" }],
  );
});

test("Favorites supplies the first visible tab and position, even if all rankings were hidden", () => {
  for (const shown of [
    ["stats", "favorites", "dj"],
    ["stats", "favorites", "dj", "most-played"],
  ]) {
    const home = parseMobileHome(
      JSON.stringify({
        shown,
        hidden: [
          "most-played-artists",
          "most-played-albums",
          ...(shown.includes("most-played") ? [] : ["most-played"]),
        ],
      }),
    );
    assert.deepEqual(home.sections, ["stats", "most-played", "dj"]);
    assert.deepEqual(home.firstSources, ["favorites"]);
    assert.ok(!mobileHomeHidden(home).includes("favorites"));
    const moved = editMobileHome(home, { move: { from: 1, to: 0 } });
    assert.deepEqual(parseMobileHome(storedMobileHome(moved)), moved);
    const preset = shortHomeArrangement(home);
    assert.ok(preset.firstSources?.includes("favorites"));
    assert.deepEqual(parseMobileHome(storedMobileHome(preset)), preset);
  }
});

test("a hidden ranking group has one editor entry and desktop keeps its separate shelves", () => {
  const stored = JSON.stringify({
    shown: ["dj"],
    hidden: ["favorites", "most-played", "most-played-albums", "most-played-artists"],
  });
  const home = parseMobileHome(stored);
  assert.deepEqual(home.sections, ["dj"]);
  assert.ok(!home.newSections?.includes("most-played"));
  assert.ok(mobileHomeHidden(home).includes("most-played"));
  assert.ok(!mobileHomeHidden(home).includes("favorites"));
  const added = editMobileHome(home, { add: "most-played" });
  assert.deepEqual(added.sections, ["dj", "most-played"]);
  assert.deepEqual(editMobileHome(added, { add: "favorites" }).sections, added.sections);
  const desktop = parseHomeArrangement(null);
  assert.ok(desktop.sections.includes("favorites"));
  assert.ok(desktop.sections.includes("most-played"));
});

test("a saved Artist mixes keeps its own place when Recently played leaves the phone", () => {
  const saved = JSON.stringify({ shown: ["recently-played", "dj", "artist-mixes", "stats"] });
  const home = parseMobileHome(saved);
  assert.deepEqual(home.sections, ["dj", "artist-mixes", "stats"]);
  assert.ok(!mobileHomeHidden(home).includes("recently-played"));
  assert.doesNotMatch(storedMobileHome(home), /recently-played/);
  assert.deepEqual(parseMobileHome(storedMobileHome(home)), home);
  assert.deepEqual(editMobileHome(home, { add: "recently-played" }), home);
  assert.ok(parseHomeArrangement(saved).sections.includes("recently-played"));
});

test("neither a hidden mix shelf nor a hidden history shelf returns after saving the phone layout", () => {
  for (const shown of [["dj", "recently-played"], ["dj"]]) {
    const home = parseMobileHome(
      JSON.stringify({
        shown,
        hidden: shown.length === 1 ? ["artist-mixes", "recently-played"] : ["artist-mixes"],
      }),
    );
    assert.deepEqual(home.sections, ["dj"]);
    assert.ok(mobileHomeHidden(home).includes("artist-mixes"));
    assert.ok(!mobileHomeHidden(home).includes("recently-played"));
    assert.ok(!home.newSections?.includes("artist-mixes"));
    assert.deepEqual(parseMobileHome(storedMobileHome(home)), home);
  }
});

test("the mobile editor names the combined mixes and playlists section", () => {
  for (const [language, title, playlists, original, retired] of [
    ["en", "Mixes and playlists", "Your playlists", "Artist mixes", /recently played/i],
    ["pt-BR", "Mixes e playlists", "Suas playlists", "Mixes de artistas", /tocadas recentemente/i],
  ] as const) {
    const strings = catalogueOf(language);
    assert.equal(mobileHomeSectionTitle("artist-mixes", strings), title);
    assert.equal(strings.home.yourPlaylists, playlists);
    assert.equal(homeSectionTitle("artist-mixes", strings), original);
    assert.equal(mobileHomeSectionTitle("made-for-you", strings), "Playlists");
    assert.doesNotMatch(strings.home.emptyMessage, retired);
  }
});

test("empty Home suggests a local first step with YT Music off in both languages", () => {
  for (const [language, folder] of [
    ["en", /music folder/i],
    ["pt-BR", /pasta de música/i],
  ] as const) {
    const message = catalogueOf(language).home.emptyMessage;
    assert.match(message, folder);
    assert.doesNotMatch(message, /mix|orbit|órbita/i);
  }
});

test("DJ's neutral mode switch names artist selection in both languages", () => {
  assert.deepEqual(
    [catalogueOf("en").dj.modes, catalogueOf("en").dj.modeDj],
    ["Artists or Jam", "Artists"],
  );
  assert.deepEqual(
    [catalogueOf("pt-BR").dj.modes, catalogueOf("pt-BR").dj.modeDj],
    ["Artistas ou Jam", "Artistas"],
  );
});

test("saved playlists and releases join Made for you once at the first visible source", () => {
  const sources = ["new-releases", "made-for-you", "from-your-library", "artist-mixes"] as const;
  for (const first of sources) {
    for (const showOthers of [false, true]) {
      const rest = sources.filter((id) => id !== first);
      const stored = JSON.stringify({
        shown: ["stats", first, "dj", ...(showOthers ? rest : [])],
        hidden: showOthers ? [] : rest,
      });
      const home = parseMobileHome(stored);
      assert.deepEqual(home.sections, ["stats", "artist-mixes", "dj"]);
      assert.deepEqual(home.firstSources, first === "artist-mixes" ? [] : [first]);
      assert.deepEqual(parseMobileHome(storedMobileHome(home)), home);
      assert.deepEqual(homeItems(home, { empty: true, nothingPlayed: true, mobile: true }), [
        { section: "artist-mixes" },
        { section: "dj" },
      ]);
      const preset = shortHomeArrangement(home);
      assert.deepEqual(parseMobileHome(storedMobileHome(preset)), preset);
      assert.equal(preset.firstSources?.includes(first), first !== "artist-mixes");
    }
  }
  const hidden = parseMobileHome(JSON.stringify({ shown: ["stats"], hidden: sources }));
  assert.deepEqual(hidden.sections, ["stats"]);
  assert.deepEqual(
    mobileHomeHidden(hidden).filter((id) => sources.some((source) => source === id)),
    ["artist-mixes"],
  );
  assert.ok(!hidden.newSections?.includes("artist-mixes"));
  assert.deepEqual(parseMobileHome(storedMobileHome(hidden)), hidden);
  assert.ok(parseHomeArrangement(null).sections.includes("new-releases"));
  assert.ok(parseHomeArrangement(null).sections.includes("made-for-you"));
});

test("Recently added leaves mobile Home and its editor without disturbing the surrounding shelves", () => {
  for (const hidden of [false, true]) {
    const stored = JSON.stringify({
      shown: hidden ? ["stats", "dj"] : ["stats", "recently-added", "dj"],
      hidden: hidden ? ["recently-added"] : [],
    });
    const home = parseMobileHome(stored);
    assert.deepEqual(home.sections, ["stats", "dj"]);
    assert.ok(!mobileHomeHidden(home).includes("recently-added"));
    assert.ok(!home.newSections?.includes("recently-added"));
    assert.equal(editMobileHome(home, { add: "recently-added" }), home);
    assert.doesNotMatch(storedMobileHome(home), /recently-added/);
    assert.equal(parseHomeArrangement(stored).sections.includes("recently-added"), !hidden);
  }
});

test("Orbit names the current or last song without elapsed time in both languages", () => {
  const playing = { kind: "listening", song: { title: "Porcelain", credit: "Faouzia" } } as const;
  const last = { kind: "listened", song: { title: "Dreams", credit: "Bazzi" } } as const;
  for (const [language, mine, now, previous, spoken, disclosure] of [
    [
      "en",
      "You",
      "Listening now",
      "Last played",
      "Ana last listened to Dreams by Bazzi. Plays the song",
      "last song you shared",
    ],
    [
      "pt-BR",
      "Você",
      "Ouvindo agora",
      "Última ouvida",
      "A última música que Ana ouviu foi Dreams, de Bazzi. Toca a música",
      "última música que você compartilhou",
    ],
  ] as const) {
    const strings = catalogueOf(language);
    const orbit = strings.home.otherOrbits;
    assert.equal(orbit.mine, mine);
    const live = language === "en" ? "listening now" : "ouvindo agora";
    assert.equal(orbit.liveName("Ygor"), `Ygor, ${live}`);
    assert.equal(orbit.liveName(orbit.mine), `${mine}, ${live}`);
    assert.equal(orbit.line(playing), now + " · Porcelain — Faouzia");
    assert.equal(orbit.line(last), previous + " · Dreams — Bazzi");
    assert.equal(orbit.lineLabel("Ana", last), spoken);
    assert.ok(
      orbit
        .lineLabel(null, playing)
        .startsWith(language === "en" ? "You are listening" : "Você está ouvindo"),
    );
    const profile = strings.settings.publicProfile;
    assert.ok(profile.line.includes(disclosure));
    assert.ok(profile.orbit.includes(disclosure));
  }
});
