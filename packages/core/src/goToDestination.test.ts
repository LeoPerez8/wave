import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { goToDestination, type GoToLookups } from "./index.ts";

interface Artist {
  readonly id: number;
  readonly name: string;
}

/** Images stand for what the app would draw: a path in memory. */
const lookups = (
  albums: Record<number, { title: string; cover: string | null }> = {},
  artists: Record<number, { name: string; portrait: string | null }> = {},
): GoToLookups<string> => ({
  album: (id) => albums[id],
  artist: (id) => artists[id],
});

const song = {
  album: "ÉTER",
  credit: "Scalene",
  artistIds: [7],
  cover: "song-cover.jpg",
};

describe("goToDestination", () => {
  test("Go to Album names the album and shows its cover from memory", () => {
    assert.deepEqual(
      goToDestination(
        { action: "goToAlbum", albumId: 3 },
        song,
        lookups({ 3: { title: "ÉTER (Deluxe)", cover: "album.jpg" } }),
      ),
      { line: "ÉTER (Deluxe)", thumb: { kind: "cover", image: "album.jpg" } },
    );
  });

  test("an album not in memory opens with the song's own album and cover", () => {
    assert.deepEqual(goToDestination({ action: "goToAlbum", albumId: 3 }, song, lookups()), {
      line: "ÉTER",
      thumb: { kind: "cover", image: "song-cover.jpg" },
    });
  });

  test("no cover in memory keeps the icon", () => {
    assert.deepEqual(
      goToDestination(
        { action: "goToAlbum", albumId: 3 },
        { ...song, cover: null },
        lookups({ 3: { title: "ÉTER", cover: null } }),
      ),
      { line: "ÉTER", thumb: null },
    );
  });

  test("a YT Music album is named by the song's album", () => {
    assert.deepEqual(
      goToDestination(
        { action: "goToAlbum", album: "MPREb_hybrid" },
        {
          album: "Hybrid Theory",
          credit: "Linkin Park",
          cover: "https://yt/cover",
        },
        lookups(),
      ),
      { line: "Hybrid Theory", thumb: { kind: "cover", image: "https://yt/cover" } },
    );
  });

  test("a YT Music album whose name isn't known gets no line, never its browse id", () => {
    for (const album of [undefined, null, ""])
      assert.deepEqual(
        goToDestination(
          { action: "goToAlbum", album: "MPREb_hybrid" },
          { album, credit: "Linkin Park" },
          lookups(),
        ),
        { line: null, thumb: null },
      );
  });

  test("Go to Artist with one artist names them and shows their portrait", () => {
    assert.deepEqual(
      goToDestination(
        { action: "goToArtist", artists: { kind: "open", artistId: 7 } },
        song,
        lookups({}, { 7: { name: "Scalene", portrait: "scalene.jpg" } }),
      ),
      { line: "Scalene", thumb: { kind: "portrait", image: "scalene.jpg" } },
    );
  });

  test("an artist not in memory is named by the credit when it credits only them, with the icon", () => {
    assert.deepEqual(
      goToDestination(
        { action: "goToArtist", artists: { kind: "open", artistId: 7 } },
        song,
        lookups(),
      ),
      { line: "Scalene", thumb: null },
    );
  });

  test("an artist not in memory among several credited gets no line", () => {
    assert.deepEqual(
      goToDestination(
        { action: "goToArtist", artists: { kind: "open", artistId: 7 } },
        { ...song, credit: "Scalene, Fresno", artistIds: [7, 8] },
        lookups(),
      ),
      { line: null, thumb: null },
    );
  });

  test("several artists lead to the picker: the credit, and the icon", () => {
    assert.deepEqual(
      goToDestination(
        { action: "goToArtist", artists: { kind: "choose", artistIds: [7, 8] } },
        { ...song, credit: "Scalene, Fresno", artistIds: [7, 8] },
        lookups({}, { 7: { name: "Scalene", portrait: "scalene.jpg" } }),
      ),
      { line: "Scalene, Fresno", thumb: null },
    );
  });

  test("a streamed song's Library artist is named, with their portrait from memory", () => {
    const artist: Artist = { id: 7, name: "Scalene" };
    assert.deepEqual(
      goToDestination(
        {
          action: "goToArtist",
          streamedArtists: { kind: "open", target: { kind: "library", artist } },
        },
        { credit: "Scalene" },
        lookups({}, { 7: { name: "Scalene", portrait: "scalene.jpg" } }),
      ),
      { line: "Scalene", thumb: { kind: "portrait", image: "scalene.jpg" } },
    );
  });

  test("a streamed song's YouTube Music artist is named, with the icon", () => {
    assert.deepEqual(
      goToDestination(
        {
          action: "goToArtist",
          artists: { kind: "open", target: { kind: "yt", name: "Linkin Park" } },
        },
        { credit: "Linkin Park" },
        lookups(),
      ),
      { line: "Linkin Park", thumb: null },
    );
  });

  test("a streamed song's several artists read as its credit", () => {
    assert.deepEqual(
      goToDestination(
        {
          action: "goToArtist",
          artists: {
            kind: "choose",
            targets: [
              { kind: "yt", name: "Zedd" },
              { kind: "unread", name: "Bebe Rexha" },
            ],
          },
        },
        { credit: "Zedd & Bebe Rexha" },
        lookups(),
      ),
      { line: "Zedd & Bebe Rexha", thumb: null },
    );
  });

  test("a blank name gives no line", () => {
    assert.deepEqual(
      goToDestination({ action: "goToAlbum", albumId: 3 }, { ...song, album: "  " }, lookups()),
      { line: null, thumb: { kind: "cover", image: "song-cover.jpg" } },
    );
  });

  test("other entries and a link to the page you're on have no destination", () => {
    assert.equal(goToDestination({ action: "addToPlaylist" }, song, lookups()), undefined);
    assert.equal(
      goToDestination({ action: "goToArtist", artists: { kind: "here" } }, song, lookups()),
      undefined,
    );
  });
});
