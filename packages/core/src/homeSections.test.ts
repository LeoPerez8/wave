import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  discoverRowTitle,
  catalogueOf,
  HOME_SECTIONS,
  editHomeArrangement as editArrangement,
  hiddenHomeSections as hiddenSections,
  homeItems as items,
  homeSectionTitle,
  parseHomeArrangement as parseArrangement,
  storedHomeArrangement as storeArrangement,
  type HomeArrangementEdit,
  type HomeSectionId,
} from "./index.ts";

// Section-only fixtures keep the legacy section migration cases readable.
type HomeArrangement = readonly HomeSectionId[];
const layout = (sections: HomeArrangement) => ({
  sections,
  discoverRows: sections.filter(
    (id): id is "magic-queue" | "artist-mixes" => id === "magic-queue" || id === "artist-mixes",
  ),
});
const parseHomeArrangement = (stored: string | null) => parseArrangement(stored).sections;
const storedHomeArrangement = (sections: HomeArrangement) => storeArrangement(layout(sections));
const editHomeArrangement = (sections: HomeArrangement, edit: HomeArrangementEdit) =>
  editArrangement(layout(sections), edit).sections;
const hiddenHomeSections = (sections: HomeArrangement) => hiddenSections(layout(sections));
const homeItems = (sections: HomeArrangement, options: Parameters<typeof items>[1]) =>
  items(layout(sections), options);

const TODAYS_HOME = [
  "new-releases",
  "upcoming-shows",
  "dj",
  "magic-queue",
  "artist-mixes",
  "in-your-orbit",
  "made-for-you",
  "other-orbits",
  "from-your-library",
  "community-playlists",
  "recently-added",
  "recently-played",
  "most-played",
  "most-played-albums",
  "most-played-artists",
  "favorites",
  "stats",
];

const sections = (...ids: HomeSectionId[]) => ids.map((id) => ({ section: id }));

describe("Home's section catalogue", () => {
  test("a section's title is found by its id", () => {
    for (const { id, title } of HOME_SECTIONS) assert.equal(homeSectionTitle(id), title, id);
    assert.equal(homeSectionTitle("dj"), "DJ");
    assert.equal(homeSectionTitle("dj", catalogueOf("pt-BR")), "DJ");
    assert.equal(homeSectionTitle("magic-queue"), "Magic Queue");
    assert.equal(homeSectionTitle("magic-queue", catalogueOf("pt-BR")), "Fila Mágica");
    assert.equal(homeSectionTitle("artist-mixes"), "Artist mixes");
    assert.equal(homeSectionTitle("artist-mixes", catalogueOf("pt-BR")), "Mixes de artistas");
    assert.equal(homeSectionTitle("in-your-orbit"), "In your orbit");
    assert.equal(homeSectionTitle("in-your-orbit", catalogueOf("pt-BR")), "Na sua órbita");
    assert.equal(homeSectionTitle("made-for-you"), "Made for you");
    assert.equal(homeSectionTitle("made-for-you", catalogueOf("pt-BR")), "Feitas pra você");
    assert.equal(homeSectionTitle("other-orbits"), "Other orbits");
    assert.equal(homeSectionTitle("other-orbits", catalogueOf("pt-BR")), "Outras órbitas");
    assert.equal(homeSectionTitle("from-your-library"), "From your library");
    assert.equal(homeSectionTitle("from-your-library", catalogueOf("pt-BR")), "Da sua Biblioteca");
    assert.equal(homeSectionTitle("community-playlists"), "Community playlists");
    assert.equal(
      homeSectionTitle("community-playlists", catalogueOf("pt-BR")),
      "Playlists da comunidade",
    );
    assert.equal(homeSectionTitle("most-played-albums"), "Most played albums");
  });

  test("in Portuguese, sections and Discover's rows take the catalogue's titles", () => {
    const pt = catalogueOf("pt-BR");
    assert.deepEqual(
      HOME_SECTIONS.map(({ id }) => homeSectionTitle(id, pt)),
      [
        pt.newReleases.title,
        pt.upcomingShows.title,
        "DJ",
        "Fila Mágica",
        "Mixes de artistas",
        "Na sua órbita",
        "Feitas pra você",
        "Outras órbitas",
        "Da sua Biblioteca",
        pt.playbackText.communityPlaylists,
        "Adicionadas recentemente",
        "Tocadas recentemente",
        "Mais tocadas",
        "Álbuns mais tocados",
        "Artistas mais tocados",
        "Favoritas",
        "Estatísticas",
      ],
    );
    assert.equal(homeSectionTitle("recently-played", pt), "Tocadas recentemente");
    assert.equal(homeSectionTitle("stats", pt), "Estatísticas");
    assert.equal(homeSectionTitle("new-releases", pt), pt.newReleases.title);
    assert.deepEqual(
      (["magic-queue", "artist-mixes", "genre-mixes"] as const).map((id) =>
        discoverRowTitle(id, pt),
      ),
      ["Fila Mágica", "Mixes de artistas", "Mixes de gêneros"],
    );
  });
});

describe("Home's arrangement", () => {
  test("a fresh install (nothing stored) shows every section in today's order", () => {
    assert.deepEqual(parseHomeArrangement(null), TODAYS_HOME);
  });

  test("an arrangement the owner saved reads back as itself: order, removals and all", () => {
    const arrangements: HomeArrangement[] = [
      ["favorites", "recently-added", "stats"],
      ["stats", "most-played"],
      TODAYS_HOME.toReversed() as HomeArrangement,
      [],
    ];
    for (const arrangement of arrangements) {
      assert.deepEqual(parseHomeArrangement(storedHomeArrangement(arrangement)), arrangement);
    }
  });

  test("ids this Wave doesn't know (a section since dropped, junk) are left out", () => {
    const stored = JSON.stringify({
      shown: ["favorites", "radio", 7, null, "stats"],
      hidden: [...TODAYS_HOME.filter((id) => id !== "favorites" && id !== "stats"), "radio"],
    });
    assert.deepEqual(parseHomeArrangement(stored), ["favorites", "stats"]);
  });

  test("a section listed twice shows once, where it first appears", () => {
    const stored = JSON.stringify({
      shown: ["stats", "favorites", "stats"],
      hidden: TODAYS_HOME.filter((id) => id !== "favorites" && id !== "stats"),
    });
    assert.deepEqual(parseHomeArrangement(stored), ["stats", "favorites"]);
  });

  test("a section new since the owner saved shows, after the section it follows in the catalogue", () => {
    // Saved by a Wave whose catalogue had no Most played artists.
    const stored = JSON.stringify({
      shown: ["favorites", "most-played", "recently-added"],
      hidden: [
        "new-releases",
        "upcoming-shows",
        "dj",
        "recently-played",
        "most-played-albums",
        "discover",
        "in-your-orbit",
        "made-for-you",
        "other-orbits",
        "from-your-library",
        "community-playlists",
        "stats",
      ],
    });
    assert.deepEqual(parseHomeArrangement(stored), [
      "favorites",
      "most-played",
      "most-played-artists",
      "recently-added",
    ]);
  });

  test("legacy Discover becomes its visible Home sections in their saved order", () => {
    const stored = JSON.stringify({
      shown: ["favorites", "discover", "stats"],
      hidden: TODAYS_HOME.filter((id) => !["favorites", "discover", "stats"].includes(id)),
      discover: { shown: ["artist-mixes", "magic-queue"], hidden: ["genre-mixes"] },
    });
    assert.deepEqual(parseHomeArrangement(stored), [
      "favorites",
      "artist-mixes",
      "magic-queue",
      "stats",
    ]);
  });

  test("a hidden legacy Discover keeps both Home sections hidden", () => {
    const stored = JSON.stringify({
      shown: ["favorites", "stats"],
      hidden: [...TODAYS_HOME.filter((id) => !["favorites", "stats"].includes(id)), "discover"],
      discover: { shown: ["artist-mixes", "magic-queue"], hidden: ["genre-mixes"] },
    });
    assert.deepEqual(parseHomeArrangement(stored), ["favorites", "stats"]);
  });

  test("a legacy Genre mixes row does not enter Home", () => {
    const stored = JSON.stringify({
      shown: ["favorites", "discover", "stats"],
      hidden: TODAYS_HOME.filter((id) => !["favorites", "discover", "stats"].includes(id)),
      discover: { shown: ["genre-mixes"], hidden: ["artist-mixes", "magic-queue"] },
    });
    assert.deepEqual(parseHomeArrangement(stored), ["favorites", "stats"]);
  });

  test("legacy Discover without row metadata restores the supported rows", () => {
    const stored = JSON.stringify({
      shown: ["favorites", "discover", "stats"],
      hidden: TODAYS_HOME.filter((id) => !["favorites", "discover", "stats"].includes(id)),
    });
    assert.deepEqual(parseHomeArrangement(stored), [
      "favorites",
      "magic-queue",
      "artist-mixes",
      "stats",
    ]);
  });

  test("a new section that no shown section comes before in the catalogue goes on top", () => {
    const stored = JSON.stringify({
      shown: ["stats"],
      hidden: TODAYS_HOME.filter((id) => id !== "stats" && id !== "most-played"),
    });
    assert.deepEqual(parseHomeArrangement(stored), ["most-played", "stats"]);
  });

  describe("In your orbit joining a Home arranged before it", () => {
    // Saved by a Wave whose catalogue had no In your orbit.
    const before = TODAYS_HOME.filter((id) => id !== "in-your-orbit");
    const arranged = (shown: string[]) =>
      JSON.stringify({ shown, hidden: before.filter((id) => !shown.includes(id)) });

    test("it shows right after Artist mixes, wherever the owner put it", () => {
      assert.deepEqual(
        parseHomeArrangement(arranged(["favorites", "magic-queue", "artist-mixes", "stats"])),
        ["favorites", "magic-queue", "artist-mixes", "in-your-orbit", "stats"],
      );
    });

    test("with Artist mixes removed, it follows the nearest earlier section, or goes on top", () => {
      assert.deepEqual(parseHomeArrangement(arranged(["stats", "upcoming-shows", "favorites"])), [
        "stats",
        "upcoming-shows",
        "in-your-orbit",
        "favorites",
      ]);
      assert.deepEqual(parseHomeArrangement(arranged(["stats"])), ["in-your-orbit", "stats"]);
    });

    test("it joins once: moved, it stays where it was dropped, and removed, it stays off", () => {
      const joined = parseArrangement(
        arranged(["favorites", "magic-queue", "artist-mixes", "stats"]),
      );
      const moved = editArrangement(joined, { move: { from: 3, to: 0 } });
      assert.deepEqual(parseArrangement(storeArrangement(moved)).sections, [
        "in-your-orbit",
        "favorites",
        "magic-queue",
        "artist-mixes",
        "stats",
      ]);
      const removed = editArrangement(joined, { remove: "in-your-orbit" });
      assert.deepEqual(hiddenSections(removed).includes("in-your-orbit"), true);
      const stored = storeArrangement(removed);
      assert.deepEqual(parseArrangement(stored).sections, [
        "favorites",
        "magic-queue",
        "artist-mixes",
        "stats",
      ]);
      // Read and stored again, as on every later launch, it is still not added back.
      assert.deepEqual(parseArrangement(storeArrangement(parseArrangement(stored))).sections, [
        "favorites",
        "magic-queue",
        "artist-mixes",
        "stats",
      ]);
    });
  });

  describe("Made for you joining a Home arranged before it", () => {
    // Saved by a Wave whose catalogue had no Made for you.
    const before = TODAYS_HOME.filter((id) => id !== "made-for-you");
    const arranged = (shown: string[]) =>
      JSON.stringify({ shown, hidden: before.filter((id) => !shown.includes(id)) });

    test("it shows right after In your orbit, wherever the owner put In your orbit", () => {
      assert.deepEqual(
        parseHomeArrangement(arranged(["favorites", "in-your-orbit", "magic-queue", "stats"])),
        ["favorites", "in-your-orbit", "made-for-you", "magic-queue", "stats"],
      );
      assert.deepEqual(parseHomeArrangement(null).indexOf("made-for-you"), 6);
    });

    test("with In your orbit removed, it follows the nearest section before it, or goes on top", () => {
      assert.deepEqual(parseHomeArrangement(arranged(["artist-mixes", "favorites"])), [
        "artist-mixes",
        "made-for-you",
        "favorites",
      ]);
      assert.deepEqual(parseHomeArrangement(arranged(["stats"])), ["made-for-you", "stats"]);
    });

    test("it joins once: moved, it stays where it was dropped, and removed, it stays off", () => {
      const joined = parseArrangement(arranged(["favorites", "in-your-orbit", "stats"]));
      const moved = editArrangement(joined, { move: { from: 2, to: 0 } });
      assert.deepEqual(parseArrangement(storeArrangement(moved)).sections, [
        "made-for-you",
        "favorites",
        "in-your-orbit",
        "stats",
      ]);
      const removed = editArrangement(joined, { remove: "made-for-you" });
      assert.deepEqual(hiddenSections(removed).includes("made-for-you"), true);
      const kept = ["favorites", "in-your-orbit", "stats"];
      assert.deepEqual(parseArrangement(storeArrangement(removed)).sections, kept);
      assert.deepEqual(
        parseArrangement(storeArrangement(parseArrangement(storeArrangement(removed)))).sections,
        kept,
      );
      // Added back in Home's editor, it joins at the bottom like any other section.
      assert.deepEqual(editArrangement(removed, { add: "made-for-you" }).sections, [
        ...kept,
        "made-for-you",
      ]);
    });
  });

  describe("From your library joining a Home arranged before it", () => {
    // Saved by a Wave whose catalogue had In your orbit and no From your library.
    const before = TODAYS_HOME.filter((id) => id !== "from-your-library");
    const arranged = (shown: string[], known: string[] = before) =>
      JSON.stringify({ shown, hidden: known.filter((id) => !shown.includes(id)) });

    test("it shows right after In your orbit, wherever the owner put In your orbit", () => {
      assert.deepEqual(
        parseHomeArrangement(
          arranged(["favorites", "magic-queue", "artist-mixes", "in-your-orbit", "stats"]),
        ),
        ["favorites", "magic-queue", "artist-mixes", "in-your-orbit", "from-your-library", "stats"],
      );
    });

    test("with In your orbit removed, it follows Artist mixes, or the nearest section before it", () => {
      assert.deepEqual(
        parseHomeArrangement(arranged(["favorites", "magic-queue", "artist-mixes", "stats"])),
        ["favorites", "magic-queue", "artist-mixes", "from-your-library", "stats"],
      );
      assert.deepEqual(parseHomeArrangement(arranged(["stats", "upcoming-shows"])), [
        "stats",
        "upcoming-shows",
        "from-your-library",
      ]);
      assert.deepEqual(parseHomeArrangement(arranged(["stats"])), ["from-your-library", "stats"]);
    });

    test("a Home arranged before both sections gets them after Discover, In your orbit first", () => {
      const older = before.filter((id) => id !== "in-your-orbit");
      assert.deepEqual(
        parseHomeArrangement(
          arranged(["favorites", "magic-queue", "artist-mixes", "stats"], older),
        ),
        ["favorites", "magic-queue", "artist-mixes", "in-your-orbit", "from-your-library", "stats"],
      );
    });

    test("it joins once: moved, it stays where it was dropped, and removed, it stays off", () => {
      const joined = parseArrangement(arranged(["favorites", "in-your-orbit", "stats"]));
      assert.deepEqual(joined.sections, [
        "favorites",
        "in-your-orbit",
        "from-your-library",
        "stats",
      ]);
      const moved = editArrangement(joined, { move: { from: 2, to: 0 } });
      assert.deepEqual(parseArrangement(storeArrangement(moved)).sections, [
        "from-your-library",
        "favorites",
        "in-your-orbit",
        "stats",
      ]);
      const removed = editArrangement(joined, { remove: "from-your-library" });
      assert.deepEqual(hiddenSections(removed).includes("from-your-library"), true);
      const stored = storeArrangement(removed);
      assert.deepEqual(parseArrangement(stored).sections, ["favorites", "in-your-orbit", "stats"]);
      // Read and stored again, as on every later launch, it is still not added back.
      assert.deepEqual(parseArrangement(storeArrangement(parseArrangement(stored))).sections, [
        "favorites",
        "in-your-orbit",
        "stats",
      ]);
      // Added back in Home's editor, it joins at the bottom like any other section.
      assert.deepEqual(editArrangement(removed, { add: "from-your-library" }).sections, [
        "favorites",
        "in-your-orbit",
        "stats",
        "from-your-library",
      ]);
    });
  });

  describe("Other orbits joining a Home arranged before it", () => {
    // Saved by a Wave whose catalogue had In your orbit and no Other orbits.
    const before = TODAYS_HOME.filter((id) => id !== "other-orbits");
    const arranged = (shown: string[], known: string[] = before) =>
      JSON.stringify({ shown, hidden: known.filter((id) => !shown.includes(id)) });

    test("it shows right after In your orbit, wherever the owner put In your orbit", () => {
      assert.deepEqual(
        parseHomeArrangement(
          arranged(["favorites", "in-your-orbit", "magic-queue", "from-your-library", "stats"]),
        ),
        ["favorites", "in-your-orbit", "other-orbits", "magic-queue", "from-your-library", "stats"],
      );
    });

    test("with In your orbit removed, it follows Artist mixes, or the nearest section before it", () => {
      assert.deepEqual(
        parseHomeArrangement(arranged(["artist-mixes", "favorites", "from-your-library"])),
        ["artist-mixes", "other-orbits", "favorites", "from-your-library"],
      );
      assert.deepEqual(parseHomeArrangement(arranged(["stats", "upcoming-shows"])), [
        "stats",
        "upcoming-shows",
        "other-orbits",
      ]);
      assert.deepEqual(parseHomeArrangement(arranged(["stats"])), ["other-orbits", "stats"]);
    });

    test("a Home arranged before In your orbit gets both after Artist mixes, In your orbit first", () => {
      const older = before.filter((id) => id !== "in-your-orbit");
      assert.deepEqual(
        parseHomeArrangement(arranged(["favorites", "artist-mixes", "stats"], older)),
        ["favorites", "artist-mixes", "in-your-orbit", "other-orbits", "stats"],
      );
    });

    test("it joins once: moved, it stays where it was dropped, and removed, it stays off", () => {
      const joined = parseArrangement(arranged(["favorites", "in-your-orbit", "stats"]));
      assert.deepEqual(joined.sections, ["favorites", "in-your-orbit", "other-orbits", "stats"]);
      const moved = editArrangement(joined, { move: { from: 2, to: 0 } });
      assert.deepEqual(parseArrangement(storeArrangement(moved)).sections, [
        "other-orbits",
        "favorites",
        "in-your-orbit",
        "stats",
      ]);
      const removed = editArrangement(joined, { remove: "other-orbits" });
      assert.deepEqual(hiddenSections(removed).includes("other-orbits"), true);
      const stored = storeArrangement(removed);
      const kept = ["favorites", "in-your-orbit", "stats"];
      assert.deepEqual(parseArrangement(stored).sections, kept);
      // Read and stored again, as on every later launch, it is still not added back.
      assert.deepEqual(parseArrangement(storeArrangement(parseArrangement(stored))).sections, kept);
    });
  });

  describe("Community playlists joining a Home arranged before it", () => {
    // Saved by a Wave whose catalogue had From your library and no Community playlists.
    const before = TODAYS_HOME.filter((id) => id !== "community-playlists");
    const arranged = (shown: string[], known: string[] = before) =>
      JSON.stringify({ shown, hidden: known.filter((id) => !shown.includes(id)) });

    test("it shows right after From your library, wherever the owner put From your library", () => {
      assert.deepEqual(
        parseHomeArrangement(arranged(["favorites", "artist-mixes", "from-your-library", "stats"])),
        ["favorites", "artist-mixes", "from-your-library", "community-playlists", "stats"],
      );
    });

    test("with From your library removed, it follows Artist mixes, not In your orbit", () => {
      assert.deepEqual(
        parseHomeArrangement(arranged(["artist-mixes", "favorites", "in-your-orbit", "stats"])),
        ["artist-mixes", "community-playlists", "favorites", "in-your-orbit", "stats"],
      );
    });

    test("with Artist mixes removed too, it follows the nearest section before it, or goes on top", () => {
      assert.deepEqual(parseHomeArrangement(arranged(["stats", "in-your-orbit", "favorites"])), [
        "stats",
        "in-your-orbit",
        "community-playlists",
        "favorites",
      ]);
      assert.deepEqual(parseHomeArrangement(arranged(["stats", "upcoming-shows"])), [
        "stats",
        "upcoming-shows",
        "community-playlists",
      ]);
      assert.deepEqual(parseHomeArrangement(arranged(["stats"])), ["community-playlists", "stats"]);
    });

    test("a Home arranged before all three gets them after Artist mixes, in catalogue order", () => {
      const older = before.filter((id) => id !== "in-your-orbit" && id !== "from-your-library");
      assert.deepEqual(
        parseHomeArrangement(arranged(["favorites", "artist-mixes", "stats"], older)),
        [
          "favorites",
          "artist-mixes",
          "in-your-orbit",
          "from-your-library",
          "community-playlists",
          "stats",
        ],
      );
    });

    test("it joins once: moved, it stays where it was dropped, and removed, it stays off", () => {
      const joined = parseArrangement(arranged(["favorites", "from-your-library", "stats"]));
      assert.deepEqual(joined.sections, [
        "favorites",
        "from-your-library",
        "community-playlists",
        "stats",
      ]);
      const moved = editArrangement(joined, { move: { from: 2, to: 0 } });
      assert.deepEqual(parseArrangement(storeArrangement(moved)).sections, [
        "community-playlists",
        "favorites",
        "from-your-library",
        "stats",
      ]);
      const removed = editArrangement(joined, { remove: "community-playlists" });
      assert.deepEqual(hiddenSections(removed).includes("community-playlists"), true);
      const stored = storeArrangement(removed);
      const kept = ["favorites", "from-your-library", "stats"];
      assert.deepEqual(parseArrangement(stored).sections, kept);
      // Read and stored again, as on every later launch, it is still not added back.
      assert.deepEqual(parseArrangement(storeArrangement(parseArrangement(stored))).sections, kept);
    });
  });

  test("anything unreadable stored reads as today's Home", () => {
    for (const stored of ["", "not json", "[]", '"stats"', "{}", '{"shown":"stats"}']) {
      assert.deepEqual(parseHomeArrangement(stored), TODAYS_HOME, stored);
    }
  });

  test("today's Home is stored as nothing", () => {
    assert.equal(storedHomeArrangement(TODAYS_HOME as HomeArrangement), null);
  });
});

describe("what Home lists", () => {
  test("Home keeps each arranged section as its own shelf", () => {
    assert.deepEqual(
      homeItems(
        [
          "recently-played",
          "recently-added",
          "most-played",
          "most-played-albums",
          "most-played-artists",
          "favorites",
          "in-your-orbit",
          "from-your-library",
          "community-playlists",
          "stats",
        ],
        { nothingPlayed: false },
      ),
      sections(
        "recently-played",
        "recently-added",
        "most-played",
        "most-played-albums",
        "most-played-artists",
        "favorites",
        "in-your-orbit",
        "from-your-library",
        "community-playlists",
        "stats",
      ),
    );
  });

  test("with nothing played, the line asking for a play comes before the first section plays fill", () => {
    assert.deepEqual(homeItems(TODAYS_HOME as HomeArrangement, { nothingPlayed: true }), [
      ...sections("new-releases", "upcoming-shows", "dj", "magic-queue", "artist-mixes"),
      "play-hint",
      { section: "in-your-orbit" },
      { section: "made-for-you" },
      { section: "other-orbits" },
      { section: "from-your-library" },
      { section: "community-playlists" },
      { section: "recently-added" },
      { section: "recently-played" },
      { section: "most-played" },
      { section: "most-played-albums" },
      { section: "most-played-artists" },
      { section: "favorites" },
      { section: "stats" },
    ]);
    assert.deepEqual(homeItems(["most-played-artists", "favorites"], { nothingPlayed: true }), [
      "play-hint",
      { section: "most-played-artists" },
      { section: "favorites" },
    ]);
  });

  test("with an empty Library, Home lists online sections, Other orbits too, under its empty state when arranged", () => {
    const empty = { nothingPlayed: true, empty: true };
    assert.deepEqual(homeItems(TODAYS_HOME as HomeArrangement, empty), [
      ...sections("new-releases", "upcoming-shows", "dj", "magic-queue", "artist-mixes"),
      { section: "other-orbits" },
      { section: "community-playlists" },
    ]);
    assert.deepEqual(homeItems(["favorites", "stats"], empty), []);
    assert.deepEqual(homeItems([], empty), []);
  });

  test("with nothing played and no section plays fill, there's no line asking for a play", () => {
    assert.deepEqual(
      homeItems(["favorites", "recently-added", "stats"], {
        nothingPlayed: true,
      }),
      sections("favorites", "recently-added", "stats"),
    );
  });

  test("with nothing played, free sections don't wait for a play", () => {
    assert.deepEqual(
      homeItems(["favorites", "magic-queue", "artist-mixes"], { nothingPlayed: true }),
      [{ section: "favorites" }, { section: "magic-queue" }, { section: "artist-mixes" }],
    );
    assert.deepEqual(
      homeItems(["magic-queue", "artist-mixes", "most-played"], { nothingPlayed: true }),
      [
        { section: "magic-queue" },
        { section: "artist-mixes" },
        "play-hint",
        { section: "most-played" },
      ],
    );
  });

  test("with nothing played, Made for you doesn't wait for a play", () => {
    assert.deepEqual(homeItems(["made-for-you", "most-played"], { nothingPlayed: true }), [
      { section: "made-for-you" },
      "play-hint",
      { section: "most-played" },
    ]);
  });

  test("free, orbit, library and community sections remain shelves", () => {
    assert.deepEqual(
      homeItems(
        [
          "magic-queue",
          "artist-mixes",
          "in-your-orbit",
          "from-your-library",
          "community-playlists",
        ],
        {
          nothingPlayed: false,
        },
      ),
      [
        { section: "magic-queue" },
        { section: "artist-mixes" },
        { section: "in-your-orbit" },
        { section: "from-your-library" },
        { section: "community-playlists" },
      ],
    );
  });

  test("shelves keep the owner's order around free sections", () => {
    assert.deepEqual(
      homeItems(["stats", "artist-mixes", "favorites", "magic-queue", "most-played-artists"], {
        nothingPlayed: false,
      }),
      [
        { section: "stats" },
        { section: "artist-mixes" },
        { section: "favorites" },
        { section: "magic-queue" },
        { section: "most-played-artists" },
      ],
    );
  });

  test("the line asking for a play precedes the first section that plays fill", () => {
    assert.deepEqual(
      homeItems(["favorites", "most-played-albums", "stats"], { nothingPlayed: true }),
      [
        { section: "favorites" },
        "play-hint",
        { section: "most-played-albums" },
        { section: "stats" },
      ],
    );
  });

  test("with every section removed, Home says how to add them back", () => {
    assert.deepEqual(homeItems([], { nothingPlayed: true }), ["no-sections"]);
    assert.deepEqual(homeItems([], { nothingPlayed: false }), ["no-sections"]);
  });
});

describe("Home's editor", () => {
  test("lists the sections Home doesn't show in catalogue order", () => {
    assert.deepEqual(hiddenHomeSections(["stats", "favorites", "recently-added", "most-played"]), [
      "new-releases",
      "upcoming-shows",
      "dj",
      "magic-queue",
      "artist-mixes",
      "in-your-orbit",
      "made-for-you",
      "other-orbits",
      "from-your-library",
      "community-playlists",
      "recently-played",
      "most-played-albums",
      "most-played-artists",
    ]);
    assert.deepEqual(hiddenHomeSections(TODAYS_HOME as HomeArrangement), []);
  });

  test("removing a section takes it off Home, the rest keeping their order", () => {
    assert.deepEqual(
      editHomeArrangement(["stats", "favorites", "most-played"], { remove: "favorites" }),
      ["stats", "most-played"],
    );
  });

  test("adding a section puts it at the bottom of Home", () => {
    assert.deepEqual(editHomeArrangement(["stats", "favorites"], { add: "recently-added" }), [
      "stats",
      "favorites",
      "recently-added",
    ]);
  });

  test("adding a section Home already shows changes nothing", () => {
    assert.deepEqual(editHomeArrangement(["stats", "favorites"], { add: "stats" }), [
      "stats",
      "favorites",
    ]);
  });

  test("dragging a section moves it to where it's dropped", () => {
    const arrangement: HomeArrangement = ["recently-added", "most-played", "favorites", "stats"];
    assert.deepEqual(editHomeArrangement(arrangement, { move: { from: 3, to: 0 } }), [
      "stats",
      "recently-added",
      "most-played",
      "favorites",
    ]);
    assert.deepEqual(editHomeArrangement(arrangement, { move: { from: 0, to: 2 } }), [
      "most-played",
      "favorites",
      "recently-added",
      "stats",
    ]);
  });
});

describe("merging Home's Stats and Listening overview", () => {
  test("Stats keeps the first shown section's place when both were shown", () => {
    const hidden = [
      "new-releases",
      "upcoming-shows",
      "dj",
      "magic-queue",
      "artist-mixes",
      "in-your-orbit",
      "made-for-you",
      "other-orbits",
      "from-your-library",
      "community-playlists",
      "recently-played",
      "most-played",
      "most-played-albums",
      "most-played-artists",
    ];
    for (const pair of [
      ["stats", "listening-overview"],
      ["listening-overview", "stats"],
    ]) {
      const shown = ["favorites", pair[0], "recently-added", pair[1]];
      assert.deepEqual(parseHomeArrangement(JSON.stringify({ shown, hidden })), [
        "favorites",
        "stats",
        "recently-added",
      ]);
    }
  });
});

test("merged Stats is visible if either old section was shown, and hidden if both were hidden", () => {
  const legacy = [...HOME_SECTIONS.map(({ id }) => id), "listening-overview"];
  for (const shown of [
    ["favorites", "stats"],
    ["favorites", "listening-overview"],
    ["favorites"],
    [],
  ]) {
    const arrangement = parseHomeArrangement(
      JSON.stringify({
        shown,
        hidden: legacy.filter((id) => !shown.includes(id)),
      }),
    );
    assert.deepEqual(arrangement, shown.length > 1 ? ["favorites", "stats"] : shown);
    assert.deepEqual(parseHomeArrangement(storedHomeArrangement(arrangement)), arrangement);
  }
});

test("new releases join an existing Home and can be moved or hidden even with an empty Library", () => {
  const old = JSON.stringify({
    shown: ["favorites"],
    hidden: HOME_SECTIONS.filter((s) => s.id !== "favorites" && s.id !== "new-releases").map(
      (s) => s.id,
    ),
  });
  assert.deepEqual(parseHomeArrangement(old), ["new-releases", "favorites"]);
  const moved = editHomeArrangement(["new-releases", "magic-queue", "artist-mixes"], {
    move: { from: 0, to: 2 },
  });
  assert.deepEqual(moved, ["magic-queue", "artist-mixes", "new-releases"]);
  assert.deepEqual(
    parseHomeArrangement(
      storedHomeArrangement(editHomeArrangement(moved, { remove: "new-releases" })),
    ),
    ["magic-queue", "artist-mixes"],
  );
});

test("Upcoming Shows joins an existing Home after New releases, and can be moved or hidden", () => {
  // Saved by a Wave whose catalogue had New releases and no Upcoming Shows.
  const old = JSON.stringify({
    shown: ["favorites", "new-releases", "stats"],
    hidden: HOME_SECTIONS.filter(
      (s) => !["favorites", "new-releases", "stats", "upcoming-shows"].includes(s.id),
    ).map((s) => s.id),
  });

  assert.deepEqual(parseHomeArrangement(old), [
    "favorites",
    "new-releases",
    "upcoming-shows",
    "stats",
  ]);
  const moved = editHomeArrangement(["upcoming-shows", "magic-queue", "artist-mixes"], {
    move: { from: 0, to: 2 },
  });
  assert.deepEqual(moved, ["magic-queue", "artist-mixes", "upcoming-shows"]);
  const removed = editHomeArrangement(moved, { remove: "upcoming-shows" });
  assert.deepEqual(parseHomeArrangement(storedHomeArrangement(removed)), [
    "magic-queue",
    "artist-mixes",
  ]);
  assert.deepEqual(hiddenHomeSections(removed).slice(0, 2), ["new-releases", "upcoming-shows"]);
  assert.deepEqual(editHomeArrangement(removed, { add: "upcoming-shows" }), [
    "magic-queue",
    "artist-mixes",
    "upcoming-shows",
  ]);
});

test("DJ joins saved Homes immediately before Magic Queue, even when Magic Queue was hidden", () => {
  const old = JSON.stringify({
    shown: ["favorites", "magic-queue", "artist-mixes", "stats"],
    hidden: HOME_SECTIONS.filter(
      (section) =>
        section.id !== "dj" &&
        !["favorites", "magic-queue", "artist-mixes", "stats"].includes(section.id),
    ).map((section) => section.id),
  });
  assert.deepEqual(parseHomeArrangement(old), [
    "favorites",
    "dj",
    "magic-queue",
    "artist-mixes",
    "stats",
  ]);

  const freeSectionsHidden = JSON.stringify({
    shown: ["favorites", "stats"],
    hidden: HOME_SECTIONS.filter(
      (section) => section.id !== "dj" && !["favorites", "stats"].includes(section.id),
    ).map((section) => section.id),
  });
  assert.deepEqual(parseHomeArrangement(freeSectionsHidden), ["dj", "favorites", "stats"]);
});

test("DJ can be removed, restored at the bottom, and moved independently of free sections", () => {
  const original = parseArrangement(null);
  const removed = editArrangement(original, { remove: "dj" });
  assert.equal(removed.sections.includes("dj"), false);
  assert.equal(hiddenSections(removed).includes("dj"), true);

  const restored = editArrangement(removed, { add: "dj" });
  assert.equal(restored.sections.at(-1), "dj");
  const moved = editArrangement(restored, {
    move: { from: restored.sections.length - 1, to: 1 },
  });
  assert.deepEqual(moved.sections.slice(0, 3), ["new-releases", "dj", "upcoming-shows"]);
  assert.deepEqual(moved.sections.slice(2, 4), ["upcoming-shows", "magic-queue"]);
});

test("Upcoming Shows is titled in the interface's language", () => {
  assert.equal(homeSectionTitle("upcoming-shows"), "Upcoming Shows");
  assert.equal(homeSectionTitle("upcoming-shows", catalogueOf("pt-BR")), "Próximos shows");
});

test("mobile Favorites fill Most played without history and leave the hint to other play sections", () => {
  const home: HomeArrangement = ["most-played", "recently-played"];
  const state = { nothingPlayed: true, rankedFavorites: true };
  assert.deepEqual(homeItems(home, state), [
    { section: "most-played" },
    "play-hint",
    { section: "recently-played" },
  ]);
  assert.deepEqual(homeItems(home, { ...state, empty: true }), [{ section: "most-played" }]);
});
