/** The queue with YT Music off (#2743): streamed songs stay in it and are passed over. */
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  EMPTY_QUEUE,
  keptQueue,
  movedToFollowing,
  playerQueueWindow,
  playerRepeatMode,
  reduceQueue,
  shufflesQueue,
  unsearchedTrackId,
  type QueueCommand,
  type QueueState,
} from "./index.ts";

/** Songs by one letter each: lower case is a Library song, upper case a streamed one, `?` one not searched yet. */
const idOf = (name: string): string => {
  if (name === "?") {
    const [title, artists] = ["Wanted", ["Someone"]];
    return unsearchedTrackId({ title, artists, album: null, durationMs: 1000, artworkUrl: null });
  }
  return name === name.toLowerCase() ? String(name.charCodeAt(0)) : `yt:${name.repeat(11)}`;
};
const nameOf = (trackId: string): string => {
  const names = [..."abcdefghijklmnopqrstuvwxyz"].flatMap((name) => [name, name.toUpperCase()]);
  return names.find((name) => idOf(name) === trackId) ?? "?";
};
const queueOf = (names: string, at = 0, change: Partial<QueueState> = {}): QueueState => ({
  ...reduceQueue(EMPTY_QUEUE, {
    type: "play",
    trackIds: [...names].map(idOf),
    startIndex: at,
    context: { kind: "playlist", id: "1" },
  }).state,
  ...change,
});
const show = ({ entries, index }: QueueState): string =>
  entries
    .map(({ trackId }, i) => (i === index ? `[${nameOf(trackId)}]` : nameOf(trackId)))
    .join("");
const keyOf = (state: QueueState, name: string): string =>
  state.entries.find(({ trackId }) => trackId === idOf(name))!.key;

const next: QueueCommand = { type: "next", streamsOff: true };
const previous: QueueCommand = { type: "previous", positionMs: 0, streamsOff: true };
const after = (state: QueueState, command: QueueCommand): string => {
  const { state: to, playback } = reduceQueue(state, command);
  return `${show(to)} ${playback}`;
};

/** The songs the player holds, the playing one in brackets. */
const held = (state: QueueState): string => {
  const list = playerQueueWindow(state, true)!;
  const names = new Map(state.entries.map(({ key, trackId }) => [key, nameOf(trackId)]));
  return list.keys
    .map((key, i) => (i === list.index ? `[${names.get(key)}]` : names.get(key)))
    .join("");
};

describe("Next and Previous with YT Music off", () => {
  test("go to the nearest song that can play, the ones between staying in the queue", () => {
    assert.equal(after(queueOf("aBC?de"), next), "aBC?[d]e keep");
    assert.equal(after(queueOf("aBC?de", 4), previous), "[a]BC?de keep");
  });

  test("with none ahead, Next goes to the streamed song, which says why it doesn't play", () => {
    assert.equal(after(queueOf("aBC"), next), "a[B]C keep");
    assert.equal(after(queueOf("ab", 1), next), "a[b] stop");
  });

  test("with none before, Previous starts the song over", () => {
    assert.equal(after(queueOf("ABc", 2), previous), "AB[c] restart");
  });

  test("Repeat All goes round to one that can play", () => {
    const all = { repeat: "all" } as const;
    assert.equal(after(queueOf("AbcD", 2, all), next), "A[b]cD keep");
    assert.equal(after(queueOf("AbcD", 1, all), previous), "Ab[c]D keep");
    assert.equal(after(queueOf("AbC", 1, all), next), "A[b]C restart");
    assert.equal(after(queueOf("AB", 1, all), next), "[A]B keep");
  });

  test("a shuffled lap that starts early is a shuffle, and opens on a song that can play", () => {
    const state = queueOf("abCD", 1, { repeat: "all", shuffle: true });
    assert.equal(shufflesQueue(state, next), true);
    assert.equal(shufflesQueue(state, { type: "next" }), false);
    for (let i = 0; i < 20; i++) {
      const { state: to } = reduceQueue(state, next);
      assert.match(nameOf(to.entries[to.index]!.trackId), /[ab]/);
      assert.equal(to.entries.length, 4);
    }
  });

  test("streamed songs play in their turn with it on", () => {
    assert.equal(after(queueOf("aBc"), { type: "next" }), "a[B]c keep");
  });
});

describe("the player's list with YT Music off", () => {
  test("holds the songs that can play and the one it's on", () => {
    assert.equal(held(queueOf("AbC?dE", 1)), "[b]d");
    assert.equal(held(queueOf("abCd", 2)), "ab[C]d");
  });

  test("ends on a streamed song when none after it can play, so playback stops saying why", () => {
    assert.equal(held(queueOf("ab?CD", 1)), "a[b]C");
    assert.equal(held(queueOf("ABC", 1, { repeat: "all" })), "[B]C");
  });

  test("goes round with Repeat All rather than stop on one", () => {
    assert.equal(held(queueOf("abCD", 1, { repeat: "all" })), "a[b]");
    assert.equal(held(queueOf("bCD", 0, { repeat: "all" })), "[b]");
  });

  test("reaches songs far past the streamed ones, repeating by itself once they fit", () => {
    const state = queueOf(`a${"B".repeat(150)}c`, 0, { repeat: "all" });
    assert.equal(held(state), "[a]c");
    assert.equal(playerRepeatMode(state, true), "all");
    assert.equal(playerRepeatMode(state), "off");
  });

  test("is picked back up after JS restarts, wherever the player got to", () => {
    const state = queueOf("aBCd");
    const keys = playerQueueWindow(state, true)!.keys;
    assert.equal(keptQueue(state, keys, true), state);
    assert.equal(keptQueue(state, keys), null);
    assert.equal(keptQueue(state, ["other"], true), null);
    assert.equal(keptQueue(state, [], true), null);
  });
});

describe("following the player with YT Music off", () => {
  const moved = (state: QueueState, name: string): QueueCommand => ({
    type: "playerMoved",
    key: keyOf(state, name),
    streamsOff: true,
  });

  test("on past the streamed songs, and round to the lap's first that can play", () => {
    const state = queueOf("aBcD");
    assert.equal(show(reduceQueue(state, moved(state, "c")).state), "aB[c]D");
    const last = queueOf("AbcD", 2, { repeat: "all" });
    assert.equal(show(reduceQueue(last, moved(last, "b")).state), "A[b]cD");
    const shuffled = { ...last, shuffle: true };
    assert.equal(shufflesQueue(shuffled, moved(shuffled, "b")), true);
    assert.equal(show(reduceQueue(shuffled, moved(shuffled, "b")).state).slice(0, 3), "[b]");
  });

  test("Next past them is still Next", () => {
    const state = queueOf("aBCde");
    const from = keyOf(state, "a");
    assert.equal(movedToFollowing(state, from, keyOf(state, "d"), true), true);
    assert.equal(movedToFollowing(state, from, keyOf(state, "d")), false);
    assert.equal(movedToFollowing(state, from, keyOf(state, "e"), true), false);
    assert.equal(movedToFollowing(state, keyOf(state, "d"), from, true), false);
  });
});
