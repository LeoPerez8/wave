import assert from "node:assert/strict";
import { test } from "node:test";

import {
  historyWithPlays,
  listeningHistoryReads,
  type ListeningHistoryCursor,
  type ListeningHistoryFrom,
  type ListeningHistoryPageOf,
} from "./listeningHistoryReads.ts";

type ListeningHistoryPage = ListeningHistoryPageOf<ListeningHistoryCursor>;

const row = (id: number): ListeningHistoryCursor => ({ id, startedAt: id * 1000 });

/** Reads that resolve when the test says so, in the order asked. */
const heldReads = () => {
  const asked: {
    readonly from: ListeningHistoryFrom;
    readonly resolve: (page: ListeningHistoryPage) => void;
  }[] = [];
  return {
    asked,
    readPage: (from: ListeningHistoryFrom) =>
      new Promise<ListeningHistoryPage>((resolve) => asked.push({ from, resolve })),
  };
};

const noPlays = () => Promise.resolve([]);

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

test("a page asked for while a head read is going on is read once it ends", async () => {
  const { asked, readPage } = heldReads();
  const shown: ListeningHistoryPage[] = [];
  const reads = listeningHistoryReads({
    initial: { rows: [], next: null, newer: null },
    readPage,
    readPlays: noPlays,
    onPage: (page) => shown.push(page),
    onLoading: () => {},
    onError: () => {},
  });
  const cursor = { startedAt: 2000, id: 2 };
  reads.request("refresh");
  asked[0]!.resolve({ rows: [row(3), row(2)], next: cursor, newer: null });
  await settle();
  reads.request("head");
  reads.request("more");
  assert.equal(asked.length, 2);
  asked[1]!.resolve({ rows: [row(3), row(2)], next: cursor, newer: null });
  await settle();
  assert.equal(asked.length, 3);
  assert.deepEqual(asked[2]!.from, { before: cursor });
  asked[2]!.resolve({ rows: [row(1)], next: null, newer: null });
  await settle();
  assert.deepEqual(
    shown.at(-1)?.rows.map(({ id }) => id),
    [3, 2, 1],
  );
  reads.stop();
});

test("a moment opens around its play and reads newer pages above it as far as the newest", async () => {
  const { asked, readPage } = heldReads();
  const shown: ListeningHistoryPage[] = [];
  const reads = listeningHistoryReads({
    initial: { rows: [], next: null, newer: null },
    around: 5,
    readPage,
    readPlays: noPlays,
    onPage: (page) => shown.push(page),
    onLoading: () => {},
    onError: () => {},
  });
  const older = { startedAt: 4000, id: 4 };
  reads.request("refresh");
  assert.deepEqual(asked[0]!.from, { around: 5 });
  asked[0]!.resolve({ rows: [row(6), row(5), row(4)], next: older, newer: row(6) });
  await settle();
  // A new play doesn't join the top while plays between it and the moment aren't read.
  reads.request("head");
  await settle();
  assert.equal(asked.length, 1);
  reads.request("newer");
  assert.deepEqual(asked[1]!.from, { after: row(6) });
  asked[1]!.resolve({ rows: [row(8), row(7)], next: { startedAt: 6000, id: 7 }, newer: row(8) });
  await settle();
  assert.deepEqual(
    shown.at(-1)?.rows.map(({ id }) => id),
    [8, 7, 6, 5, 4],
  );
  assert.deepEqual(shown.at(-1)?.next, older);
  // A Library edit reads the same rows again, from the top one shown.
  reads.request("refresh");
  assert.deepEqual(asked[2]!.from, { before: { startedAt: 8000, id: 9 } });
  asked[2]!.resolve({ rows: [row(8), row(7), row(6)], next: row(6), newer: null });
  // The refresh yields a turn between pages.
  await settle();
  await settle();
  assert.deepEqual(asked[3]!.from, { before: row(6) });
  asked[3]!.resolve({ rows: [row(5), row(4)], next: older, newer: null });
  await settle();
  assert.deepEqual(shown.at(-1), {
    rows: [row(8), row(7), row(6), row(5), row(4)],
    next: older,
    newer: row(8),
  });
  reads.request("newer");
  asked[4]!.resolve({ rows: [row(9)], next: { startedAt: 8000, id: 9 }, newer: null });
  await settle();
  assert.equal(shown.at(-1)?.newer, null);
  // At the newest play, new plays join the top again.
  reads.request("head");
  assert.deepEqual(asked[5]!.from, { before: undefined });
  reads.stop();
});

test("newer pages asked for during another read are read once it ends, and not past the newest", async () => {
  const { asked, readPage } = heldReads();
  const reads = listeningHistoryReads({
    initial: { rows: [row(5)], next: null, newer: row(5) },
    around: 5,
    readPage,
    readPlays: noPlays,
    onPage: () => {},
    onLoading: () => {},
    onError: () => {},
  });
  reads.request("refresh");
  reads.request("newer");
  assert.equal(asked.length, 1);
  asked[0]!.resolve({ rows: [row(5)], next: null, newer: null });
  await settle();
  // The refresh kept the window's top, so the newer page asked meanwhile still reads.
  assert.deepEqual(asked[1]!.from, { after: row(5) });
  asked[1]!.resolve({ rows: [row(6)], next: row(5), newer: null });
  await settle();
  reads.request("newer");
  await settle();
  assert.equal(asked.length, 2);
  reads.stop();
});

test("a refresh from a moment starts where the list does, after its first play was removed and back", async () => {
  const { asked, readPage } = heldReads();
  const shown: ListeningHistoryPage[] = [];
  const reads = listeningHistoryReads({
    initial: { rows: [row(6), row(5)], next: null, newer: row(6) },
    around: 5,
    readPage,
    readPlays: noPlays,
    onPage: (page) => shown.push(page),
    onLoading: () => {},
    onError: () => {},
  });
  const from = { before: { startedAt: 6000, id: 7 } };
  // Each read's answer: the first play removed, then every one, then both back.
  for (const rows of [[row(5)], [], [row(6), row(5)]]) {
    reads.request("refresh");
    const read = asked.at(-1)!;
    assert.deepEqual(read.from, from);
    read.resolve({ rows, next: null, newer: null });
    await settle();
    assert.deepEqual(shown.at(-1), { rows, next: null, newer: row(6) });
  }
  reads.stop();
});

/** Reads over [plays] rows already loaded, the plays put back answered at once. */
const loaded = (page: ListeningHistoryPage) => {
  const { asked, readPage } = heldReads();
  const shown: { readonly ids: readonly number[]; readonly edited: boolean }[] = [];
  const back: (readonly number[])[] = [];
  const reads = listeningHistoryReads({
    initial: page,
    readPage,
    readPlays: (ids) => {
      back.push(ids);
      return Promise.resolve(ids.map(row));
    },
    onPage: ({ rows }, edited) => shown.push({ ids: rows.map(({ id }) => id), edited }),
    onLoading: () => {},
    onError: () => {},
  });
  return { asked, back, reads, shown };
};
const newestFirst = (from: number, to: number) =>
  Array.from({ length: from - to + 1 }, (_, i) => row(from - i));
const ids = (rows: readonly ListeningHistoryCursor[]) => rows.map(({ id }) => id);

test("plays removed leave a long loaded list with no read, and Undo reads them alone", async () => {
  const rows = newestFirst(2_000, 501);
  const { asked, back, reads, shown } = loaded({ rows, next: row(501), newer: null });
  reads.remove([1_990, 700]);
  assert.deepEqual(shown.at(-1), {
    ids: ids(rows).filter((id) => id !== 1_990 && id !== 700),
    edited: true,
  });
  reads.restore([1_990, 700]);
  await settle();
  assert.deepEqual(shown.at(-1), { ids: ids(rows), edited: true });
  assert.deepEqual(back, [[1_990, 700]]);
  assert.equal(asked.length, 0);
  reads.stop();
});

test("without a read of plays alone, plays put back come with the rows shown read again", async () => {
  const { asked, readPage } = heldReads();
  const shown: (readonly number[])[] = [];
  const reads = listeningHistoryReads({
    initial: { rows: newestFirst(50, 1), next: null, newer: null },
    readPage,
    onPage: ({ rows }) => shown.push(ids(rows)),
    onLoading: () => {},
    onError: () => {},
  });
  reads.remove([49]);
  assert.ok(!shown.at(-1)!.includes(49));
  reads.restore([49]);
  assert.deepEqual(asked[0]?.from, { before: undefined });
  asked[0]!.resolve({ rows: newestFirst(50, 1), next: null, newer: null });
  await settle();
  assert.deepEqual(shown.at(-1), ids(newestFirst(50, 1)));
  reads.stop();
});

test("a removal that leaves few rows reads the next page, so the list doesn't end early", async () => {
  const rows = newestFirst(60, 11);
  const { asked, reads, shown } = loaded({ rows, next: row(11), newer: null });
  reads.remove(ids(rows));
  assert.deepEqual(shown.at(-1)?.ids, []);
  assert.deepEqual(asked[0]?.from, { before: row(11) });
  asked[0]!.resolve({ rows: newestFirst(10, 1), next: null, newer: null });
  await settle();
  // Undo puts them back above the page read meanwhile.
  reads.restore(ids(rows));
  await settle();
  assert.deepEqual(shown.at(-1)?.ids, ids(newestFirst(60, 1)));
  assert.equal(asked.length, 1);
  reads.stop();
});

test("a read begun before a removal doesn't bring the play back, and its Undo during one does", async () => {
  const rows = newestFirst(50, 1);
  const { asked, reads, shown } = loaded({ rows, next: null, newer: null });
  reads.request("head");
  reads.remove([49]);
  asked[0]!.resolve({ rows, next: null, newer: null });
  await settle();
  assert.ok(!shown.at(-1)!.ids.includes(49));
  reads.request("head");
  reads.restore([49]);
  // Read before the Undo was saved.
  asked[1]!.resolve({ rows: rows.filter(({ id }) => id !== 49), next: null, newer: null });
  await settle();
  assert.deepEqual(shown.at(-1)!.ids, ids(rows));
  reads.stop();
});

test("plays outside what was read stay out until their page comes", () => {
  const page = { rows: newestFirst(8, 5), next: row(5), newer: row(8) };
  assert.equal(historyWithPlays(page, [row(9), row(4), row(6)]), page);
  const open = { rows: [row(7)], next: row(5), newer: null };
  // The play the cursor names was read, so it comes back too.
  assert.deepEqual(ids(historyWithPlays(open, [row(4), row(5), row(9)]).rows), [9, 7, 5]);
});
