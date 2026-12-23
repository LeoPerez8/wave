import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  EMPTY_QUEUE,
  currentEntry,
  parseQueueState,
  reduceQueue,
  seededRandom,
  upNext,
} from "./index.ts";
import type { QueueCommand, QueueState } from "./index.ts";

const ON: QueueCommand = { type: "setShuffle", on: true };
const OFF: QueueCommand = { type: "setShuffle", on: false };
const NEXT: QueueCommand = { type: "next" };

/** Runs [commands] with a random that always draws 0, so `1 2 3 4` shuffles to `2 3 4 1`. */
const apply = (state: QueueState, ...commands: QueueCommand[]): QueueState =>
  commands.reduce((now, command) => reduceQueue(now, command, () => 0).state, state);

const add = (...trackIds: string[]): QueueCommand => ({ type: "addToQueue", trackIds });
const playNext = (...trackIds: string[]): QueueCommand => ({ type: "playNext", trackIds });
const keyOf = (state: QueueState, trackId: string): string =>
  state.entries.find((entry) => entry.trackId === trackId)!.key;
const toTop = (state: QueueState, trackId: string): QueueCommand => ({
  type: "move",
  key: keyOf(state, trackId),
  after: null,
  before: upNext(state)[0]!.key,
});

/** Track ids in play order, the current one in brackets. */
const show = (state: QueueState): string =>
  state.entries.map((e, i) => (i === state.index ? `[${e.trackId}]` : e.trackId)).join(" ");
const ahead = (state: QueueState): string =>
  upNext(state)
    .map((entry) => entry.trackId)
    .join(" ");

/** An album `a b c` on its first song, with 5, 6 and 7 lined up. */
const album = apply(
  EMPTY_QUEUE,
  { type: "play", trackIds: ["a", "b", "c"], startIndex: 0, context: { kind: "album", id: "1" } },
  add("5", "6", "7"),
);
/** A queue made only with Add to Queue, on its first song. */
const loose = apply(EMPTY_QUEUE, add("1"), add("2"), add("3"), add("4"), add("5"), add("6"));

describe("shuffle off gives lined-up songs their order back", () => {
  test("right after the current song, before the context's", () => {
    const shuffled = apply(album, ON);
    assert.notEqual(ahead(shuffled), ahead(album));
    assert.equal(show(apply(shuffled, OFF)), "[a] 5 6 7 b c");
  });

  test("in a queue made only with Add to Queue", () => {
    assert.equal(show(apply(loose, ON, OFF)), "[1] 2 3 4 5 6");
  });

  test("as Play Next and a move had left them, not as they were added", () => {
    const edited = apply(loose, playNext("x", "y"), toTop(loose, "5"));
    assert.equal(ahead(apply(edited, toTop(edited, "5"))), "5 x y 2 3 4 6");
    assert.equal(ahead(apply(edited, toTop(edited, "5"), ON, OFF)), "5 x y 2 3 4 6");
  });

  test("the songs still to play, once some played shuffled", () => {
    const playing = apply(loose, ON, NEXT, NEXT);
    const played = playing.entries.slice(0, playing.index + 1).map((entry) => entry.trackId);
    const left = ["1", "2", "3", "4", "5", "6"].filter((id) => !played.includes(id));
    assert.equal(ahead(apply(playing, OFF)), left.join(" "));
  });

  test("after picking another shuffle, and after shuffling twice", () => {
    assert.equal(ahead(apply(loose, ON, { type: "reshuffle" }, OFF)), "2 3 4 5 6");
    assert.equal(ahead(apply(loose, ON, NEXT, OFF, ON, OFF)), ahead(apply(loose, ON, NEXT, OFF)));
  });

  test("as they stood when Previous brought a played one back", () => {
    const back = apply(loose, ON, NEXT, OFF, { type: "previous", positionMs: 0 });
    assert.equal(ahead(apply(back, ON, OFF)), ahead(back));
  });
});

describe("edits while shuffle is on", () => {
  test("Play Next songs come first and Add to Queue songs last once it's off", () => {
    const edited = apply(album, ON, add("8", "9"), playNext("p", "q"), playNext("n"), add("10"));
    assert.equal(ahead(apply(edited, OFF)), "n p q 5 6 7 8 9 10 b c");
  });

  test("a moved song goes back to its place, and a removed one leaves the rest in order", () => {
    const shuffled = apply(album, ON);
    const moved = apply(shuffled, toTop(shuffled, "7"));
    assert.equal(ahead(apply(moved, OFF)), "5 6 7 b c");
    const removed = apply(moved, { type: "remove", key: keyOf(moved, "6") });
    assert.equal(ahead(apply(removed, OFF)), "5 7 b c");
  });

  test("More from this artist keeps its taps in order, ahead of the songs lined up", () => {
    const ranking = ["r1", "r2", "r3", "r4", "r5", "r6"];
    const more: QueueCommand = { type: "moreFromArtist", ranking };
    assert.equal(ahead(apply(album, more, more)), "r1 r2 r3 r4 r5 r6 5 6 7 b c");
    assert.equal(ahead(apply(album, ON, more, more, OFF)), "r1 r2 r3 r4 r5 r6 5 6 7 b c");
  });
});

describe("Repeat All's next lap of a queue made only of lined-up songs", () => {
  const repeating = apply(loose, { type: "setRepeat", mode: "all" });
  const lap = (state: QueueState): QueueState => {
    let now = state;
    while (upNext(now).length > 0) now = apply(now, NEXT);
    return apply(now, NEXT);
  };

  test("takes the order they had, though some played shuffled", () => {
    assert.equal(show(lap(apply(repeating, ON, NEXT, NEXT, OFF))), "[1] 2 3 4 5 6");
    assert.equal(show(lap(apply(repeating, ON, NEXT, NEXT, OFF, ON, OFF))), "[1] 2 3 4 5 6");
  });

  test("keeps the order through a shuffled lap", () => {
    const second = lap(apply(repeating, ON));
    const playing = currentEntry(second)!.trackId;
    const rest = ["1", "2", "3", "4", "5", "6"].filter((id) => id !== playing);
    assert.equal(ahead(apply(second, OFF)), rest.join(" "));
  });

  test("keeps what was moved and added after shuffle went off", () => {
    const off = apply(repeating, ON, OFF);
    const edited = apply(off, toTop(off, "6"), playNext("x"), add("7"));
    assert.equal(ahead(edited), "x 6 2 3 4 5 7");
    assert.equal(show(lap(edited)), "[1] x 6 2 3 4 5 7");
  });

  test("never shuffled, it plays as it stands", () => {
    const edited = apply(repeating, toTop(repeating, "6"), playNext("x"));
    assert.equal(show(lap(edited)), "[1] x 6 2 3 4 5");
  });
});

describe("Undo on a cleared Up Next", () => {
  const clear: QueueCommand = { type: "clearUpNext" };
  const undo = (before: QueueState): QueueCommand => ({ type: "undoClearUpNext", before });

  test("keeps the order, songs lined up since after it", () => {
    const before = apply(album, ON);
    const back = apply(before, clear, add("8"), playNext("9"), undo(before));
    assert.equal(ahead(apply(back, OFF)), "5 6 7 9 8 b c");
    assert.equal(ahead(apply(back, add("10"), OFF)), "5 6 7 9 8 10 b c");
  });

  test("follows shuffle as it is now, when it was toggled since", () => {
    const shuffled = apply(album, ON);
    assert.equal(ahead(apply(shuffled, clear, OFF, undo(shuffled))), "5 6 7 b c");
    assert.equal(ahead(apply(album, clear, ON, undo(album), OFF)), "5 6 7 b c");
  });
});

describe("Undo on a removal", () => {
  const remove = (state: QueueState, ...trackIds: string[]): QueueCommand => ({
    type: "removeEntries",
    keys: trackIds.map((trackId) => keyOf(state, trackId)),
  });
  const undo = (before: QueueState, ...trackIds: string[]): QueueCommand => ({
    type: "undoRemoveEntries",
    keys: trackIds.map((trackId) => keyOf(before, trackId)),
    before,
  });

  test("keeps the order when shuffle turned on since", () => {
    const back = apply(album, remove(album, "7"), ON, undo(album, "7"));
    assert.equal(ahead(apply(back, OFF)), "5 6 7 b c");
  });

  test("puts a lined-up song back among its own when shuffle turned off since", () => {
    const shuffled = apply(album, ON);
    for (const id of ["5", "6", "7"]) {
      const back = apply(shuffled, remove(shuffled, id), OFF, undo(shuffled, id));
      assert.equal(show(back), "[a] 5 6 7 b c", id);
      assert.equal(ahead(apply(back, ON, OFF)), "5 6 7 b c", id);
    }
  });

  test("puts it back in Up Next though songs played since", () => {
    const shuffled = apply(loose, ON);
    const last = upNext(shuffled).at(-1)!.trackId;
    const back = apply(shuffled, remove(shuffled, last), NEXT, OFF, undo(shuffled, last));
    const playing = currentEntry(back)!.trackId;
    const rest = ["2", "3", "4", "5", "6"].filter((id) => id !== playing);
    assert.equal(ahead(back), rest.join(" "));
  });

  test("keeps the places of songs lined up and moved since", () => {
    const shuffled = apply(album, ON);
    const back = apply(shuffled, remove(shuffled, "6"), playNext("n"), add("8"));
    assert.equal(ahead(apply(back, undo(shuffled, "6"), OFF)), "n 5 6 7 8 b c");
    const off = apply(shuffled, remove(shuffled, "6"), OFF);
    const moved = apply(off, toTop(off, "7"), undo(shuffled, "6"));
    assert.equal(ahead(moved), ahead(apply(moved, ON, OFF)));
  });

  // One run again: QUEUE_SEED=<seed>.
  test("whatever is removed and undone, and however shuffle turns, the order is the same", () => {
    const only = process.env["QUEUE_SEED"];
    const seeds = only ? [Number(only)] : Array.from({ length: 500 }, (_, i) => i + 1);
    for (const seed of seeds) {
      const random = seededRandom(`${seed}`);
      const run = (state: QueueState, command: QueueCommand): QueueState =>
        reduceQueue(state, command, random).state;
      let state = album;
      const undos: QueueCommand[] = [];
      const done: string[] = [];
      const undoOne = (): void => {
        const command = undos.pop();
        if (command !== undefined) state = run(state, command);
      };
      for (let step = 0; step < 12; step++) {
        const kind = Math.floor(random() * 3);
        done.push(["shuffle", "remove", "undo"][kind]!);
        const coming = upNext(state);
        if (kind === 0) state = run(state, { type: "setShuffle", on: !state.shuffle });
        else if (kind === 1 && coming.length > 0) {
          const { trackId } = coming[Math.floor(random() * coming.length)]!;
          undos.push(undo(state, trackId));
          state = run(state, remove(state, trackId));
        } else undoOne();
      }
      while (undos.length > 0) undoOne();
      state = run(run(state, ON), OFF);
      assert.equal(show(state), "[a] 5 6 7 b c", `seed ${seed}: ${done.join(", ")}`);
    }
  });
});

describe("save and restore", () => {
  const restored = (state: QueueState): QueueState => {
    const read = parseQueueState(JSON.parse(JSON.stringify(state)));
    assert.ok(read);
    return read;
  };

  test("a shuffled queue restored keeps the order, a guest's request included", () => {
    const party: QueueCommand = { type: "addToQueue", trackIds: ["g"], party: true };
    const before = apply(album, party, ON);
    assert.deepEqual(restored(before), before);
    assert.equal(ahead(apply(restored(before), OFF)), "5 6 7 g b c");
  });

  test("a queue an older version saved shuffled restores, its lined-up songs as they stand", () => {
    const shuffled = apply(album, ON);
    const old = restored({
      ...shuffled,
      entries: shuffled.entries.map(({ key, trackId, contextIndex }) => ({
        key,
        trackId,
        contextIndex,
      })),
    });
    const standing = upNext(old)
      .filter((entry) => entry.contextIndex === null)
      .map((entry) => entry.trackId);
    assert.equal(ahead(apply(old, OFF)), [...standing, "b", "c"].join(" "));
    assert.equal(
      ahead(apply(old, add("8"), playNext("9"), OFF)),
      ["9", ...standing, "8", "b", "c"].join(" "),
    );
  });
});
