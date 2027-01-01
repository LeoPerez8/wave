import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { createPagedRows, type PagedRowsLimits } from "./index.ts";

interface Row {
  readonly id: number;
  readonly title: string;
}

const LIMITS: PagedRowsLimits = { pageSize: 10, ahead: 1 };

const range = (from: number, count: number): number[] =>
  Array.from({ length: count }, (_, i) => from + i);

/** Paged rows over a database the test answers by hand: each read waits in [reads]. */
const setUp = (limits: PagedRowsLimits = LIMITS) => {
  const reads: { keys: readonly number[]; settle: (rows: readonly Row[] | null) => void }[] = [];
  let changes = 0;
  const rows = createPagedRows<number, Row>({
    read: (keys, settle) => reads.push({ keys, settle }),
    keyOf: (row) => row.id,
    limits,
  });
  rows.subscribe(() => changes++);
  /** Answers read [index] as the database would: every key found, titled [title]. */
  const answer = (index: number, title = "v1", found = (_id: number) => true) =>
    reads[index]!.settle(
      reads[index]!.keys.filter(found).map((id) => ({ id, title: `${title} ${id}` })),
    );
  const shown = (from: number, count: number) =>
    range(from, count).map((index) => rows.row(index)?.title);
  return { rows, reads, answer, shown, changes: () => changes };
};

describe("createPagedRows", () => {
  test("reads the first page and the next when the order arrives, then shows them", () => {
    const { rows, reads, answer, shown, changes } = setUp();
    rows.setOrder(range(1, 1_000));
    assert.deepEqual(
      reads.map((read) => read.keys),
      [range(1, 10), range(11, 10)],
    );
    assert.equal(rows.row(0), undefined);
    answer(0);
    assert.equal(changes(), 1);
    assert.deepEqual(shown(0, 3), ["v1 1", "v1 2", "v1 3"]);
    assert.equal(rows.row(10), undefined);
  });

  test("reads the pages around the rows on screen as the list scrolls, and keeps the ones it read", () => {
    const { rows, reads, answer, shown } = setUp();
    rows.setOrder(range(1, 1_000));
    answer(0);
    answer(1);
    // A jump down the A–Z spine: rows 500 to 519 on screen.
    rows.view(500, 520);
    assert.deepEqual(
      reads.slice(2).map((read) => read.keys[0]),
      [491, 501, 511, 521],
    );
    for (let index = 2; index < reads.length; index++) answer(index);
    assert.deepEqual(shown(500, 2), ["v1 501", "v1 502"]);
    // The phone may still show the top, or say so late: its rows stay, and aren't read again.
    assert.deepEqual(shown(0, 2), ["v1 1", "v1 2"]);
    rows.view(0, 15);
    assert.deepEqual(
      reads.slice(6).map((read) => read.keys[0]),
      [21],
    );
  });

  test("reads the rows round a place before the list goes there, and none of a place it left", () => {
    const { rows, reads, answer, shown } = setUp();
    rows.setOrder(range(1, 1_000));
    answer(0);
    answer(1);
    const gone: string[] = [];
    rows.prepare(503, () => gone.push("503"));
    assert.deepEqual(
      reads.slice(2).map((read) => read.keys),
      [range(491, 30)],
      "one read, with rows above for the end of a list",
    );
    rows.prepare(801, () => gone.push("801"));
    answer(2);
    assert.equal(gone.length, 0, "the first is no longer wanted");
    answer(3);
    assert.deepEqual(gone, ["801"]);
    assert.deepEqual(shown(801, 2), ["v1 802", "v1 803"]);
    rows.prepare(503, () => gone.push("503 again"));
    assert.deepEqual(gone, ["801", "503 again"], "held, it goes at once");
    assert.equal(reads.length, 4);
  });

  test("reads the first rows of an order about to come, and answers each one waited for", () => {
    const { rows, reads, answer, shown } = setUp();
    rows.setOrder(range(1, 1_000));
    answer(0);
    answer(1);
    const ready: string[] = [];
    rows.prepareOrder([5, 700, 701], 0, () => ready.push("found"));
    assert.deepEqual(reads.at(-1)!.keys, [700, 701], "only what isn't held");
    rows.prepareOrder(range(1, 1_000), 500, () => ready.push("whole"));
    rows.prepare(801, () => ready.push("jump"));
    assert.equal(ready.length, 0);
    answer(2);
    assert.deepEqual(ready, ["found"]);
    rows.setOrder([5, 700, 701]);
    assert.deepEqual(shown(0, 3), ["v1 5", "v1 700", "v1 701"]);
    for (let index = 3; index < reads.length; index++) answer(index);
    assert.deepEqual(ready.toSorted(), ["found", "jump", "whole"]);
    rows.prepareOrder([5, 700], 0, () => ready.push("held"));
    assert.equal(ready.at(-1), "held", "held, it is answered at once");
  });

  test("a place whose rows can't be read is gone to all the same", () => {
    const { rows, reads } = setUp();
    rows.setOrder(range(1, 1_000));
    let gone = 0;
    rows.prepare(500, () => gone++);
    reads.at(-1)!.settle(null);
    assert.equal(gone, 1);
  });

  test("asks nothing again for rows already read and on screen", () => {
    const { rows, reads, answer } = setUp();
    rows.setOrder(range(1, 100));
    answer(0);
    answer(1);
    rows.view(3, 12);
    rows.view(0, 10);
    assert.equal(reads.length, 3);
    assert.deepEqual(reads[2]!.keys, range(21, 10));
  });

  test("a new order shows each place's own row: rows read before move with their keys", () => {
    const { rows, reads, answer, shown } = setUp();
    rows.setOrder(range(1, 30));
    answer(0);
    answer(1);
    // A rescan found a song that sorts first; song 5 was deleted.
    rows.setOrder([100, ...range(1, 4), ...range(6, 25)]);
    assert.deepEqual(shown(0, 6), [undefined, "v1 1", "v1 2", "v1 3", "v1 4", "v1 6"]);
    // Every key near the screen is read again, as the rows may have changed too.
    assert.deepEqual(reads[2]!.keys, [100, ...range(1, 4), ...range(6, 5)]);
    answer(2, "v2");
    assert.deepEqual(shown(0, 3), ["v2 100", "v2 1", "v2 2"]);
  });

  test("a read that started before a new order never replaces the new order's rows", () => {
    const { rows, reads, answer, shown } = setUp();
    rows.setOrder(range(1, 20));
    // A tag edit lands while the first page is being read.
    rows.setOrder(range(1, 20));
    assert.deepEqual(
      reads.map((read) => read.keys[0]),
      [1, 11, 1, 11],
    );
    answer(2, "v2");
    answer(0, "v1");
    assert.deepEqual(shown(0, 2), ["v2 1", "v2 2"]);
    assert.equal(rows.stats().staleRows, 10);
  });

  test("an older read's rows show until the new order's arrive, and are then read again", () => {
    const { rows, reads, answer, shown } = setUp({ pageSize: 10, ahead: 0 });
    rows.setOrder(range(1, 10));
    rows.setOrder(range(1, 10));
    answer(0, "v1");
    assert.deepEqual(shown(0, 1), ["v1 1"]);
    // Read once for the first order and once for the second, not a third time.
    assert.equal(reads.length, 2);
    answer(1, "v2");
    assert.deepEqual(shown(0, 1), ["v2 1"]);
  });

  test("a key the read no longer finds stays a placeholder, not asked again until a new order", () => {
    const { rows, reads, answer, shown } = setUp({ pageSize: 10, ahead: 0 });
    rows.setOrder(range(1, 10));
    answer(0, "v1", (id) => id !== 3);
    assert.deepEqual(shown(1, 3), ["v1 2", undefined, "v1 4"]);
    rows.view(0, 10);
    assert.equal(reads.length, 1);
    rows.setOrder([...range(1, 2), ...range(4, 7)]);
    assert.deepEqual(reads[1]!.keys, [...range(1, 2), ...range(4, 7)]);
  });

  test("finds a held row by its key too, wherever the order puts it", () => {
    const { rows, answer } = setUp({ pageSize: 10, ahead: 0 });
    rows.setOrder(range(1, 10));
    answer(0);
    assert.equal(rows.rowOf(7)?.title, "v1 7");
    assert.equal(rows.rowOf(70), undefined);
  });

  test("a failed read is asked again when the list next moves", () => {
    const { rows, reads, shown } = setUp({ pageSize: 10, ahead: 0 });
    rows.setOrder(range(1, 10));
    reads[0]!.settle(null);
    assert.deepEqual(shown(0, 1), [undefined]);
    rows.view(0, 10);
    assert.deepEqual(reads[1]!.keys, range(1, 10));
  });

  test("rows a screen already read with the order (a genre's first page) aren't read again", () => {
    const { rows, reads, answer, shown } = setUp();
    const firstPage = range(1, 10).map((id) => ({ id, title: `opening ${id}` }));
    rows.setOrder(range(1, 10), firstPage);
    assert.equal(reads.length, 0);
    assert.deepEqual(shown(0, 2), ["opening 1", "opening 2"]);
    // The whole order: only the rows past the first page are read.
    rows.setOrder(range(1, 1_000), firstPage);
    assert.deepEqual(
      reads.map((read) => read.keys),
      [range(11, 10)],
    );
    answer(0);
    assert.deepEqual(shown(9, 2), ["opening 10", "v1 11"]);
  });

  test("an empty list reads nothing", () => {
    const { rows, reads } = setUp();
    rows.setOrder([]);
    rows.view(0, 10);
    assert.equal(reads.length, 0);
    assert.equal(rows.row(0), undefined);
  });
});

test("the rows on screen as another sort comes stay held, for a list that fades them out first", () => {
  const { rows, answer } = setUp({ pageSize: 10, ahead: 0 });
  rows.setOrder(range(1, 1_000));
  answer(0);
  rows.setOrder(range(1, 1_000).toReversed());
  answer(1, "v2");
  assert.equal(rows.rowOf(1)?.title, "v1 1");
  assert.equal(rows.row(0)?.title, "v2 1000");
  assert.equal(rows.stats().held, 20);
});

test("a song that left the list goes with the order after", () => {
  const { rows, answer } = setUp({ pageSize: 10, ahead: 0 });
  rows.setOrder(range(1, 10));
  answer(0);
  rows.setOrder(range(2, 10));
  assert.equal(rows.rowOf(1)?.title, "v1 1");
  rows.setOrder(range(2, 10));
  assert.equal(rows.rowOf(1), undefined);
});

test("a known first page becomes visible without waiting for another read", () => {
  const pages = createPagedRows<number, { id: number }>({
    keyOf: (row) => row.id,
    read: () => assert.fail("the opening already read these rows"),
  });
  const drawn: (number | undefined)[] = [];
  pages.subscribe(() => drawn.push(pages.row(0)?.id));
  pages.setOrder([1, 2], [{ id: 1 }, { id: 2 }]);
  assert.deepEqual(drawn, [1]);
});
