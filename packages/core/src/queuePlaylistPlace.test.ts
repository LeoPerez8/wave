import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  EMPTY_QUEUE,
  currentEntry,
  parseQueueState,
  playlistPlayback,
  playlistQueueItems,
  playlistQueueStart,
  queueHistory,
  queueSongTrackId,
  queuePlaylistPlace,
  queuePlaylistPlaces,
  reduceQueue,
  upNext,
} from "./index.ts";
import type { QueueCommand, QueueContextItem, QueueState } from "./index.ts";

const playlist = { kind: "playlist", id: "7" } as const;

/** A playlist's items: each word a track, the item ids counting from 100. */
const itemsOf = (trackIds: string): QueueContextItem[] =>
  trackIds.split(" ").map((trackId, i) => ({ trackId, itemId: 100 + i }));

const apply = (state: QueueState, ...commands: QueueCommand[]): QueueState =>
  commands.reduce((current, command) => reduceQueue(current, command).state, state);

/** Plays [played] from playlist 7, whose items are [items], from [startIndex]. */
const startPlaylist = (
  played: string,
  items: string,
  startIndex = 0,
  passOver?: (trackId: string) => boolean,
): QueueState =>
  reduceQueue(
    EMPTY_QUEUE,
    {
      type: "play",
      trackIds: played.split(" "),
      startIndex,
      context: playlist,
      contextItems: itemsOf(items),
    },
    Math.random,
    undefined,
    passOver,
  ).state;

/** Each entry's playlist item id, or "-" when it has none. */
const placesOf = (state: QueueState): string =>
  state.entries
    .map((entry) => String(queuePlaylistPlace(state, entry.key)?.itemId ?? "-"))
    .join(" ");

describe("queuePlaylistPlace", () => {
  test("the playing song of a playlist is its playlist entry", () => {
    const state = startPlaylist("a b c", "a b c", 1);
    assert.deepEqual(queuePlaylistPlace(state, currentEntry(state)!.key), {
      playlistId: 7,
      itemId: 101,
    });
  });

  test("a song the playlist holds twice maps each queue entry to its own entry", () => {
    const state = startPlaylist("a b a", "a b a", 2);
    assert.equal(placesOf(state), "100 101 102");
    assert.equal(queuePlaylistPlace(state, currentEntry(state)!.key)?.itemId, 102);
  });

  test("entries the play leaves out (unavailable, missing) don't shift the others", () => {
    // Items: a, x (unavailable), b, a; the play holds a, b, a.
    const state = startPlaylist("a b a", "a x b a", 1);
    assert.equal(placesOf(state), "100 102 103");
  });

  test("songs the queue passes over don't shift the others", () => {
    const state = startPlaylist("a b c", "a b c", 0, (trackId) => trackId === "b");
    assert.equal(placesOf(state), "100 102");
  });

  test("shuffled, each entry keeps its own playlist entry", () => {
    const state = reduceQueue(
      EMPTY_QUEUE,
      {
        type: "play",
        trackIds: ["a", "b", "a", "c"],
        context: playlist,
        contextItems: itemsOf("a b a c"),
        shuffle: true,
      },
      () => 0.3,
    ).state;
    const byKey = new Map(
      state.entries.map((entry) => [entry.key, queuePlaylistPlace(state, entry.key)?.itemId]),
    );
    // Keys are handed out in the playlist's order, so key n is the playlist's nth item.
    assert.deepEqual(
      [...byKey].toSorted(([a], [b]) => Number(a) - Number(b)).map(([, itemId]) => itemId),
      [100, 101, 102, 103],
    );
  });

  test("Play Next, Add to Queue and Magic Queue's batches have no playlist entry", () => {
    const state = apply(
      startPlaylist("a b", "a b"),
      { type: "playNext", trackIds: ["a"] },
      { type: "addToQueue", trackIds: ["b"] },
      { type: "append", trackIds: ["a"] },
      { type: "playNow", trackIds: ["b"] },
    );
    const queued = state.entries.filter((entry) => Number(entry.key) > 2);
    assert.equal(queued.length, 4);
    for (const entry of queued) assert.equal(queuePlaylistPlace(state, entry.key), null);
  });

  test("a play from somewhere other than a playlist has no playlist entry", () => {
    const state = reduceQueue(EMPTY_QUEUE, {
      type: "play",
      trackIds: ["a", "b"],
      context: { kind: "album", id: "3" },
      contextItems: itemsOf("a b"),
    }).state;
    assert.equal(placesOf(state), "- -");
  });

  test("a playlist played without its items (its Timeline, a ranking) has no playlist entry", () => {
    const state = reduceQueue(EMPTY_QUEUE, {
      type: "play",
      trackIds: ["a", "b"],
      context: playlist,
    }).state;
    assert.equal(placesOf(state), "- -");
  });

  test("a song that doesn't match the playlist's items gets no entry, the rest still match", () => {
    const state = startPlaylist("a z b", "a b");
    assert.equal(placesOf(state), "100 - 101");
  });

  test("the entry keeps its playlist entry when it moves to History or settles into another id", () => {
    const state = apply(
      startPlaylist("a b c", "a b c"),
      { type: "next" },
      { type: "settled", trackId: "c", becomes: "yt:c" },
    );
    assert.equal(queuePlaylistPlace(state, queueHistory(state)[0]!.key)?.itemId, 100);
    assert.equal(queuePlaylistPlace(state, upNext(state)[0]!.key)?.itemId, 102);
  });

  test("Repeat All's next lap keeps each entry's playlist entry", () => {
    const state = apply(
      startPlaylist("a b", "a b", 1),
      { type: "setRepeat", mode: "all" },
      { type: "next" },
    );
    assert.equal(placesOf(state), "100 101");
  });

  test("a Magic Queue that keeps the playing song drops its playlist entry", () => {
    const state = apply(startPlaylist("a b", "a b"), {
      type: "play",
      trackIds: ["a", "c"],
      context: { kind: "magic", id: "s" },
      keepCurrentAndReplaceUpNext: { trackId: "a" },
    });
    assert.equal(queuePlaylistPlace(state, currentEntry(state)!.key), null);
  });

  test("an unknown key has no playlist entry", () => {
    assert.equal(queuePlaylistPlace(startPlaylist("a", "a"), "99"), null);
  });

  test("a saved queue keeps each entry's playlist entry", () => {
    const state = startPlaylist("a b", "a b");
    const restored = parseQueueState(JSON.parse(JSON.stringify(state)));
    assert.ok(restored !== null);
    assert.equal(placesOf(restored), "100 101");
  });

  test("a saved queue from before playlist entries still reads", () => {
    const restored = parseQueueState({
      context: playlist,
      entries: [{ key: "1", trackId: "a", contextIndex: 0 }],
      index: 0,
      shuffle: false,
      repeat: "off",
      nextKey: 2,
    });
    assert.ok(restored !== null);
    assert.equal(placesOf(restored), "-");
  });
});

describe("playlistQueueItems", () => {
  const track = (id: number) => ({ source: "library", track: { id } }) as const;
  const stream = (videoId: string) =>
    ({
      source: "stream",
      song: {
        videoId,
        title: videoId,
        artists: [],
        album: null,
        durationMs: null,
        artworkUrl: null,
        explicit: false,
      },
    }) as const;
  const unavailable = {
    source: "unavailable",
    song: {
      title: "x",
      artists: [],
      album: null,
      durationMs: null,
      artworkUrl: null,
      reason: "notFound",
    },
  } as const;
  // A playlist holding song 1 twice, a YT Music song and an unavailable song.
  const entries = [
    { ...track(1), itemId: 10 },
    { ...stream("v"), itemId: 11 },
    { ...unavailable, itemId: 12 },
    { ...track(1), itemId: 13 },
  ];

  /** Plays the playlist as its page does, from its [tapped] entry, with YT Music [ytMusic]. */
  const playFrom = (tapped: number, ytMusic: boolean): QueueState => {
    const play = playlistPlayback(entries, { ytMusic, startIndex: tapped })!;
    const trackIds =
      play.playback.kind === "mixed"
        ? play.playback.songs.map(queueSongTrackId)
        : play.playback.tracks.map((row) => String(row.id));
    return reduceQueue(EMPTY_QUEUE, {
      type: "play",
      trackIds,
      startIndex: play.startIndex,
      context: playlist,
      contextItems: playlistQueueItems(entries),
    }).state;
  };

  test("a tap names its full-list occurrence, even after edits or a stale render", () => {
    const copy = entries[3]!;
    for (const order of [
      entries,
      [...entries].reverse(),
      [copy, ...entries],
      entries.slice(0, 3),
    ]) {
      const places = new Map(order.map((entry, index) => [entry, index]));
      assert.deepEqual(playlistQueueStart(order, copy), {
        startIndex: places.get(copy),
        contextItems: playlistQueueItems(order),
      });
    }
  });

  test("names every entry that plays, by its queue id, and none that can't", () => {
    assert.deepEqual(playlistQueueItems(entries), [
      { trackId: "1", itemId: 10 },
      { trackId: "yt:v", itemId: 11 },
      { trackId: "1", itemId: 13 },
    ]);
  });

  test("the playing entry is the tapped one, with YT Music on or off", () => {
    for (const ytMusic of [true, false]) {
      const state = playFrom(3, ytMusic);
      assert.equal(queuePlaylistPlace(state, currentEntry(state)!.key)?.itemId, 13);
    }
    const streamed = playFrom(1, true);
    assert.equal(queuePlaylistPlace(streamed, currentEntry(streamed)!.key)?.itemId, 11);
  });
});

describe("queuePlaylistPlaces", () => {
  test("every entry's own playlist entry, in the order given", () => {
    const state = startPlaylist("a b a", "a b a");
    assert.deepEqual(queuePlaylistPlaces(state, ["3", "1"]), [
      { playlistId: 7, itemId: 102 },
      { playlistId: 7, itemId: 100 },
    ]);
  });

  test("null when any entry didn't come from the playlist, or none is given", () => {
    const state = apply(startPlaylist("a b", "a b"), { type: "addToQueue", trackIds: ["c"] });
    assert.equal(queuePlaylistPlaces(state, ["1", "3"]), null);
    assert.equal(queuePlaylistPlaces(state, []), null);
  });
});

describe("playlist entries removed while the playlist plays", () => {
  test("an entry whose playlist item was removed no longer plays one", () => {
    const state = apply(startPlaylist("a b c", "a b c", 1), {
      type: "playlistItemsRemoved",
      playlistId: 7,
      itemIds: [100, 101],
    });
    assert.equal(placesOf(state), "- - 102");
    assert.equal(queuePlaylistPlaces(state, ["1"]), null);
    assert.equal(show(state), "a [b] c");
  });

  test("Undo of the removal gives the entries their playlist items back", () => {
    const removed = apply(startPlaylist("a b c", "a b c", 1), {
      type: "playlistItemsRemoved",
      playlistId: 7,
      itemIds: [101],
    });
    const restored = apply(removed, {
      type: "playlistItemsRestored",
      playlistId: 7,
      itemIds: [101],
    });
    assert.equal(placesOf(restored), "100 101 102");
  });

  test("another playlist's items change nothing", () => {
    const state = startPlaylist("a b", "a b");
    const after = reduceQueue(state, {
      type: "playlistItemsRemoved",
      playlistId: 8,
      itemIds: [100],
    });
    assert.equal(after.state, state);
    assert.equal(after.playback, "keep");
  });

  test("a removed entry stays removed once the queue is saved and read back", () => {
    const state = apply(startPlaylist("a b", "a b"), {
      type: "playlistItemsRemoved",
      playlistId: 7,
      itemIds: [100],
    });
    const read = parseQueueState(JSON.parse(JSON.stringify(state)));
    assert.ok(read !== null);
    assert.equal(placesOf(read), "- 101");
  });
});

/** The queue's tracks in order, the current one in brackets. */
const show = (state: QueueState): string =>
  state.entries
    .map((entry, i) => (i === state.index ? `[${entry.trackId}]` : entry.trackId))
    .join(" ");
