/// <reference types="node" />
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";

import type { QueueEntry, YtSong } from "@wave/core";
import * as Effect from "effect/Effect";

import type { PlayableSongRow } from "@wave/client";
import {
  YT_COVERS_AT_ONCE,
  cacheYtCoversLater,
  learnQueueTracks,
  learnQueueTracksForPlay,
  learnQueueTracksForUndo,
  learnTracksToLoad,
  learnUnknownQueueTracks,
  lookupFailed,
  queueTrackDownloaded,
  queueTracks,
  toQueueTrack,
  toUnsearchedQueueTrack,
  queuedYtSong,
  queuedShuffleSong,
  evenShuffleSongs,
  toYtQueueTrack,
  tracksToLookUp,
  type QueueTrack,
} from "./queueTracks.ts";

const song = (
  id: number,
  thumbPath: string | null = `/covers/${id}.thumb.jpg`,
): PlayableSongRow => ({
  id,
  path: `/music/${id}.flac`,
  title: `Song ${id}`,
  artist: `Artist ${id}`,
  album: `Album ${id}`,
  durationMs: 180_000,
  thumbPath,
  artworkPath: thumbPath === null ? null : `/covers/${id}.jpg`,
  titleSort: `song ${id}`,
  artistSort: `artist ${id}`,
  albumSort: `album ${id}`,
  addedAt: 0,
  albumId: id,
  artistId: id,
  artistIds: [id],
  discNumber: null,
  trackNumber: null,
  year: null,
  genre: null,
  hasLyrics: false,
  explicit: "unknown",
});

const ytSong = (videoId: string): YtSong => ({
  videoId,
  title: `Song ${videoId}`,
  artists: ["Artist"],
  album: null,
  durationMs: null,
  artworkUrl: `https://covers/${videoId}`,
  explicit: false,
});

const cover = (url: string) => ({
  path: `${url}.jpg`,
  thumbPath: `${url}.thumb.jpg`,
  palette: { dominant: "#000" },
});

/** Caches a cover while a new play replaces the queue. */
const cacheAfterNewPlay = (url: string) =>
  Effect.sync(() => {
    learnQueueTracks([song(1)].map(toQueueTrack), { forgetOthers: true });
    return cover(url);
  });

const entry = (trackId: string, key = `k${trackId}`): QueueEntry => ({
  key,
  trackId,
  contextIndex: null,
});

beforeEach(() => learnQueueTracks([], { forgetOthers: true }));

describe("queue tracks", () => {
  test("numbered Library tracks carry disc identity even outside an album queue", () => {
    assert.deepEqual(toQueueTrack({ ...song(7), trackNumber: 4, discNumber: 2 }).discTrack, {
      albumId: 7,
      discNumber: 2,
      trackNumber: 4,
    });
    assert.equal(
      toQueueTrack({ ...song(7), albumless: "song", trackNumber: 4 }).discTrack,
      undefined,
    );
  });

  test("a queued song carries its thumbnail for the queue rows", () => {
    assert.deepEqual(toQueueTrack(song(7)), {
      id: "7",
      path: "/music/7.flac",
      title: "Song 7",
      artist: "Artist 7",
      durationMs: 180_000,
      album: "Album 7",
      artworkPath: "/covers/7.jpg",
      thumbPath: "/covers/7.thumb.jpg",
      explicit: false,
    });
    assert.equal(toQueueTrack(song(8, null)).thumbPath, null);
  });

  test("a queued song carries whether it's explicit, unknown counting as clean", () => {
    assert.equal(toQueueTrack({ ...song(1), explicit: "explicit" }).explicit, true);
    assert.equal(toQueueTrack({ ...song(2), explicit: "clean" }).explicit, false);
    assert.equal(toQueueTrack(song(3)).explicit, false);
    assert.equal(toYtQueueTrack({ ...ytSong("x"), explicit: true }, null).explicit, true);
  });

  test("a keep start retains History tracks while learning its recommendations", () => {
    learnQueueTracks([song(1), song(2)].map(toQueueTrack), { forgetOthers: true });
    const command = {
      type: "play",
      trackIds: ["3"],
      context: { kind: "magic", id: "session" },
      keepCurrentAndReplaceUpNext: { trackId: "3" },
    } as const;

    learnQueueTracksForPlay(command, [song(3), song(4), song(5)].map(toQueueTrack), () => false);

    assert.deepEqual([...queueTracks.get().keys()], ["1", "2", "3", "4", "5"]);
    assert.equal(queueTracks.get().get("1")?.title, "Song 1");
  });

  test("Undo after a keep start retains the recommendation still playing", () => {
    learnQueueTracks([song(3)].map(toQueueTrack), { forgetOthers: true });

    learnQueueTracksForUndo([song(1), song(2)].map(toQueueTrack), true);

    assert.deepEqual([...queueTracks.get().keys()], ["3", "1", "2"]);
    assert.equal(queueTracks.get().get("3")?.title, "Song 3");
  });

  test("a YT Music song plays by its track id, with its credit and cached artwork", () => {
    const despacito: YtSong = {
      videoId: "kJQP7kiw5Fk",
      title: "Despacito",
      artists: ["Luis Fonsi", "Daddy Yankee"],
      album: "VIDA",
      durationMs: 229_000,
      artworkUrl: "https://lh3.googleusercontent.com/despacito=w544-h544",
      explicit: false,
    };
    const track = toYtQueueTrack(despacito, {
      path: "/files/artwork/abc.jpg",
      thumbPath: "/files/artwork/abc_thumb.jpg",
      palette: { dominant: "#203040" },
    });
    assert.deepEqual(track, {
      id: "yt:kJQP7kiw5Fk",
      path: "yt:kJQP7kiw5Fk",
      title: "Despacito",
      artist: "Luis Fonsi & Daddy Yankee",
      durationMs: 229_000,
      artists: ["Luis Fonsi", "Daddy Yankee"],
      album: "VIDA",
      artworkPath: "/files/artwork/abc.jpg",
      thumbPath: "/files/artwork/abc_thumb.jpg",
      palette: { dominant: "#203040" },
      explicit: false,
      ytSong: despacito,
    });
  });

  test("without cached artwork, a YT Music song shows YouTube's cover at the large size", () => {
    const track = toYtQueueTrack(
      {
        videoId: "kJQP7kiw5Fk",
        title: "Despacito",
        artists: ["Luis Fonsi"],
        album: null,
        durationMs: null,
        artworkUrl: "https://lh3.googleusercontent.com/despacito=w120-h120-l90-rj",
        explicit: false,
      },
      null,
    );
    assert.equal(
      track.artworkPath,
      "https://lh3.googleusercontent.com/despacito=w1200-h1200-l90-rj",
    );
    assert.equal(track.thumbPath, null);
    assert.equal(track.palette, null);
  });

  test("a YT Music song queued without a cover shows its video's thumbnail", () => {
    const track = toYtQueueTrack({ ...ytSong("0fllyJTBsRU"), artworkUrl: null }, null);
    assert.equal(track.artworkPath, "https://i.ytimg.com/vi/0fllyJTBsRU/mqdefault.jpg");
  });

  test("a YT Music song's queue track gives back the song it was queued from", () => {
    const despacito = {
      videoId: "kJQP7kiw5Fk",
      title: "Despacito",
      artists: ["Luis Fonsi", "Daddy Yankee"],
      album: "VIDA",
      durationMs: 229_000,
      artworkUrl: "https://lh3.googleusercontent.com/despacito=w120-h120-l90-rj",
      explicit: false,
      albumId: "MPREb_vida",
    };
    assert.deepEqual(queuedYtSong(toYtQueueTrack(despacito, cover("x"))), despacito);
    assert.equal(queuedYtSong(toQueueTrack(song(1))), null);
  });

  test("a YT Music song saved with the queue before it kept its song is rebuilt from its details", () => {
    const saved: QueueTrack = {
      id: "yt:kJQP7kiw5Fk",
      path: "yt:kJQP7kiw5Fk",
      title: "Despacito",
      artist: "Luis Fonsi & Daddy Yankee",
      artists: ["Luis Fonsi", "Daddy Yankee"],
      album: "VIDA",
      artworkPath: "/files/artwork/abc.jpg",
      thumbPath: "/files/artwork/abc_thumb.jpg",
      explicit: true,
    };
    assert.deepEqual(queuedYtSong(saved), {
      videoId: "kJQP7kiw5Fk",
      title: "Despacito",
      artists: ["Luis Fonsi", "Daddy Yankee"],
      album: "VIDA",
      durationMs: null,
      artworkUrl: null,
      explicit: true,
      albumId: null,
    });
  });

  test("learned tracks are there to read straight away, and tell subscribers", () => {
    let told = 0;
    const stop = queueTracks.subscribe(() => told++);
    learnQueueTracks([song(1), song(2)].map(toQueueTrack));
    learnQueueTracks([song(3)].map(toQueueTrack));
    stop();
    assert.equal(told, 2);
    assert.deepEqual([...queueTracks.get().keys()], ["1", "2", "3"]);
    assert.equal(queueTracks.get().get("2")?.title, "Song 2");
  });

  test("a new play forgets the old queue's tracks", () => {
    learnQueueTracks([song(1)].map(toQueueTrack));
    learnQueueTracks([song(2)].map(toQueueTrack), { forgetOthers: true });
    assert.deepEqual([...queueTracks.get().keys()], ["2"]);
  });

  test("covers cached after a play starts fill in the queued YT Music songs, a few at a time", async () => {
    const songs = ["a", "b", "c", "d", "e"].map(ytSong);
    learnQueueTracks(
      songs.map((s) => toYtQueueTrack(s, null)),
      { forgetOthers: true },
    );
    let caching = 0;
    let most = 0;
    const cache = (url: string) =>
      Effect.gen(function* () {
        caching += 1;
        most = Math.max(most, caching);
        yield* Effect.sleep(5);
        caching -= 1;
        return cover(url);
      });

    await Effect.runPromise(cacheYtCoversLater(songs, cache));

    assert.equal(most, YT_COVERS_AT_ONCE);
    assert.equal(queueTracks.get().get("yt:c")?.thumbPath, "https://covers/c.thumb.jpg");
    assert.equal(queueTracks.get().get("yt:e")?.artworkPath, "https://covers/e.jpg");
  });

  test("a queued YT Music song without a cover gets its video's thumbnail cached", async () => {
    const bare = { ...ytSong("0fllyJTBsRU"), artworkUrl: null };
    learnQueueTracks([toYtQueueTrack(bare, null)], { forgetOthers: true });
    const asked: string[] = [];
    const cache = (url: string) =>
      Effect.sync(() => {
        asked.push(url);
        return cover("https://covers/0fllyJTBsRU");
      });

    await Effect.runPromise(cacheYtCoversLater([bare], cache));

    assert.deepEqual(asked, ["https://i.ytimg.com/vi/0fllyJTBsRU/hq720.jpg"]);
    assert.equal(
      queueTracks.get().get("yt:0fllyJTBsRU")?.artworkPath,
      "https://covers/0fllyJTBsRU.jpg",
    );
  });

  test("a cover cached after its song left the queue doesn't bring it back", async () => {
    learnQueueTracks([toYtQueueTrack(ytSong("a"), null)], { forgetOthers: true });
    await Effect.runPromise(cacheYtCoversLater([ytSong("a")], cacheAfterNewPlay));

    assert.deepEqual([...queueTracks.get().keys()], ["1"]);
  });

  test("covers landing together reach subscribers in one change", async () => {
    const songs = Array.from({ length: 50 }, (_, i) => ytSong(`s${i}`));
    learnQueueTracks(
      songs.map((s) => toYtQueueTrack(s, null)),
      { forgetOthers: true },
    );
    let told = 0;
    const stop = queueTracks.subscribe(() => told++);
    await Effect.runPromise(cacheYtCoversLater(songs, (url) => Effect.succeed(cover(url))));
    stop();

    assert.equal(told, 1);
    for (const s of songs) {
      const track = queueTracks.get().get(`yt:${s.videoId}`);
      assert.equal(track?.thumbPath, `https://covers/${s.videoId}.thumb.jpg`);
      assert.deepEqual(track?.palette, { dominant: "#000" });
    }
  });

  test("the playing song's cover shows at once, while the others' wait for company", async () => {
    const songs = ["a", "b", "c"].map(ytSong);
    learnQueueTracks(
      songs.map((s) => toYtQueueTrack(s, null)),
      { forgetOthers: true },
    );
    let release = (): void => {};
    const later = new Promise<void>((resolve) => {
      release = resolve;
    });
    const seen: (string | null | undefined)[][] = [];
    const cache = (url: string) =>
      url.endsWith("/b")
        ? Effect.succeed(cover(url))
        : Effect.promise(() => later).pipe(Effect.as(cover(url)));
    const stop = queueTracks.subscribe(() =>
      seen.push(["a", "b", "c"].map((id) => queueTracks.get().get(`yt:${id}`)?.thumbPath)),
    );
    const caching = Effect.runPromise(
      cacheYtCoversLater(songs, cache, (trackId) => trackId === "yt:b"),
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    release();
    await caching;
    stop();

    assert.deepEqual(seen, [
      [null, "https://covers/b.thumb.jpg", null],
      ["https://covers/a.thumb.jpg", "https://covers/b.thumb.jpg", "https://covers/c.thumb.jpg"],
    ]);
  });

  test("cached covers reach the player too, once the queue's tracks have them", async () => {
    const songs = ["a", "b"].map(ytSong);
    learnQueueTracks(
      songs.map((s) => toYtQueueTrack(s, null)),
      { forgetOthers: true },
    );
    const handed: [string, string, string | null | undefined][] = [];
    await Effect.runPromise(
      cacheYtCoversLater(
        songs,
        (url) => Effect.succeed(cover(url)),
        () => false,
        (covers) => {
          for (const [id, { artworkPath }] of covers) {
            handed.push([id, artworkPath, queueTracks.get().get(id)?.artworkPath]);
          }
        },
      ),
    );

    assert.deepEqual(handed, [
      ["yt:a", "https://covers/a.jpg", "https://covers/a.jpg"],
      ["yt:b", "https://covers/b.jpg", "https://covers/b.jpg"],
    ]);
  });

  test("a cover cached after its song left the queue doesn't reach the player", async () => {
    learnQueueTracks([toYtQueueTrack(ytSong("a"), null)], { forgetOthers: true });
    const handed: string[] = [];
    await Effect.runPromise(
      cacheYtCoversLater(
        [ytSong("a")],
        cacheAfterNewPlay,
        () => false,
        (covers) => handed.push(...covers.keys()),
      ),
    );

    assert.deepEqual(handed, []);
  });

  test("a song that left the queue before its turn isn't cached", async () => {
    const songs = ["a", "b", "c", "d"].map(ytSong);
    learnQueueTracks(
      songs.map((s) => toYtQueueTrack(s, null)),
      { forgetOthers: true },
    );
    const cached: string[] = [];
    const cache = (url: string) =>
      Effect.sync(() => {
        cached.push(url);
        // A new play takes over while the first covers are cached.
        learnQueueTracks([song(1)].map(toQueueTrack), { forgetOthers: true });
        return cover(url);
      });
    await Effect.runPromise(cacheYtCoversLater(songs, cache));

    // Those already under way when it took over may finish; none starts after.
    assert.ok(cached.length <= YT_COVERS_AT_ONCE);
    assert.ok(!cached.includes("https://covers/c") && !cached.includes("https://covers/d"));
    assert.deepEqual([...queueTracks.get().keys()], ["1"]);
  });

  test("a cover that can't be cached leaves YouTube's", async () => {
    learnQueueTracks([toYtQueueTrack(ytSong("a"), null)], { forgetOthers: true });

    await Effect.runPromise(cacheYtCoversLater([ytSong("a")], () => Effect.fail("offline")));

    assert.equal(queueTracks.get().get("yt:a")?.artworkPath, "https://covers/a");
  });

  test("a YT Music row's small cover is cached at the large size", async () => {
    const small = {
      ...ytSong("a"),
      artworkUrl: "https://lh3.googleusercontent.com/a=w120-h120-l90-rj",
    };
    learnQueueTracks([toYtQueueTrack(small, null)], { forgetOthers: true });
    const cached: string[] = [];
    const cache = (url: string) => Effect.sync(() => (cached.push(url), cover(url)));

    await Effect.runPromise(cacheYtCoversLater([small], cache));

    assert.deepEqual(cached, ["https://lh3.googleusercontent.com/a=w1200-h1200-l90-rj"]);
  });

  test("a video thumbnail is cached at the largest size the video has", async () => {
    const video = {
      ...ytSong("a"),
      artworkUrl: "https://i.ytimg.com/vi/vid/hqdefault.jpg?sqp=abc",
    };
    learnQueueTracks([toYtQueueTrack(video, null)], { forgetOthers: true });
    const asked: string[] = [];
    const cache = (url: string) =>
      Effect.suspend(() => {
        asked.push(url);
        return url.includes("hq720") ? Effect.fail("HTTP 404") : Effect.succeed(cover(url));
      });

    await Effect.runPromise(cacheYtCoversLater([video], cache));

    assert.deepEqual(asked, [
      "https://i.ytimg.com/vi/vid/hq720.jpg",
      "https://i.ytimg.com/vi/vid/maxresdefault.jpg",
    ]);
    assert.equal(
      queueTracks.get().get("yt:a")?.artworkPath,
      "https://i.ytimg.com/vi/vid/maxresdefault.jpg.jpg",
    );
  });

  test("nothing to learn leaves the tracks as they were", () => {
    learnQueueTracks([song(1)].map(toQueueTrack));
    const before = queueTracks.get();
    learnQueueTracks([]);
    assert.equal(queueTracks.get(), before);
  });
});

describe("tracksToLookUp", () => {
  test("asks only for tracks the queue doesn't know, each once", () => {
    learnQueueTracks([song(1)].map(toQueueTrack));
    const entries = [entry("1"), entry("2"), entry("3"), entry("2", "again")];
    assert.deepEqual(tracksToLookUp(entries), ["2", "3"]);
    // Asked already: opening the queue again doesn't ask again, even before the answer.
    assert.deepEqual(tracksToLookUp(entries), []);
  });

  test("a failed lookup is asked again next time", () => {
    assert.deepEqual(tracksToLookUp([entry("40")]), ["40"]);
    lookupFailed(["40"]);
    assert.deepEqual(tracksToLookUp([entry("40")]), ["40"]);
  });
});

describe("learnTracksToLoad", () => {
  const readSongs = (asked: number[][]) => (ids: readonly number[]) =>
    Effect.sync(() => {
      asked.push([...ids]);
      return ids.map((id) => song(id));
    });

  test("reads the unknown songs the player is about to load, and only those", async () => {
    learnQueueTracks([song(1)].map(toQueueTrack), { forgetOthers: true });
    const asked: number[][] = [];
    await Effect.runPromise(learnTracksToLoad(["1", "7"], readSongs(asked), () => []));
    assert.deepEqual(asked, [[7]]);
    assert.equal(queueTracks.get().get("7")?.title, "Song 7");
  });

  test("reads a song an earlier lookup is still on its way with", async () => {
    learnQueueTracks([], { forgetOthers: true });
    assert.deepEqual(tracksToLookUp([entry("8")]), ["8"]);
    await Effect.runPromise(learnTracksToLoad(["8"], readSongs([]), () => []));
    assert.equal(queueTracks.get().get("8")?.title, "Song 8");
  });

  test("a YT Music song comes from the details saved with the queue", async () => {
    learnQueueTracks([], { forgetOthers: true });
    const saved = toYtQueueTrack(
      {
        videoId: "v9",
        title: "Saved",
        artists: ["A"],
        album: null,
        durationMs: null,
        artworkUrl: null,
        explicit: false,
      },
      null,
    );
    const asked: number[][] = [];
    await Effect.runPromise(learnTracksToLoad([saved.id], readSongs(asked), () => [saved]));
    assert.deepEqual(asked, []);
    assert.equal(queueTracks.get().get(saved.id)?.title, "Saved");
  });

  test("a read that fails leaves the songs unknown, without failing", async () => {
    learnQueueTracks([], { forgetOthers: true });
    await Effect.runPromise(
      learnTracksToLoad(
        ["9"],
        () => Effect.fail("no database"),
        () => [],
      ),
    );
    assert.equal(queueTracks.get().has("9"), false);
  });
});

describe("learnUnknownQueueTracks", () => {
  test("looks up the unknown tracks once and learns them", async () => {
    learnQueueTracks([song(1)].map(toQueueTrack));
    const asked: number[][] = [];
    const songsByIds = (ids: readonly number[]) =>
      Effect.sync(() => {
        asked.push([...ids]);
        return ids.map((id) => song(id));
      });
    await Effect.runPromise(learnUnknownQueueTracks([entry("1"), entry("5")], songsByIds));
    await Effect.runPromise(learnUnknownQueueTracks([entry("1"), entry("5")], songsByIds));
    assert.deepEqual(asked, [[5]]);
    assert.equal(queueTracks.get().get("5")?.title, "Song 5");
  });

  test("a YT Music song is never looked up in the Library", async () => {
    const asked: number[][] = [];
    const songsByIds = (ids: readonly number[]) =>
      Effect.sync(() => {
        asked.push([...ids]);
        return ids.map((id) => song(id));
      });
    await Effect.runPromise(
      learnUnknownQueueTracks([entry("yt:dQw4w9WgXcQ"), entry("9")], songsByIds),
    );
    assert.deepEqual(asked, [[9]]);
  });

  test("a YT Music song the queue doesn't know is learned from the details saved with the queue", async () => {
    const saved = toYtQueueTrack(
      {
        videoId: "dQw4w9WgXcQ",
        title: "Never Gonna Give You Up",
        artists: ["Rick Astley"],
        album: "Whenever You Need Somebody",
        durationMs: 213_000,
        artworkUrl: "https://lh3.googleusercontent.com/cover=w544-h544",
        explicit: false,
      },
      null,
    );
    const none = () => Effect.succeed([] as PlayableSongRow[]);
    await Effect.runPromise(
      learnUnknownQueueTracks([entry("yt:dQw4w9WgXcQ")], none, () => [saved]),
    );
    assert.equal(queueTracks.get().get("yt:dQw4w9WgXcQ")?.title, "Never Gonna Give You Up");
  });

  test("an unsearched song is learned from the details saved with the queue, never looked up", async () => {
    const saved = toUnsearchedQueueTrack({
      title: "Touch",
      artists: ["Daft Punk", "Paul Williams"],
      album: "Random Access Memories",
      durationMs: 498_000,
      artworkUrl: "https://i.scdn.co/image/ram",
    });
    assert.deepEqual(
      [saved.artist, saved.artworkPath, saved.thumbPath],
      ["Daft Punk & Paul Williams", "https://i.scdn.co/image/ram", null],
    );
    const asked: number[][] = [];
    const songsByIds = (ids: readonly number[]) => {
      asked.push([...ids]);
      return Effect.succeed([] as PlayableSongRow[]);
    };
    await Effect.runPromise(learnUnknownQueueTracks([entry(saved.id)], songsByIds, () => [saved]));
    assert.equal(queueTracks.get().get(saved.id)?.title, "Touch");
    assert.deepEqual(asked, []);
  });

  test("a failed lookup is tried again next time", async () => {
    const failing = () => Effect.fail("no database");
    await Effect.runPromise(learnUnknownQueueTracks([entry("6")], failing));
    const found = (ids: readonly number[]) => Effect.succeed(ids.map((id) => song(id)));
    await Effect.runPromise(learnUnknownQueueTracks([entry("6")], found));
    assert.equal(queueTracks.get().get("6")?.title, "Song 6");
  });
});

test("a queued song carries the downloaded icon only while its Library file is there", () => {
  const filed = toQueueTrack(song(7));
  assert.equal(queueTrackDownloaded(filed, new Set()), true);
  // A scan that no longer finds the file keeps the song as a missing song.
  assert.equal(queueTrackDownloaded(filed, new Set(["7"])), false);
  assert.equal(queueTrackDownloaded(toYtQueueTrack(ytSong("v1"), null), new Set()), false);
  assert.equal(queueTrackDownloaded(undefined, new Set()), false);
});

describe("queuedShuffleSong", () => {
  test("gives Even Shuffle a YT Music song's first artist and album, and no genre", () => {
    const track = toYtQueueTrack(
      { ...ytSong("v1"), artists: ["Bring Me the Horizon", "BABYMETAL"], album: "Post Human" },
      null,
    );
    assert.deepEqual(queuedShuffleSong(track), {
      artist: "Bring Me the Horizon",
      genre: null,
      album: "Post Human",
    });
  });

  test("falls back on the credit shown when the song's artists weren't kept", () => {
    const { artists: _, ...saved } = toYtQueueTrack(ytSong("v2"), null);
    assert.deepEqual(queuedShuffleSong(saved), { artist: "Artist", genre: null, album: null });
    // A Library song the Library couldn't be asked about: its credit and album.
    assert.deepEqual(queuedShuffleSong(toQueueTrack(song(3))), {
      artist: "Artist 3",
      genre: null,
      album: "Album 3",
    });
  });

  test("goes by the credit's primary artist, so a featured artist doesn't make another", () => {
    const featuring = { ...toQueueTrack(song(4)), artist: "Lana Del Rey feat. Father John Misty" };
    assert.equal(queuedShuffleSong(featuring).artist, "Lana Del Rey");
    const { artists: _, ...saved } = toYtQueueTrack(
      { ...ytSong("v5"), artists: ["Sleep Token", "Bring Me the Horizon"] },
      null,
    );
    assert.equal(queuedShuffleSong(saved).artist, "Sleep Token");
    // A credit naming nobody leaves the artist unknown.
    assert.equal(queuedShuffleSong({ ...featuring, artist: "" }).artist, null);
  });
});

describe("evenShuffleSongs", () => {
  test("takes each song from the Library first, then from what the queue knows of it", () => {
    const library = new Map([["1", { artist: "Deftones", genre: "Metal", album: "White Pony" }]]);
    const queued = new Map(
      [toQueueTrack(song(1)), toQueueTrack(song(2)), toYtQueueTrack(ytSong("v3"), null)].map(
        (track) => [track.id, track],
      ),
    );
    assert.deepEqual(
      evenShuffleSongs(["1", "2", "yt:v3", "9"], library, queued),
      new Map([
        ["1", { artist: "Deftones", genre: "Metal", album: "White Pony" }],
        ["2", { artist: "Artist 2", genre: null, album: "Album 2" }],
        ["yt:v3", { artist: "Artist", genre: null, album: null }],
      ]),
    );
  });
});
