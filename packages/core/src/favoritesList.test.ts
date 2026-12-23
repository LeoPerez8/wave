import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  catalogueOf,
  favoriteEntries,
  favoriteEntryKey,
  favoriteLastPlayed,
  favoriteLastPlayedLabel,
  favoritePlayKey,
  favoriteSpineEntries,
  favoriteSpineKeys,
  lastPlayedGroups,
  recordingKey,
  readPlaylistEntrySong,
  sortFavoriteEntries,
  writePlaylistEntrySong,
  ytFavoriteWithoutFile,
  type FavoritePlays,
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

  test("has years in star order, a favorite without a file counting by its star", () => {
    const starred = (year: number) => new Date(year, 5, 15).getTime();
    const sort = { key: "starred", descending: true } as const;
    const entries = sortFavoriteEntries(
      favoriteEntries(
        Array.from({ length: 24 }, (_, at) => track(at + 1, `song ${at}`, starred(2025))),
        [withoutFile(ytSong("game", "The Game"), starred(2026))],
      ),
      sort,
    );
    assert.deepEqual(favoriteSpineEntries(entries, sort), [
      { letter: "2026", index: 0 },
      { letter: "2025", index: 1 },
    ]);
  });

  test("has no letters in star order", () => {
    assert.equal(
      favoriteSpineKeys(favoriteEntries([], []), { key: "starred", descending: true }),
      undefined,
    );
  });
});

describe("Favorites by Last played", () => {
  const plays = (
    byTrack: Record<number, number>,
    byVideo: Record<string, number> = {},
    byRecording: Record<string, number> = {},
  ): FavoritePlays => ({
    byTrack: new Map(Object.entries(byTrack).map(([id, at]) => [Number(id), at])),
    byVideo: new Map(Object.entries(byVideo)),
    byRecording: new Map(Object.entries(byRecording)),
  });
  // Starred newest first: Veridis (40), Fresh (30), Digital (20), Aerodynamic (10), Touch (5).
  const entries = favoriteEntries(
    [
      track(1, "Veridis Quo", 40),
      track(2, "Digital Love", 20),
      track(3, "Aerodynamic", 10),
      track(4, "Something About Us", 3),
    ],
    [withoutFile(ytSong("v-fresh", "Fresh"), 30), withoutFile(ytSong("v-touch", "Touch"), 5)],
  );
  const played = plays({ 1: 500, 3: 100 }, { "v-touch": 300 });
  const lastPlayedOf = (entry: (typeof entries)[number]) => favoriteLastPlayed(entry, played);

  test("oldest first puts the never played first, newest star first, then the oldest play", () => {
    const sort = { key: "lastPlayed", descending: false } as const;
    const sorted = sortFavoriteEntries(entries, sort, lastPlayedOf);
    assert.deepEqual(titles(sorted), [
      "Fresh",
      "Digital Love",
      "Something About Us",
      "Aerodynamic",
      "Touch",
      "Veridis Quo",
    ]);
    assert.deepEqual(lastPlayedGroups(sorted, sort, lastPlayedOf), [
      { kind: "never", count: 3, from: 0 },
      { kind: "played", count: 3, from: 3 },
    ]);
  });

  test("newest first puts the latest play first and the never played last, newest star first", () => {
    const sort = { key: "lastPlayed", descending: true } as const;
    const sorted = sortFavoriteEntries(entries, sort, lastPlayedOf);
    assert.deepEqual(titles(sorted), [
      "Veridis Quo",
      "Touch",
      "Aerodynamic",
      "Fresh",
      "Digital Love",
      "Something About Us",
    ]);
    assert.deepEqual(lastPlayedGroups(sorted, sort, lastPlayedOf), [
      { kind: "played", count: 3, from: 0 },
      { kind: "never", count: 3, from: 3 },
    ]);
  });

  test("played on the same date, the newest star leads, then the song name, either way", () => {
    const tied = favoriteEntries(
      [track(1, "Veridis Quo", 10), track(2, "Aerodynamic", 30), track(3, "Digital Love", 30)],
      [],
    );
    const same = plays({ 1: 500, 2: 500, 3: 500 });
    const of = (entry: (typeof tied)[number]) => favoriteLastPlayed(entry, same);
    for (const descending of [false, true])
      assert.deepEqual(titles(sortFavoriteEntries(tied, { key: "lastPlayed", descending }, of)), [
        "Aerodynamic",
        "Digital Love",
        "Veridis Quo",
      ]);
  });

  test("a played row says how long ago it played; a never played one keeps its length", () => {
    const DAY = 86_400_000;
    const now = 1_000 * DAY;
    const label = (index: number, language: "en" | "pt-BR") => {
      const entry = entries[index];
      assert.ok(entry !== undefined);
      const history = plays({ 1: now - 190 * DAY, 3: now - DAY }, { "v-touch": now - 5_000 });
      return favoriteLastPlayedLabel(entry, history, now, catalogueOf(language));
    };
    // Veridis Quo, Fresh (never played), Digital Love, Aerodynamic, Touch, Something About Us.
    assert.equal(label(0, "en"), "6 months ago");
    assert.equal(label(0, "pt-BR"), "há 6 meses");
    assert.equal(label(1, "en"), undefined);
    assert.equal(label(3, "en"), "yesterday");
    assert.equal(label(4, "pt-BR"), "agora mesmo");
  });

  test("a group with no favorite is left out, and other sorts have no groups", () => {
    const none = () => undefined;
    const sort = { key: "lastPlayed", descending: false } as const;
    assert.deepEqual(lastPlayedGroups(sortFavoriteEntries(entries, sort, none), sort, none), [
      { kind: "never", count: 6, from: 0 },
    ]);
    assert.deepEqual(lastPlayedGroups(entries, { key: "starred", descending: true }, none), []);
  });

  test("a favorite without a file finds the plays from when its file was in the Library", () => {
    const [fresh] = favoriteEntries([], [withoutFile(ytSong("v-x", "Fresh"), 1)]);
    assert.ok(fresh !== undefined);
    const key = recordingKey({
      title: "Fresh",
      album: "Random Access Memories",
      albumArtist: "Daft Punk",
      discNumber: 1,
      trackNumber: 7,
    });
    assert.equal(
      favoriteLastPlayed(fresh, plays({}, { "v-x": 50 }, { [favoritePlayKey(key)]: 90 })),
      90,
    );
  });

  test("a favorite without a file takes no play of another song on its album", () => {
    const [fresh] = favoriteEntries([], [withoutFile(ytSong("v-x", "Fresh"), 1)]);
    assert.ok(fresh !== undefined);
    const within = recordingKey({
      title: "Within",
      album: "Random Access Memories",
      albumArtist: "Daft Punk",
      discNumber: 1,
      trackNumber: 3,
    });
    assert.equal(
      favoriteLastPlayed(fresh, plays({}, {}, { [favoritePlayKey(within)]: 90 })),
      undefined,
    );
  });
});
