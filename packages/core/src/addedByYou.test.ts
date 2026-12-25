import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  EMPTY_QUEUE,
  addedByYou,
  currentEntry,
  parseQueueState,
  reduceQueue,
  upNext,
  upNextMove,
  withPendingMoves,
} from "./index.ts";
import type { QueueCommand, QueueState } from "./index.ts";

// "Added by you": the songs lined up by hand at the start of Up Next (#2804). Letters are the
// context's songs and numbers the ones lined up; "|" ends the section.

const run = (state: QueueState, ...commands: QueueCommand[]): QueueState =>
  commands.reduce((current, command) => reduceQueue(current, command, () => 0).state, state);

const start = (trackIds: string): QueueState =>
  run(EMPTY_QUEUE, {
    type: "play",
    trackIds: trackIds.split(" "),
    context: { kind: "playlist", id: "7" },
  });

const add = (...trackIds: string[]): QueueCommand => ({ type: "addToQueue", trackIds });
const guest = (trackId: string): QueueCommand => ({
  type: "addToQueue",
  trackIds: [trackId],
  party: true,
});

/** The section's 1, a guest's request, then a lined-up song further down. */
const requestBetween = (): QueueState => {
  const lined = run(start("a b"), add("1", "2"));
  const after = lined.entries[1]!.key;
  return run(lined, {
    type: "addToQueue",
    trackIds: ["p"],
    party: true,
    at: { after, before: null },
  });
};

const show = (state: QueueState): string => {
  const ids = upNext(state).map((entry) => entry.trackId);
  const added = addedByYou(state);
  assert.deepEqual(upNext(state).slice(0, added.length), added, "the section is Up Next's start");
  return [...ids.slice(0, added.length), "|", ...ids.slice(added.length)].join(" ");
};

const keyOf = (state: QueueState, trackId: string): string =>
  state.entries.find((entry) => entry.trackId === trackId)!.key;

/** Drops [trackId] at [to] in Up Next, below the second heading when [below]. */
const drop = (state: QueueState, trackId: string, to: number, below?: boolean): QueueState =>
  run(state, { type: "move", ...upNextMove(state, keyOf(state, trackId), to, below) });

describe("the section", () => {
  test("holds the songs lined up by hand at the start of Up Next", () => {
    assert.equal(show(start("a b c")), "| b c");
    assert.equal(show(run(start("a b c"), add("1", "2"))), "1 2 | b c");
    assert.equal(show(run(start("a"), add("1"))), "1 |");
    assert.equal(show(EMPTY_QUEUE), "|");
  });

  test("a guest's request doesn't count in it, and ends it", () => {
    assert.equal(show(run(start("a b"), guest("p"))), "| p b");
    assert.equal(show(requestBetween()), "1 | p 2 b");
  });

  test("goes a song at a time as they play", () => {
    assert.equal(show(run(start("a b"), add("1", "2"), { type: "next" })), "2 | b");
  });
});

describe("clearing", () => {
  const before = run(start("a b c"), add("1", "2"), { type: "setRepeat", mode: "all" });

  test("the second heading's Clear keeps the section, and fills Up Next no more", () => {
    const cleared = run(before, { type: "clearUpNext" });
    assert.equal(show(cleared), "1 2 |");
    assert.equal(cleared.repeat, "off");
    assert.equal(cleared.upNextCleared, true);
    assert.equal(run(cleared, { type: "clearUpNext" }), cleared);
  });

  test("its Undo restores the order, once the section's songs played or went too", () => {
    const undo: QueueCommand = { type: "undoClearUpNext", before };
    const cleared = run(before, { type: "clearUpNext" });
    const undone = run(cleared, undo);
    assert.deepEqual(undone.entries, before.entries);
    assert.equal(undone.repeat, "all");
    assert.equal(undone.upNextCleared, undefined);
    assert.equal(show(run(cleared, { type: "next" }, undo)), "2 | b c");
    assert.equal(show(run(cleared, { type: "next" }, { type: "next" }, undo)), "| b c");
    const removed = run(cleared, { type: "removeEntries", keys: [keyOf(cleared, "1")] }, undo);
    assert.equal(show(removed), "2 | b c", "a song taken out since stays out");
  });

  test("its Undo leaves the section as it stands, with the songs lined up since", () => {
    const undo: QueueCommand = { type: "undoClearUpNext", before };
    const cleared = run(before, { type: "clearUpNext" });
    assert.equal(show(run(drop(cleared, "2", 0), undo)), "2 1 | b c");
    assert.equal(show(run(cleared, add("3"), undo)), "1 2 3 | b c");
    const alone = run(start("a b c"), add("1"));
    const again = run(alone, { type: "clearUpNext" }, add("2"), {
      type: "undoClearUpNext",
      before: alone,
    });
    assert.equal(show(again), "1 2 | b c");
  });

  test("its Undo puts songs back in order when shuffle was turned off since", () => {
    // Shuffled, 1 comes later than b; the section is 2 alone.
    const shuffled = { ...run(before, { type: "setShuffle", on: true }) };
    const by = (id: string) => shuffled.entries.find((entry) => entry.trackId === id)!;
    const mixed: QueueState = { ...shuffled, entries: ["a", "2", "b", "1", "c"].map(by) };
    assert.equal(show(mixed), "2 | b 1 c");
    const off = run(mixed, { type: "clearUpNext" }, { type: "setShuffle", on: false });
    assert.equal(show(off), "2 |");
    assert.equal(show(run(off, { type: "undoClearUpNext", before: mixed })), "1 2 | b c");
  });

  test("the section's Clear removes its songs, and Undo restores the order", () => {
    const keys = addedByYou(before).map((entry) => entry.key);
    const cleared = run(before, { type: "removeEntries", keys });
    assert.equal(show(cleared), "| b c");
    assert.equal(cleared.repeat, "all");
    assert.deepEqual(
      run(cleared, { type: "undoRemoveEntries", keys, before }).entries,
      before.entries,
    );
    const since = run(cleared, add("3"), { type: "undoRemoveEntries", keys, before });
    assert.equal(show(since), "1 2 3 | b c", "a song lined up since stays in it");
  });
});

describe("undoing a removal", () => {
  /** Removes [trackId] from [before], runs [since], then undoes the removal. */
  const undone = (before: QueueState, trackId: string, ...since: QueueCommand[]): QueueState => {
    const keys = [keyOf(before, trackId)];
    return run(before, { type: "removeEntries", keys }, ...since, {
      type: "undoRemoveEntries",
      keys,
      before,
    });
  };

  test("leaves the songs lined up since in the section", () => {
    assert.equal(show(undone(run(start("a b c"), add("1")), "b", add("2"))), "1 2 | b c");
    assert.equal(show(undone(start("a b c d e"), "b", add("1"))), "1 | b c d e");
  });

  test("restores the order around a guest's request", () => {
    const queue = requestBetween();
    assert.equal(show(queue), "1 | p 2 b");
    assert.equal(show(undone(queue, "p")), "1 | p 2 b");
    assert.equal(show(undone(queue, "p", add("3"))), "1 3 | p 2 b");
  });
});

describe("where a song lined up lands", () => {
  test("Add to Queue's after the last one lined up, a guest's request or a song further down included", () => {
    const lined = run(start("a b c"), add("1", "2"));
    // The release before the section let a drag leave a lined-up song among the context's.
    const [a, one, two, b, c] = lined.entries;
    const saved: QueueState = { ...lined, entries: [a!, one!, b!, two!, c!] };
    assert.equal(show(saved), "1 | b 2 c");
    assert.equal(show(run(saved, add("3"))), "1 | b 2 3 c");
    const asked = run(start("a b"), add("1"), guest("p"));
    assert.equal(show(run(asked, add("3"))), "1 | p 3 b");
    assert.equal(show(run(start("a b"), guest("p"), add("3"))), "| p 3 b");
  });

  test("a guest's request lands after everything lined up, a song dragged in included", () => {
    assert.equal(show(run(start("a b"), add("1"), guest("p"), guest("q"))), "1 | p q b");
    const joined = drop(run(start("a b c"), add("1", "2")), "c", 1);
    const last = drop(joined, "2", 0);
    assert.equal(show(last), "2 1 c | b");
    assert.equal(show(run(last, guest("p"))), "2 1 c | p b");
  });

  test("More from this artist's too, past none taken out of it", () => {
    const more: QueueCommand = { type: "moreFromArtist", ranking: ["1", "5", "6"] };
    const queue = run(start("a b c"), add("1"));
    assert.equal(show(run(queue, more)), "1 5 6 | b c");
    assert.equal(show(run(drop(queue, "1", 0, true), more)), "5 6 | 1 b c");
  });

  test("once shuffle is off again, whatever brought back a song taken out", () => {
    const on: QueueCommand = { type: "setShuffle", on: true };
    const off: QueueCommand = { type: "setShuffle", on: false };
    const out = drop(run(start("a b c"), add("1", "2")), "1", 1, true);
    assert.equal(show(out), "2 | 1 b c");
    const cleared = run(out, { type: "clearUpNext" }, on, { type: "undoClearUpNext", before: out });
    assert.equal(show(run(cleared, add("3"), off)), "2 1 3 | b c");
    const back: QueueCommand = { type: "previous", positionMs: 0 };
    const played = run(out, { type: "next" }, { type: "next" }, on, back, back);
    assert.equal(show(run(played, add("3"), off)), "2 1 3 | b c");
    const keys = [keyOf(out, "1")];
    const removed = run(out, { type: "removeEntries", keys }, on, {
      type: "undoRemoveEntries",
      keys,
      before: out,
    });
    assert.equal(show(run(removed, add("3"), off)), "2 1 3 | b c");
  });
});

describe("a drop with shuffle off", () => {
  const queue = run(start("a b c d"), add("1", "2"));

  test("above or between the section's songs joins it, still the context's song", () => {
    assert.equal(show(drop(queue, "c", 0)), "c 1 2 | b d");
    const between = drop(queue, "c", 1);
    assert.equal(show(between), "1 c 2 | b d");
    const joined = between.entries.find((entry) => entry.trackId === "c")!;
    assert.equal(joined.contextIndex, 2);
    assert.deepEqual(drop(between, "c", 3).entries, queue.entries, "and leaves it whole");
  });

  test("a playlist's song in the section keeps its item, and its place on the next lap", () => {
    const playlist = run(
      EMPTY_QUEUE,
      {
        type: "play",
        trackIds: ["a", "b", "c"],
        context: { kind: "playlist", id: "7" },
        contextItems: ["a", "b", "c"].map((trackId, at) => ({ trackId, itemId: 70 + at })),
      },
      add("1"),
      { type: "setRepeat", mode: "all" },
    );
    const joined = drop(playlist, "c", 0);
    assert.equal(show(joined), "c 1 | b");
    assert.equal(joined.entries[1]!.itemId, 72);
    const next: QueueCommand = { type: "next" };
    const lap = run(joined, next, next, next, next);
    assert.equal(show(lap), "| b c");
    assert.equal(currentEntry(lap)?.trackId, "a");
    // The lap starts over: the song was dragged in for the last one alone.
    assert.deepEqual(
      lap.entries.map((entry) => entry.contextIndex),
      [0, 1, 2],
    );
    assert.equal(show(run(lap, { type: "previous", positionMs: 0 }, next)), "| b c");
  });

  test("the section's Clear takes a song dragged in, and the other's keeps it", () => {
    const joined = drop(queue, "c", 0);
    const keys = addedByYou(joined).map((entry) => entry.key);
    assert.equal(show(run(joined, { type: "removeEntries", keys })), "| b d");
    const cleared = run(joined, { type: "clearUpNext" });
    assert.equal(show(cleared), "c 1 2 |");
    const undone = run(cleared, { type: "undoClearUpNext", before: joined });
    assert.deepEqual(undone.entries, joined.entries);
  });

  test("after the section's last song stays the context's", () => {
    assert.equal(show(drop(queue, "c", 2)), "1 2 | c b d");
    assert.equal(drop(queue, "c", 2).entries[3]!.contextIndex, 2);
  });

  test("below the second heading takes a song out of the section, right under it too", () => {
    assert.equal(show(drop(queue, "1", 2)), "2 | b 1 c d");
    assert.equal(show(drop(queue, "1", 1)), "2 1 | b c d", "still above the heading");
    assert.equal(show(drop(queue, "1", 1, true)), "2 | 1 b c d");
    assert.equal(show(drop(queue, "2", 1, true)), "1 | 2 b c d", "with no change of place");
    assert.equal(show(drop(run(start("a b"), add("1")), "1", 0, true)), "| 1 b");
  });

  test("a song taken out joins again when dropped inside or at the top", () => {
    const out = drop(queue, "1", 1, true);
    assert.equal(show(drop(out, "1", 0)), "1 2 | b c d");
    const alone = drop(run(start("a b"), add("1")), "1", 1);
    assert.equal(show(alone), "| b 1");
    assert.equal(show(drop(alone, "1", 0)), "1 | b");
  });

  test("a lined-up song from after the section stays out right under the heading", () => {
    const mixed = requestBetween();
    assert.equal(show(drop(mixed, "2", 1)), "1 | 2 p b");
  });

  test("a guest's request joins when dropped inside, still the guest's", () => {
    const joined = drop(run(start("a b"), add("1"), guest("p")), "p", 0);
    assert.equal(show(joined), "p 1 | b");
    assert.equal(joined.entries[1]!.party, true);
  });

  test("Add to Queue goes after the section, past no song taken out of it", () => {
    assert.equal(show(run(drop(queue, "2", 1, true), add("3"))), "1 3 | 2 b c d");
  });

  test("reads the same after a restore, and applied twice", () => {
    for (const state of [drop(queue, "2", 1, true), drop(queue, "c", 0)])
      assert.deepEqual(parseQueueState(JSON.parse(JSON.stringify(state))), state);
    const guests = drop(run(start("a b"), add("1"), guest("p")), "p", 0);
    assert.deepEqual(parseQueueState(JSON.parse(JSON.stringify(guests))), guests);
    const move = upNextMove(queue, keyOf(queue, "2"), 1, true);
    const moved = run(queue, { type: "move", ...move });
    assert.equal(withPendingMoves(moved, [move]), moved);
  });

  test("shuffle, turned on and off, brings the lined-up songs together again", () => {
    const out = drop(queue, "1", 1, true);
    const back = run(out, { type: "setShuffle", on: true }, { type: "setShuffle", on: false });
    assert.equal(show(back), "2 1 | b c d");
    const joined = drop(queue, "c", 0);
    const context = run(
      joined,
      { type: "setShuffle", on: true },
      { type: "setShuffle", on: false },
    );
    assert.equal(show(context), "1 2 | b c d", "the context's song goes back to its place");
  });
});

test("with shuffle on, a drop only changes the order", () => {
  const shuffled = run(start("a b c"), add("1", "2"), { type: "setShuffle", on: true });
  const by = (id: string) => shuffled.entries.find((entry) => entry.trackId === id)!;
  const queue: QueueState = { ...shuffled, entries: ["a", "1", "2", "b", "c"].map(by) };
  assert.equal(show(drop(queue, "c", 1)), "1 | c 2 b");
  assert.equal(show(drop(queue, "2", 1, true)), "1 2 | b c");
  assert.equal(
    show(run(drop(queue, "c", 0), { type: "setShuffle", on: false })),
    "1 2 | b c",
    "shuffle off gives the context its song back",
  );
});
