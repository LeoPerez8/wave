import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { artistTabItems, type ArtistTabsInput } from "./index.ts";

/** A page with the artist's songs, a Popular list known, nothing found, settled, nothing in About. */
const page = (
  over: Partial<ArtistTabsInput<string, string, { description: string }>> = {},
): ArtistTabsInput<string, string, { description: string }> => ({
  chosen: "popular",
  songs: ["t1", "t2", "t3"],
  popularKnown: true,
  found: null,
  settled: true,
  about: null,
  similar: [],
  shows: false,
  stats: false,
  inLibrary: { offered: false, rows: ["t1", "t2", "t3"] },
  libraryAlbums: false,
  ...over,
});

/** The tabs the bar offers for a page with [over]. */
const tabsOf = (over: Parameters<typeof page>[0]) =>
  artistTabItems(page(over)).tabs.map(({ tab }) => tab);

describe("artistTabItems", () => {
  test("Popular opens on Find and the sort, then every song in order, and plays them all", () => {
    const view = artistTabItems(page());
    assert.equal(view.tab, "popular");
    assert.deepEqual(view.items, [
      { type: "find" },
      { type: "song", song: "t1", index: 0 },
      { type: "song", song: "t2", index: 1 },
      { type: "song", song: "t3", index: 2 },
    ]);
    assert.deepEqual(view.play, ["t1", "t2", "t3"]);
  });

  test("Home grows by five without narrowing playback or Find", () => {
    const songs = Array.from({ length: 13 }, (_, i) => String(i));
    for (const [pageCount, count] of [
      [1, 5],
      [2, 10],
      [3, 13],
    ] as const) {
      const view = artistTabItems(
        page({ songs, pageCount, libraryAlbums: true, about: { description: "Bio" } }),
      );
      assert.equal(view.items[0]?.type, "librarySummary");
      assert.equal(view.items.at(-1)?.type, "about");
      assert.deepEqual(
        view.items.filter((i) => i.type === "song").map((i) => i.index),
        Array.from({ length: count }, (_, i) => i),
      );
      assert.equal(
        view.items.some((i) => i.type === "showMore"),
        count < songs.length,
      );
      assert.equal(view.play, songs);
    }
    assert.deepEqual(artistTabItems(page({ songs, found: [12] })).items, [
      { type: "find" },
      { type: "song", song: "12", index: 12 },
    ]);
  });

  test("the songs screen opens the full order and Find keeps playback indices", () => {
    const songs = Array.from({ length: 12 }, (_, n) => String(n));
    const input = page({
      songs,
      songsOnly: true,
      libraryAlbums: true,
      about: { description: "Bio" },
    });
    const view = artistTabItems(input);
    assert.deepEqual(view.tabs, []);
    assert.deepEqual(view.items, [
      { type: "find" },
      ...songs.map((song, index) => ({ type: "song", song, index })),
    ]);
    const found = artistTabItems({ ...input, found: [11] });
    assert.deepEqual(found.items, [{ type: "find" }, { type: "song", song: "11", index: 11 }]);
    assert.equal(found.play, songs);
  });

  describe("which tabs show", () => {
    test("the first tab reads Home while YouTube Music's list is known", () => {
      assert.deepEqual(artistTabItems(page()).tabs, [{ tab: "popular", label: "artistHome" }]);
    });

    test("with no Popular list the first tab reads Home and holds the songs", () => {
      const view = artistTabItems(page({ popularKnown: false }));
      assert.deepEqual(view.tabs, [{ tab: "popular", label: "artistHome" }]);
      assert.deepEqual(
        view.items.filter((item) => item.type === "song").map((item) => item.song),
        ["t1", "t2", "t3"],
      );
    });

    test("a Library page not read yet has its tabs in their places, over nothing", () => {
      const view = artistTabItems(page({ unread: true, songs: [], stats: true }));
      assert.deepEqual(
        view.tabs.map(({ tab }) => tab),
        ["popular", "discography", "inLibrary", "about"],
      );
      assert.deepEqual(view.items, []);
      const about = artistTabItems(page({ unread: true, chosen: "about", stats: true }));
      assert.deepEqual(about.items, [{ type: "stats" }]);
    });

    test("About shows when it has anything: a description, shows, stats or similar artists", () => {
      assert.deepEqual(tabsOf({ about: { description: "Formed in 1992." } }), ["popular", "about"]);
      assert.deepEqual(tabsOf({ shows: true }), ["popular", "about"]);
      assert.deepEqual(tabsOf({ stats: true }), ["popular", "about"]);
      assert.deepEqual(tabsOf({ similar: ["a1"] }), ["popular", "about"]);
    });

    test("About is left out with nothing in it, a blank description included", () => {
      const view = artistTabItems(page({ about: { description: "  " } }));
      assert.deepEqual(
        view.tabs.map(({ tab }) => tab),
        ["popular"],
      );
    });

    test("In Library shows while the filter offers it and the songs have settled", () => {
      const inLibrary = { offered: true, rows: ["t1", "t3"] };
      assert.deepEqual(artistTabItems(page({ inLibrary })).tabs, [
        { tab: "popular", label: "artistHome" },
        { tab: "inLibrary", label: "inLibrary" },
      ]);
      assert.deepEqual(tabsOf({ inLibrary, stats: true }), ["popular", "inLibrary", "about"]);
    });

    test("In Library opens the local rows while YouTube Music is loading", () => {
      const inLibrary = { offered: true, rows: ["t1"] };
      // Discography shows its skeleton tiles meanwhile.
      assert.deepEqual(tabsOf({ inLibrary, settled: false }), [
        "popular",
        "discography",
        "inLibrary",
      ]);
      const view = artistTabItems(page({ inLibrary, settled: false, chosen: "inLibrary" }));
      assert.deepEqual(view.play, ["t1"]);
    });

    test("In Library is left out when there are no library items", () => {
      assert.deepEqual(tabsOf({}), ["popular"]);
    });

    test("Home keeps In Library available offline", () => {
      const inLibrary = { offered: true, rows: ["t1"] };
      assert.deepEqual(tabsOf({ inLibrary, popularKnown: false }), ["popular", "inLibrary"]);
    });

    test("a tab chosen that isn't offered falls back to the first", () => {
      const view = artistTabItems(page({ chosen: "about" }));
      assert.equal(view.tab, "popular");
      assert.equal(view.items[0]?.type, "find");
    });
  });

  describe("In Library", () => {
    /** A page whose filter keeps t1 and t3 of three songs, with In Library chosen. */
    const inLibraryPage = (over: Parameters<typeof page>[0] = {}) =>
      page({
        chosen: "inLibrary",
        inLibrary: { offered: true, rows: ["t1", "t3"] },
        libraryAlbums: true,
        ...over,
      });

    test("Your albums, then Your songs with their count, Find and the songs kept, playing them", () => {
      const view = artistTabItems(inLibraryPage());
      assert.equal(view.tab, "inLibrary");
      assert.deepEqual(view.items, [
        { type: "section", label: "yourAlbums" },
        { type: "albums" },
        { type: "countedSection", label: "yourSongs", count: 2 },
        { type: "find" },
        { type: "song", song: "t1", index: 0 },
        { type: "song", song: "t3", index: 1 },
      ]);
      assert.deepEqual(view.play, ["t1", "t3"]);
    });

    test("with no Library albums the songs open the tab", () => {
      assert.deepEqual(artistTabItems(inLibraryPage({ libraryAlbums: false })).items.slice(0, 2), [
        { type: "countedSection", label: "yourSongs", count: 2 },
        { type: "find" },
      ]);
    });

    test("Find narrows the songs kept, what is over the field staying, and plays them all", () => {
      // [found] are places in the tab's songs: t3 is In Library's second.
      const view = artistTabItems(inLibraryPage({ found: [1] }));
      assert.deepEqual(view.items, [
        { type: "section", label: "yourAlbums" },
        { type: "albums" },
        { type: "countedSection", label: "yourSongs", count: 2 },
        { type: "find" },
        { type: "song", song: "t3", index: 1 },
      ]);
      assert.deepEqual(view.play, ["t1", "t3"]);
    });

    test("a query that finds nothing says No songs match", () => {
      assert.deepEqual(artistTabItems(inLibraryPage({ found: [] })).items.slice(-2), [
        { type: "find" },
        { type: "noMatch" },
      ]);
    });

    test("when the last library song and album leave, the tab falls back to Home", () => {
      const view = artistTabItems(
        inLibraryPage({ libraryAlbums: false, inLibrary: { offered: false, rows: [] } }),
      );
      assert.equal(view.tab, "popular");
      assert.deepEqual(view.play, ["t1", "t2", "t3"]);
    });
  });

  describe("About", () => {
    test("the description, then Shows, Stats and Fans might also like, playing Popular's songs", () => {
      const about = { description: "Formed in 1992." };
      const view = artistTabItems(
        page({ chosen: "about", about, shows: true, stats: true, similar: ["a1", "a2"] }),
      );
      assert.equal(view.tab, "about");
      assert.deepEqual(view.items, [
        { type: "about", about },
        { type: "shows" },
        { type: "stats" },
        { type: "section", label: "fansAlsoLike" },
        { type: "similar", artists: ["a1", "a2"] },
      ]);
      assert.deepEqual(view.play, ["t1", "t2", "t3"]);
    });

    test("each part is left out on its own when the artist has none of it", () => {
      const view = artistTabItems(
        page({ chosen: "about", about: { description: "" }, stats: true }),
      );
      assert.deepEqual(view.items, [{ type: "stats" }]);
    });

    test("Awards follow the description, before Shows, and show About on their own", () => {
      const about = { description: "Formed in 1992." };
      const awards = {
        source: "wikipedia" as const,
        awards: [
          {
            id: "Example Music Awards",
            award: "Example Music Awards",
            years: [2023],
            wins: [{ category: "Album of the Year", year: 2023, work: "Example Album" }],
          },
        ],
      };
      const view = artistTabItems(page({ chosen: "about", about, awards, shows: true }));
      assert.deepEqual(view.items, [
        { type: "about", about },
        { type: "awards", awards },
        { type: "shows" },
      ]);
      assert.deepEqual(tabsOf({ awards }), ["popular", "about"]);
      assert.deepEqual(tabsOf({ awards: { source: "wikidata", awards: [] } }), ["popular"]);
    });

    test("Find's query doesn't narrow About", () => {
      const view = artistTabItems(page({ chosen: "about", stats: true, found: [] }));
      assert.deepEqual(view.items, [{ type: "stats" }]);
      assert.deepEqual(view.play, ["t1", "t2", "t3"]);
    });
  });

  describe("Find in artist", () => {
    test("nothing over the field comes or goes as Home is searched (#3358)", () => {
      const home = page({
        libraryAlbums: true,
        inLibrary: { offered: true, rows: ["t1"] },
        about: { description: "Bio" },
      });
      const over = [{ type: "librarySummary" }, { type: "albums" }, { type: "find" }];
      assert.deepEqual(artistTabItems(home).items.slice(0, 3), over);
      assert.deepEqual(artistTabItems({ ...home, found: [1] }).items, [
        ...over,
        { type: "song", song: "t2", index: 1 },
      ]);
    });

    test("narrows Popular to the songs found, each keeping its place, under the field", () => {
      const view = artistTabItems(page({ found: [2, 0] }));
      assert.deepEqual(view.items, [
        { type: "find" },
        { type: "song", song: "t3", index: 2 },
        { type: "song", song: "t1", index: 0 },
      ]);
      // A tap on a song found plays the tab's whole list from it.
      assert.deepEqual(view.play, ["t1", "t2", "t3"]);
    });

    test("a query that finds nothing says No songs match", () => {
      assert.deepEqual(artistTabItems(page({ found: [] })).items, [
        { type: "find" },
        { type: "noMatch" },
      ]);
    });
  });

  describe("while YouTube Music's songs are asked", () => {
    test("skeleton rows follow the Library's songs", () => {
      assert.deepEqual(artistTabItems(page({ songs: ["t1"], settled: false })).items, [
        { type: "find" },
        { type: "song", song: "t1", index: 0 },
        { type: "skeletons" },
      ]);
    });

    test("a query that finds nothing yet waits on the skeletons, not No songs match", () => {
      assert.deepEqual(artistTabItems(page({ found: [], settled: false })).items, [
        { type: "find" },
        { type: "skeletons" },
      ]);
    });
  });

  describe("Discography", () => {
    test("follows Popular and holds the releases newest first, two covers to a row", () => {
      const a = release("A", 2010);
      const b = release("B", 2020);
      const c = release("C", 2015);
      const view = discography({ releases: { albums: [a, b, c], singles: [], appearsOn: [] } });
      assert.deepEqual(
        view.tabs.map(({ tab, label }) => [tab, label]),
        [
          ["popular", "artistHome"],
          ["discography", "discography"],
        ],
      );
      assert.equal(view.tab, "discography");
      assert.deepEqual(view.items, [
        { type: "covers", covers: [b, c] },
        { type: "covers", covers: [a] },
      ]);
    });

    describe("kind pills", () => {
      const album = release("Album", 2018);
      const single = release("Single", 2021);
      const guest = release("Guest", 2019);
      const releases = { albums: [album], singles: [single], appearsOn: [guest] };

      test("All, then each kind with releases, over every release newest first", () => {
        const view = discography({ releases });
        assert.deepEqual(view.items, [
          {
            type: "kinds",
            kinds: [
              { kind: "all", label: "allReleases" },
              { kind: "albums", label: "albums" },
              { kind: "singles", label: "singlesAndEps" },
              { kind: "appearsOn", label: "appearsOn" },
            ],
            kind: "all",
          },
          { type: "covers", covers: [single, guest] },
          { type: "covers", covers: [album] },
        ]);
      });

      test("a kind chosen narrows the grid to its releases", () => {
        assert.deepEqual(discography({ releases, releaseKind: "singles" }).items.slice(1), [
          { type: "covers", covers: [single] },
        ]);
        assert.deepEqual(discography({ releases, releaseKind: "appearsOn" }).items.slice(1), [
          { type: "covers", covers: [guest] },
        ]);
      });

      test("a kind with nothing is left out, and choosing it falls back to All", () => {
        const view = discography({
          releases: { albums: [album], singles: [], appearsOn: [guest] },
          releaseKind: "singles",
        });
        assert.deepEqual(view.items[0], {
          type: "kinds",
          kinds: [
            { kind: "all", label: "allReleases" },
            { kind: "albums", label: "albums" },
            { kind: "appearsOn", label: "appearsOn" },
          ],
          kind: "all",
        });
        assert.deepEqual(view.items.slice(1), [{ type: "covers", covers: [guest, album] }]);
      });

      test("with one kind there's nothing to choose: no pills", () => {
        assert.deepEqual(
          discography({ releases: { albums: [album], singles: [], appearsOn: [] } }).items,
          [{ type: "covers", covers: [album] }],
        );
      });
    });

    test("is left out with no releases, and choosing it falls back to the first tab", () => {
      const view = discography({});
      assert.deepEqual(
        view.tabs.map(({ tab }) => tab),
        ["popular"],
      );
      assert.equal(view.tab, "popular");
    });

    test("sits between Popular and About", () => {
      const view = discography({
        releases: { albums: [release("A", 2010)], singles: [], appearsOn: [] },
        stats: true,
      });
      assert.deepEqual(
        view.tabs.map(({ tab }) => tab),
        ["popular", "discography", "about"],
      );
    });

    test("comes before In Library: Popular, Discography, In Library, About", () => {
      const view = discography({
        releases: { albums: [release("A", 2010)], singles: [], appearsOn: [] },
        inLibrary: { offered: true, rows: ["t1"] },
        stats: true,
      });
      assert.deepEqual(
        view.tabs.map(({ tab }) => tab),
        ["popular", "discography", "inLibrary", "about"],
      );
    });

    test("plays Popular's songs, and Find's query doesn't narrow it", () => {
      const a = release("A", 2010);
      const view = discography({
        releases: { albums: [a], singles: [], appearsOn: [] },
        found: [],
      });
      assert.deepEqual(view.items, [{ type: "covers", covers: [a] }]);
      assert.deepEqual(view.play, ["t1", "t2", "t3"]);
    });

    describe("while YouTube Music's releases are asked", () => {
      test("skeleton tiles follow the Library's releases", () => {
        const a = release("A", 2010);
        assert.deepEqual(
          discography({ releases: { albums: [a], singles: [], appearsOn: [] }, settled: false })
            .items,
          [{ type: "covers", covers: [a] }, { type: "coverSkeletons" }],
        );
      });

      test("the tab shows with skeleton tiles alone while nothing is known yet", () => {
        const view = discography({ settled: false });
        assert.equal(view.tab, "discography");
        assert.deepEqual(view.items, [{ type: "coverSkeletons" }]);
      });
    });
  });

  describe("a YouTube Music artist page", () => {
    test("with no songs to show (not found, YT Music off, no answer) Songs holds nothing, not even Find", () => {
      const view = artistTabItems(
        page({ songs: [], popularKnown: false, inLibrary: { offered: false, rows: [] } }),
      );
      assert.deepEqual(view.tabs, [{ tab: "popular", label: "artistHome" }]);
      assert.deepEqual(view.items, []);
      assert.deepEqual(view.play, []);
    });

    test("once read it has the same tabs, In Library while some songs are the Library's, and About without Stats", () => {
      const about = { description: "Formed in 1992." };
      const input = {
        ...page({
          about,
          similar: ["a1"],
          inLibrary: { offered: true, rows: ["t2"] },
        }),
        releases: { albums: [release("A", 2010)], singles: [], appearsOn: [] },
      };
      const view = artistTabItems<string, string, { description: string }, Release>(input);
      assert.deepEqual(
        view.tabs.map(({ tab }) => tab),
        ["popular", "discography", "inLibrary", "about"],
      );
      assert.deepEqual(
        artistTabItems({ ...input, chosen: "about" }).items.map((item) => item.type),
        ["about", "section", "similar"],
      );
      // None of its songs in the Library: no In Library.
      assert.deepEqual(
        artistTabItems({ ...input, inLibrary: { offered: false, rows: input.songs } }).tabs.map(
          ({ tab }) => tab,
        ),
        ["popular", "discography", "about"],
      );
    });
  });
});

/** A release of [year], named [title]. */
interface Release {
  readonly title: string;
  readonly year: number | null;
}

function release(title: string, year: number | null): Release {
  return { title, year };
}

/** The page with [over], Discography chosen. */
function discography(
  over: Partial<ArtistTabsInput<string, string, { description: string }, Release>>,
) {
  return artistTabItems<string, string, { description: string }, Release>({
    ...page(),
    chosen: "discography",
    ...over,
  });
}
