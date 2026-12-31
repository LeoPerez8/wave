import assert from "node:assert/strict";
import { test } from "node:test";

import { leftToWalk, planRowWalk } from "./rowWalk.ts";

const sight = { top: 100, height: 400, rowHeight: 50 };
const plan = (before: string, after: string, over: Partial<typeof sight> = {}) =>
  planRowWalk({
    before: [...before],
    after: [...after],
    keyOf: (key) => key,
    isSong: (key) => key !== "-",
    sight: { ...sight, ...over },
  });
const froms = (walk: ReturnType<typeof plan>) =>
  Object.fromEntries([...walk.moves].map(([key, { from }]) => [key, from]));

test("in a short list every row walks from its old place, and one that keeps it stands still", () => {
  const walk = plan("abcd", "dbac");
  assert.deepEqual(froms(walk), { d: 150, a: -100, c: -50 });
  assert.deepEqual(walk.leaving, []);
});

test("with most rows still in sight, the others cross the bottom edge", () => {
  // Six places are in sight.
  const walk = plan("abcdefgh", "ghabcdef");
  assert.deepEqual(froms(walk), { g: 300, h: 300, a: -100, b: -100, c: -100, d: -100 });
  assert.deepEqual(walk.leaving, [
    { key: "e", top: 300, by: 100 },
    { key: "f", top: 350, by: 100 },
  ]);
});

test("with too few to follow, the old rows go down and the new ones come from above, clear of the head", () => {
  const walk = plan("abcdefuvwxyz", "zyxwvuabcdef");
  assert.ok([...walk.moves.values()].every(({ from }) => from === -300));
  assert.deepEqual(
    walk.leaving.map(({ by }) => by),
    [300, 300, 300, 300, 300, 300],
  );
  const shows = [...walk.moves.values()].map((move) => move.shows!);
  for (const [from, to] of shows) assert.ok(from >= 0 && from < to && to <= 1);
  // The lowest leads, as the rows come down together.
  assert.ok(shows.at(-1)![1] < shows[0]![1]);
  const scrolled = plan("abcdefuvwxyz".repeat(3), "zyxwvu".repeat(6), { top: -500 });
  assert.ok([...scrolled.moves.values()].every((move) => move.shows === undefined));
});

test("suggestions after the songs stay out of it, and headings among them make the rows fade", () => {
  assert.deepEqual(froms(plan("abc-", "cba-")), { c: 100, a: -100 });
  const walk = plan("abc", "-c-ba");
  assert.deepEqual(walk.leaving, []);
  assert.ok([...walk.moves.values()].every(({ from, shows }) => from === 0 && shows));
});

test("another order halfway goes on from where each row is", () => {
  const first = plan("abcd", "dbac");
  assert.equal(leftToWalk(first, "d", 0), 150);
  assert.equal(leftToWalk(first, "d", 0.5), 75);
  assert.equal(leftToWalk(first, "d", 2), 0);
  assert.equal(leftToWalk(null, "d", 0), 0);
  const back = planRowWalk({
    before: [..."dbac"],
    after: [..."abcd"],
    keyOf: (key) => key,
    isSong: () => true,
    sight,
    away: (key) => leftToWalk(first, key, 0.5),
  });
  // Halfway between the first place and the last.
  assert.equal(back.moves.get("d")!.from, -75);
});

test("the work is the same for a screenful of a short list and of a very long one", () => {
  const work = (length: number) => {
    let reads = 0;
    const counted = (rows: number[]) =>
      new Proxy(rows, {
        get: (target, key, receiver) => {
          if (typeof key === "string" && /^\d+$/.test(key)) reads++;
          return Reflect.get(target, key, receiver);
        },
      });
    const rows = Array.from({ length }, (_, at) => at);
    const walk = planRowWalk({
      before: counted(rows),
      after: counted(rows.toReversed()),
      keyOf: (row) => {
        reads++;
        return String(row);
      },
      isSong: () => {
        reads++;
        return true;
      },
      sight,
    });
    return { reads, moves: walk.moves.size, leaving: walk.leaving.length };
  };
  assert.deepEqual(work(2_745), work(40));
  assert.deepEqual(work(30_000), work(40));
  assert.equal(work(30_000).moves, 6);
});
