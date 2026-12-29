import assert from "node:assert/strict";
import { test as nodeTest } from "node:test";
import { inSaoPaulo } from "./testRecapZone.ts";

import {
  availableRecaps,
  createKeptRecapAvailability,
  createRecapAvailability,
  recapToAnnounce,
  releasedRecaps,
} from "./index.ts";

// Register here so node:test attributes the timing to this file.
const test = (name: string, run: () => void | Promise<void>) => nodeTest(name, inSaoPaulo(run));

const hour = 3_600_000;
const at = (year: number, month: number, day: number, h = 0, m = 0) =>
  new Date(year, month - 1, day, h, m).getTime();

test("incremental availability preserves local thresholds, December/January order and opened rules", () => {
  const listening = [
    { startedAt: at(2026, 9, 30, 23, 45), listenedMs: 3 * hour },
    { startedAt: at(2026, 11, 1), listenedMs: 3 * hour - 1 },
    { startedAt: at(2026, 11, 30, 23, 45), listenedMs: 1 },
    { startedAt: at(2026, 12, 2), listenedMs: 14 * hour },
  ];
  const times = [at(2026, 10, 1), at(2026, 11, 30, 23, 59), at(2026, 12, 1), at(2026, 12, 17)];
  for (const now of [...times, at(2027, 1, 1)]) {
    const build = createRecapAvailability();
    for (const entry of listening) build.add(entry);
    const steps = build.finish(now);
    let next = steps.next();
    while (!next.done) next = steps.next();
    assert.deepEqual(next.value, availableRecaps(listening, now));
    const november = { kind: "month", year: 2026, month: 11 } as const;
    if (now === at(2026, 12, 1)) {
      assert.deepEqual(next.value, [november, { kind: "month", year: 2026, month: 9 }]);
      assert.deepEqual(recapToAnnounce(next.value, []), november);
    }
    if (now === at(2026, 12, 17)) {
      assert.deepEqual(next.value, [
        { kind: "year", year: 2026 },
        november,
        { kind: "month", year: 2026, month: 9 },
      ]);
      assert.deepEqual(recapToAnnounce(next.value, []), { kind: "year", year: 2026 });
      assert.equal(recapToAnnounce(next.value, ["2026"]), null);
    }
  }
});

const finished = <A>(steps: Generator<void, A>): A => {
  let next = steps.next();
  while (!next.done) next = steps.next();
  return next.value;
};

test("kept history prepares both releases before December 17", () => {
  const kept = createKeptRecapAvailability();
  kept.add({
    after: 0,
    rows: [{ startedAt: at(2026, 12, 10), listenedMs: 20 * hour }],
    next: null,
  });
  const eligible = finished(kept.finish(at(2026, 12, 16), "includePending"));
  const year = { kind: "year", year: 2026 };
  const december = { kind: "month", year: 2026, month: 12 };
  assert.deepEqual(eligible, [year, december]);
  assert.deepEqual(releasedRecaps(eligible, at(2026, 12, 16, 23, 59)), []);
  assert.deepEqual(releasedRecaps(eligible, at(2026, 12, 17)), [year]);
  assert.deepEqual(releasedRecaps(eligible, at(2027, 1, 1)), [year, december]);
});

/** A play table as `countedListeningPage` pages it: [size] plays a page, by id. */
const pagesOf = (
  plays: ReadonlyMap<number, { startedAt: number; listenedMs: number }>,
  size: number,
) => {
  const ids = [...plays.keys()].sort((a, b) => a - b);
  return (after: number) => {
    const page = ids.filter((id) => id > after).slice(0, size);
    return {
      after,
      rows: page.map((id) => plays.get(id)!),
      next: page.length < size ? null : page.at(-1)!,
    };
  };
};

test("kept availability re-reads only the pages from the lowest changed play, with a full read's answer (#1622)", () => {
  const plays = new Map<number, { startedAt: number; listenedMs: number }>();
  for (let id = 1; id <= 50; id++)
    plays.set(id, {
      startedAt: at(2025, 1 + (id % 12), 1 + (id % 27)),
      listenedMs: (id % 5) * hour,
    });
  const now = at(2026, 12, 3);
  const kept = createKeptRecapAvailability();
  const readAll = () => {
    const page = pagesOf(plays, 8);
    let reads = 0;
    for (let after = kept.readFrom(); after !== null; after = kept.readFrom()) {
      kept.add(page(after));
      reads++;
    }
    return reads;
  };
  const answer = () => availableRecaps([...plays.values()], now);

  assert.equal(readAll(), 7, "the first read reads every page");
  assert.deepEqual(finished(kept.finish(now)), answer());

  kept.changed(null);
  assert.equal(readAll(), 0, "nothing changed: nothing read");
  assert.deepEqual(finished(kept.finish(now)), answer());

  // The newest play kept up to date: only the last page.
  plays.set(50, { startedAt: plays.get(50)!.startedAt, listenedMs: 9 * hour });
  kept.changed(50);
  assert.equal(readAll(), 1);
  assert.deepEqual(finished(kept.finish(now)), answer());

  // A play appended (an import's, a new play's): the last page, which grew into a new one.
  for (let id = 51; id <= 60; id++) plays.set(id, { startedAt: at(2026, 3, 2), listenedMs: hour });
  kept.changed(Number.MAX_SAFE_INTEGER);
  assert.equal(readAll(), 2);
  assert.deepEqual(finished(kept.finish(now)), answer());

  // A play in the middle: its page and every later one.
  plays.set(20, { startedAt: at(2024, 6, 2), listenedMs: 40 * hour });
  kept.changed(20);
  assert.equal(readAll(), 6);
  assert.deepEqual(finished(kept.finish(now)), answer());
  assert.ok(answer().some((period) => period.year === 2024));

  // A page's own last play: from that page on; the page before it stays.
  plays.set(16, { startedAt: at(2023, 2, 2), listenedMs: 4 * hour });
  kept.changed(16);
  assert.equal(readAll(), 7);
  assert.deepEqual(finished(kept.finish(now)), answer());

  // Any play may have changed (a sync): everything.
  plays.set(3, { startedAt: at(2022, 2, 2), listenedMs: 25 * hour });
  kept.changed(0);
  assert.equal(readAll(), 8);
  assert.deepEqual(finished(kept.finish(now)), answer());
});

test("kept availability resumes a read cut short and ignores a page that no longer follows", () => {
  const plays = new Map<number, { startedAt: number; listenedMs: number }>();
  for (let id = 1; id <= 20; id++) plays.set(id, { startedAt: at(2025, 3, id), listenedMs: hour });
  const now = at(2026, 12, 3);
  const page = pagesOf(plays, 8);
  const kept = createKeptRecapAvailability();
  kept.add(page(0));
  const stale = page(8);
  // Cut short; a play in the first page changed meanwhile.
  kept.changed(2);
  assert.equal(kept.readFrom(), 0);
  kept.add(stale);
  assert.equal(kept.readFrom(), 0, "a page that doesn't follow what's kept is left out");
  for (let after = kept.readFrom(); after !== null; after = kept.readFrom()) kept.add(page(after));
  assert.deepEqual(finished(kept.finish(now)), availableRecaps([...plays.values()], now));
});

test("kept availability sums its pages again in another time zone", () => {
  const plays = new Map([[1, { startedAt: Date.UTC(2026, 9, 1, 1), listenedMs: 3 * hour }]]);
  const kept = createKeptRecapAvailability();
  const page = pagesOf(plays, 8);
  const read = () => {
    let reads = 0;
    for (let after = kept.readFrom(); after !== null; after = kept.readFrom()) {
      kept.add(page(after));
      reads++;
    }
    return reads;
  };
  kept.inZone("America/Sao_Paulo");
  assert.equal(read(), 1);
  kept.inZone("America/Sao_Paulo");
  assert.equal(read(), 0, "the same zone keeps every page");
  kept.inZone("Pacific/Kiritimati");
  assert.equal(read(), 1, "another zone reads every page again");
});
