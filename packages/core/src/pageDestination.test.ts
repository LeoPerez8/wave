import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { pageDestination, pageLibrary, type PageLibrary } from "./index.ts";

const ARTISTS = [
  { id: 1, name: "Björk" },
  { id: 2, name: "Daft Punk" },
];
const ALBUMS = [
  { id: 10, title: "Homogenic", albumArtistIds: [1] },
  { id: 11, title: "Discovery", albumArtistIds: [2] },
];
const library = pageLibrary(ARTISTS, ALBUMS);

describe("pageDestination: albums", () => {
  test("an album the Library has opens the Library album, integrated", () => {
    assert.deepEqual(
      pageDestination(
        { kind: "album", title: "Homogenic (Remastered)", artists: ["Björk"], browseId: "MPREb_h" },
        { library, enabled: true },
      ),
      { kind: "album", album: ALBUMS[0], integrated: true },
    );
  });

  test("a collaboration finds the album of any artist it credits", () => {
    assert.deepEqual(
      pageDestination(
        { kind: "album", title: "Discovery", artists: ["Someone", "Daft Punk"], browseId: null },
        { library, enabled: true },
      ),
      { kind: "album", album: ALBUMS[1], integrated: true },
    );
  });

  test("an album the Library lacks opens the YT Music album", () => {
    assert.deepEqual(
      pageDestination(
        { kind: "album", title: "Debut", artists: ["Björk"], browseId: "MPREb_d" },
        { library, enabled: true },
      ),
      { kind: "yt-album", browseId: "MPREb_d" },
    );
  });

  test("an album the Library lacks, its YT Music page not yet known, has no page yet", () => {
    assert.equal(
      pageDestination(
        { kind: "album", title: "Debut", artists: ["Björk"], browseId: null },
        { library, enabled: true },
      ),
      undefined,
    );
  });

  test("before the Library is read, an album opens its YT Music page", () => {
    assert.deepEqual(
      pageDestination(
        { kind: "album", title: "Homogenic", artists: ["Björk"], browseId: "MPREb_h" },
        { library: null, enabled: true },
      ),
      { kind: "yt-album", browseId: "MPREb_h" },
    );
  });

  const taylor = (albums: readonly string[], title: string, facts: object = {}) => {
    const shelf = albums.map((name, id) => ({
      id,
      title: name,
      albumArtistIds: [5],
      year: 2014,
      trackCount: 13,
    }));
    const found = pageDestination(
      { kind: "album", title, artists: ["Taylor Swift"], browseId: "MPREb_t", ...facts },
      { library: pageLibrary([{ id: 5, name: "Taylor Swift" }], shelf), enabled: true },
    );
    return found?.kind === "album" ? found.album.title : found?.kind;
  };

  test("an edition of an album is that album", () => {
    for (const title of [
      "1989 (Deluxe)",
      "1989 [Deluxe Version]",
      "1989 (Remastered 2021)",
      "1989 - 10th Anniversary Edition",
      "1989 (feat. Someone)",
    ]) {
      assert.equal(taylor(["1989"], title), "1989", title);
      assert.equal(taylor([title], "1989"), title, title);
    }
  });

  test("a re-recording, a single, an EP and a live album are other releases", () => {
    for (const title of [
      "1989 (Taylor's Version)",
      "1989 (Taylor’s Version) [Deluxe]",
      "1989 (Deluxe Taylor's Version)",
      "1989 (2023 Version)",
      "1989 - Single",
      "1989 (Deluxe Single)",
      "1989 - EP",
      "1989 EP",
      "1989 (Live)",
    ]) {
      assert.equal(taylor(["1989"], title), "yt-album", title);
      assert.equal(taylor([title], "1989"), "yt-album", title);
      assert.equal(taylor(["1989", title], title), title, title);
    }
  });

  test("each edition of a re-recording is the re-recording", () => {
    assert.equal(
      taylor(["1989", "1989 (Taylor's Version)"], "1989 (Taylor’s Version) [Deluxe]"),
      "1989 (Taylor's Version)",
    );
  });

  test("a single named as its album is not the album, by how few songs it has", () => {
    assert.equal(taylor(["1989"], "1989", { songCount: 1 }), "yt-album");
    assert.equal(taylor(["1989"], "1989", { songCount: 11 }), "1989");
    assert.equal(taylor(["1989"], "1989", { songCount: 19 }), "1989");
  });

  test("a Various Artists compilation needs its year, or else its song count, to agree with its title", () => {
    const compilation = {
      id: 13,
      title: "Now 50",
      albumArtistIds: [3],
      year: 2001,
      trackCount: 40,
    };
    const various = pageLibrary(
      [...ARTISTS, { id: 3, name: "Various Artists" }],
      [{ ...compilation, id: 12, albumArtistIds: [2] }, compilation],
    );
    const lands = (
      facts: { year?: number | null; songCount?: number },
      of: PageLibrary<unknown, unknown> = various,
    ) =>
      pageDestination(
        {
          kind: "album",
          title: "Now 50",
          artists: ["Various Artists"],
          browseId: "MPREb_n",
          ...facts,
        },
        { library: of, enabled: true },
      )?.kind;
    assert.equal(lands({ year: 2001, songCount: 42 }), "album");
    assert.equal(lands({ year: null, songCount: 40 }), "album");
    assert.equal(lands({}), "yt-album");
    assert.equal(lands({ songCount: 38 }), "yt-album");
    assert.equal(lands({ year: 2014, songCount: 40 }), "yt-album", "another year's namesake");
    const unknown = pageLibrary(
      [{ id: 3, name: "Various Artists" }],
      [{ id: 13, title: "Now 50", albumArtistIds: [3] }],
    );
    assert.equal(lands({ year: 2001, songCount: 40 }, unknown), "yt-album");
  });

  test("with YT Music off, the Library album opens on its own and any other its YT Music page, which says so", () => {
    const off = { library, enabled: false };
    assert.deepEqual(
      pageDestination(
        { kind: "album", title: "Homogenic", artists: ["Björk"], browseId: "MPREb_h" },
        off,
      ),
      { kind: "album", album: ALBUMS[0], integrated: false },
    );
    assert.deepEqual(
      pageDestination(
        { kind: "album", title: "Debut", artists: ["Björk"], browseId: "MPREb_d" },
        off,
      ),
      { kind: "yt-album", browseId: "MPREb_d" },
    );
  });
});

describe("pageDestination: artists", () => {
  test("an artist the Library has opens the Library artist, integrated", () => {
    assert.deepEqual(
      pageDestination(
        { kind: "artist", name: "bjork", browseId: "UC_b" },
        { library, enabled: true },
      ),
      { kind: "artist", artist: ARTISTS[0], integrated: true },
    );
  });

  test("an artist the Library lacks opens the YT Music artist, by browse id or by name", () => {
    const on = { library, enabled: true };
    assert.deepEqual(pageDestination({ kind: "artist", name: "Röyksopp", browseId: "UC_r" }, on), {
      kind: "yt-artist",
      name: "Röyksopp",
      browseId: "UC_r",
    });
    assert.deepEqual(pageDestination({ kind: "artist", name: "Röyksopp", browseId: null }, on), {
      kind: "yt-artist",
      name: "Röyksopp",
      browseId: null,
    });
  });

  test("with YT Music off, the Library artist opens on its own and any other their YT Music page, which says so", () => {
    const off = { library, enabled: false };
    assert.deepEqual(pageDestination({ kind: "artist", name: "Björk", browseId: null }, off), {
      kind: "artist",
      artist: ARTISTS[0],
      integrated: false,
    });
    assert.deepEqual(pageDestination({ kind: "artist", name: "Röyksopp", browseId: "UC_r" }, off), {
      kind: "yt-artist",
      name: "Röyksopp",
      browseId: "UC_r",
    });
  });

  test("a name or title of symbols opens the Library's page of just that, from any opener", () => {
    const symbols = pageLibrary(
      [
        { id: 1, name: "???" },
        { id: 2, name: "!!!" },
        { id: 3, name: "Ed Sheeran" },
      ],
      [
        { id: 10, title: "×", albumArtistIds: [3] },
        { id: 11, title: "÷", albumArtistIds: [3] },
      ],
    );
    const on = { library: symbols, enabled: true };
    const artist = pageDestination({ kind: "artist", name: "!!!", browseId: "UC_c" }, on);
    assert.equal(artist?.kind === "artist" && artist.artist.id, 2);
    const nobody = pageDestination({ kind: "artist", name: "$$$", browseId: "UC_d" }, on);
    assert.equal(nobody?.kind, "yt-artist");
    const album = (title: string) =>
      pageDestination({ kind: "album", title, artists: ["Ed Sheeran"], browseId: "MPREb_e" }, on);
    const divide = album("÷");
    assert.equal(divide?.kind === "album" && divide.album.id, 11);
    assert.equal(album("=")?.kind, "yt-album");
    // A streamed song that names no album has no Library page to open.
    assert.equal(album("")?.kind, "yt-album");
  });

  test("a name that isn't an artist's opens nobody's Library page", () => {
    const unknown = pageLibrary([{ id: 9, name: "Unknown Artist" }], []);
    assert.deepEqual(
      pageDestination(
        { kind: "artist", name: "Unknown Artist", browseId: "UC_u" },
        { library: unknown, enabled: true },
      ),
      { kind: "yt-artist", name: "Unknown Artist", browseId: "UC_u" },
    );
  });
});
