import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { pageDestination, pageLibrary } from "./index.ts";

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

  test("a compilation credited to Various Artists is the Library's compilation of its title", () => {
    const various = pageLibrary(
      [...ARTISTS, { id: 3, name: "Various Artists" }],
      [
        { id: 12, title: "Now 50", albumArtistIds: [2] },
        { id: 13, title: "Now 50", albumArtistIds: [3] },
      ],
    );
    const tap = { kind: "album", artists: ["Various Artists"], browseId: "MPREb_n" } as const;
    const on = { library: various, enabled: true };
    assert.deepEqual(pageDestination({ ...tap, title: "Now 50" }, on), {
      kind: "album",
      album: { id: 13, title: "Now 50", albumArtistIds: [3] },
      integrated: true,
    });
    assert.deepEqual(pageDestination({ ...tap, title: "Now 51" }, on), {
      kind: "yt-album",
      browseId: "MPREb_n",
    });
    assert.deepEqual(pageDestination({ ...tap, title: "Now 50", artists: ["Björk"] }, on), {
      kind: "yt-album",
      browseId: "MPREb_n",
    });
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
