import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  favoriteEntries,
  favoriteEntryKey,
  favoriteSpineKeys,
  readPlaylistEntrySong,
  sortFavoriteEntries,
  writePlaylistEntrySong,
  ytFavoriteWithoutFile,
  type FavoriteWithoutFile,
  type StarredSong,
  type YtSong,
} from "./index.ts";

/** A starred Library song, as the Favorites list reads it. */
const track = (
  id: number,
  title: string,
  starredAt: number,
  more: Partial<StarredSong> = {},
): StarredSong & { readonly title: string } => ({
  id,
  title,
  titleSort: title.toLowerCase(),
  artistSort: "daft punk",
  albumSort: "discovery",
  albumId: 1,
  discNumber: 1,
  trackNumber: id,
  addedAt: 1_000 + id,
  path: `/music/${title}.mp3`,
  starredAt,
  ...more,
});

const ytSong = (videoId: string, title: string, artist = "Daft Punk"): YtSong => ({
  videoId,
  title,
  artists: [artist],
  album: "Random Access Memories",
  durationMs: 300_000,
  artworkUrl: null,
  explicit: false,
});

/** [song] starred at [addedAt] without a file, as the store reads it back. */
const withoutFile = (song: YtSong, addedAt: number): FavoriteWithoutFile => {
  const { id, song: entry } = ytFavoriteWithoutFile(song);
  const stored = readPlaylistEntrySong(writePlaylistEntrySong(entry));
  assert.ok(stored !== null);
  return { id, song: stored, addedAt };
};

const titles = (entries: ReturnType<typeof favoriteEntries>): string[] =>
  entries.map((entry) =>
    entry.source === "library" ? (entry.track as ReturnType<typeof track>).title : entry.song.title,
  );

describe("The Favorites list", () => {
  // Each newest star first, as the store reads them.
  const library = [track(2, "Aerodynamic", 300), track(1, "One More Time", 100)];
  const streamed = [
    withoutFile(ytSong("touch", "Touch"), 400),
    withoutFile(ytSong("crush", "Instant Crush"), 200),
  ];

  test("lists Library favorites and favorites without a file together, newest star first", () => {
    assert.deepEqual(titles(favoriteEntries(library, streamed)), [
      "Touch",
      "Aerodynamic",
      "Instant Crush",
      "One More Time",
    ]);
  });

  test("a favorite without a file plays as a YT Music entry, with its star date", () => {
    const [touch] = favoriteEntries([], streamed);
    assert.equal(touch?.source, "stream");
    assert.ok(touch?.source === "stream");
    assert.equal(touch.song.videoId, "touch");
    assert.equal(touch.starredAt, 400);
    assert.equal(favoriteEntryKey(touch), "yt:touch");
  });

  test("each entry has its own key: a Library song by its track, one without a file by its id", () => {
    const keys = favoriteEntries(library, streamed).map(favoriteEntryKey);
    assert.deepEqual(keys, ["yt:touch", "2", "yt:crush", "1"]);
  });

  test("sorts both kinds by star date, oldest first", () => {
    const sorted = sortFavoriteEntries(favoriteEntries(library, streamed), {
      key: "starred",
      descending: false,
    });
    assert.deepEqual(titles(sorted), ["One More Time", "Instant Crush", "Aerodynamic", "Touch"]);
  });

  test("sorts both kinds by song name, ignoring a leading article", () => {
    const sorted = sortFavoriteEntries(
      favoriteEntries(library, [...streamed, withoutFile(ytSong("game", "The Game"), 50)]),
      { key: "title", descending: false },
    );
    assert.deepEqual(titles(sorted), [
      "Aerodynamic",
      "The Game",
      "Instant Crush",
      "One More Time",
      "Touch",
    ]);
  });

  test("sorts a favorite without a file by artist with the Library's songs", () => {
    const sorted = sortFavoriteEntries(
      favoriteEntries(library, [withoutFile(ytSong("abba", "Dancing Queen", "ABBA"), 10)]),
      { key: "artist", descending: false },
    );
    assert.deepEqual(titles(sorted), ["Dancing Queen", "One More Time", "Aerodynamic"]);
  });

  test("by date added, a favorite without a file counts from its star", () => {
    const sorted = sortFavoriteEntries(
      favoriteEntries(
        [track(1, "Old", 5_000, { addedAt: 10 })],
        [withoutFile(ytSong("new", "New"), 3_000)],
      ),
      { key: "added", descending: true },
    );
    assert.deepEqual(titles(sorted), ["New", "Old"]);
  });
});

describe("The Favorites list's A–Z spine", () => {
  test("files a favorite without a file under its title as the Library's songs are", () => {
    const entries = sortFavoriteEntries(
      favoriteEntries(
        [track(1, "aerodynamic", 100)],
        [withoutFile(ytSong("game", "The Game"), 200)],
      ),
      { key: "title", descending: false },
    );
    assert.deepEqual(favoriteSpineKeys(entries, { key: "title", descending: false }), [
      "aerodynamic",
      "game",
    ]);
  });

  test("has none in star order", () => {
    assert.equal(
      favoriteSpineKeys(favoriteEntries([], []), { key: "starred", descending: true }),
      undefined,
    );
  });
});
