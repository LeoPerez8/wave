import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  EMPTY_QUEUE,
  queuePlaylist,
  unsearchedTrackId,
  type MagicSeed,
  type QueuePlaylistOptions,
  type QueueState,
  type YtSong,
} from "./index.ts";

const ytSong = (videoId: string): YtSong => ({
  videoId,
  title: `Song ${videoId}`,
  artists: ["Artist"],
  album: null,
  durationMs: 200_000,
  artworkUrl: null,
  explicit: false,
});

const queueOf = (trackIds: readonly string[], index = 0, session?: string): QueueState => ({
  ...EMPTY_QUEUE,
  context: session === undefined ? null : { kind: "magic", id: session },
  entries: trackIds.map((trackId, at) => ({ key: `k${at}`, trackId, contextIndex: at })),
  index,
});

const magic = (title: string, kind: MagicSeed["kind"] = "track") => ({
  id: "s1",
  seed: { kind, id: "1", title },
});

const saved = (options: Partial<QueuePlaylistOptions<YtSong>> = {}) =>
  queuePlaylist({
    queue: queueOf(["1", "2"]),
    session: null,
    streamed: (trackId) => (trackId.startsWith("yt:") ? ytSong(trackId.slice(3)) : null),
    names: [],
    date: new Date(2026, 11, 22, 21, 30),
    language: "en",
    ...options,
  });

describe("queuePlaylist", () => {
  test("holds the playing song and Up Next in order, leaving out what played", () => {
    assert.deepEqual(saved({ queue: queueOf(["9", "4", "7", "2"], 1) }).songs, [
      { source: "library", trackId: 4 },
      { source: "library", trackId: 7 },
      { source: "library", trackId: 2 },
    ]);
  });

  test("holds each song once, at its first place", () => {
    assert.deepEqual(saved({ queue: queueOf(["4", "yt:abc", "4", "7", "yt:abc"]) }).songs, [
      { source: "library", trackId: 4 },
      { source: "stream", song: ytSong("abc") },
      { source: "library", trackId: 7 },
    ]);
  });

  test("keeps streamed songs and songs still to be searched, but not a stream with no details", () => {
    const listed = {
      title: "Listed",
      artists: ["Someone"],
      album: null,
      durationMs: null,
      artworkUrl: null,
    };
    assert.deepEqual(
      saved({
        queue: queueOf(["yt:abc", unsearchedTrackId(listed), "yt:gone"]),
        streamed: (trackId) => (trackId === "yt:abc" ? ytSong("abc") : null),
      }).songs,
      [
        { source: "stream", song: ytSong("abc") },
        { source: "unsearched", song: listed },
      ],
    );
  });

  test("names an ordinary queue after the day it's saved, in the app's language", () => {
    assert.equal(saved().name, "Queue · 22 December");
    assert.equal(saved({ language: "pt-BR" }).name, "Fila · 22 de dezembro");
  });

  test("names a Magic Queue after its seed, in the app's language", () => {
    const queue = queueOf(["1", "2"], 0, "s1");
    const session = magic("Midnight City");
    assert.equal(saved({ queue, session }).name, "Magic Queue · Midnight City");
    assert.equal(saved({ queue, session, language: "pt-BR" }).name, "Fila Mágica · Midnight City");
    assert.equal(saved({ queue, session: magic("DJ", "dj") }).name, "Magic Queue · DJ");
  });

  test("names a queue by its day when the last Magic Queue was replaced", () => {
    const queue = queueOf(["1", "2"], 0, "another");
    assert.equal(saved({ queue, session: magic("Old Seed") }).name, "Queue · 22 December");
  });

  test("names what a plain tap on a song began by its day: that queue is never a Magic Queue", () => {
    const queue = queueOf(["1", "2"], 0, "s1");
    const session = { ...magic("Midnight City"), plainPlay: true };
    assert.equal(saved({ queue, session }).name, "Queue · 22 December");
  });

  test("numbers a name already taken, whatever its case or accents", () => {
    assert.equal(saved({ names: ["queue · 22 december"] }).name, "Queue · 22 December 2");
    assert.equal(
      saved({ names: ["Queue · 22 December", "Queue · 22 December 2"] }).name,
      "Queue · 22 December 3",
    );
  });

  test("keeps a long seed's name within a playlist name's length, its number included", () => {
    const queue = queueOf(["1"], 0, "s1");
    const session = magic("Long ".repeat(40));
    const { name } = saved({ queue, session });
    assert.ok([...name].length <= 100);
    const second = saved({ queue, session, names: [name] }).name;
    assert.ok([...second].length <= 100);
    assert.ok(second.endsWith(" 2"));
  });
});
