import assert from "node:assert/strict";
import { test } from "node:test";

import {
  MAGIC_PLAYS_KEPT,
  MAGIC_QUEUE_CONTEXT,
  createMagicPlayLog,
  completeMagicRadioBatch,
  keptMagicPlays,
  magicEarlySkipLine,
  magicEarlySkipReport,
  magicEarlySkipReportDue,
  magicPlayEnded,
  parseMagicSession,
  popularityBand,
  rankRadioSongs,
  readMagicPlays,
  startStreamedMagicQueue,
  storedMagicPlays,
  storedMagicSession,
  type MagicPlayRecord,
  type MagicSession,
  type PlayEnd,
  type YtAlbumSong,
} from "./index.ts";

const song = (videoId: string): YtAlbumSong => ({
  videoId,
  title: `Title ${videoId}`,
  artists: [`Artist ${videoId}`],
  album: null,
  albumId: null,
  durationMs: 180_000,
  artworkUrl: null,
  explicit: false,
});

const session = (): MagicSession =>
  startStreamedMagicQueue(song("seed"), { id: "s1", ytShare: 1 }).session;

const radio = ["a", "b", "c", "d"].map(song);

const ranked = (popularity: 1 | 3 | 5 = 3) =>
  rankRadioSongs(
    { artists: ["Artist seed"] },
    {
      pages: [{ id: "song:seed", artists: ["Artist seed"], songs: radio }],
      popularityOf: (videoId) => ({ a: 0.9, b: 0.5, c: 0.1, d: 0.3 })[videoId] ?? 0,
      hasPlayCount: (videoId) => videoId === "a",
    },
    { popularity, faithfulness: 2 },
  );

const end = (
  trackId: string,
  listenedMs: number,
  { byNext = true, endReason = "skipped" as PlayEnd["play"]["endReason"], id = "s1" } = {},
): PlayEnd => ({
  play: {
    trackId,
    context: { kind: MAGIC_QUEUE_CONTEXT, id },
    startedAt: 1_000,
    listenedMs,
    durationMs: 180_000,
    endReason,
    counted: listenedMs > 15_000,
    source: "phone",
  },
  byNext,
});

test("the ranking keeps the popularity value it read, its steps and whether a play count was known", () => {
  const songs = ranked(5);
  const a = songs.find((candidate) => candidate.trackId === "yt:a")!;
  assert.deepEqual(a.popularity, {
    step: 5,
    faithfulness: 2,
    value: 0.9,
    playCountKnown: true,
  });
  assert.equal(songs.find((candidate) => candidate.trackId === "yt:c")!.popularity?.value, 0.1);
});

test("at Balanced the ranking still records popularity, and orders as with none", () => {
  const balanced = ranked(3);
  assert.equal(balanced.find((candidate) => candidate.trackId === "yt:b")!.popularity?.value, 0.5);
  const plain = rankRadioSongs(
    { artists: ["Artist seed"] },
    { pages: [{ id: "song:seed", artists: ["Artist seed"], songs: radio }] },
    { popularity: 3, faithfulness: 2 },
  );
  assert.deepEqual(
    balanced.map(({ trackId, score }) => [trackId, score]),
    plain.map(({ trackId, score }) => [trackId, score]),
  );
  assert.equal(plain[0]!.popularity?.value, null);
});

test("a Magic Queue play records its session, batch and slot from the batch it came in", () => {
  const batch = completeMagicRadioBatch(session(), ranked(5), []);
  const second = batch.trackIds[1]!;
  const ended = magicPlayEnded(batch.session, end(second, 4_000));
  assert.ok(ended.record !== null);
  const { record } = ended;
  assert.equal(record.session, "s1");
  assert.equal(record.batch, 1);
  assert.equal(record.slot, 1);
  assert.equal(record.popularityStep, 5);
  assert.equal(record.faithfulnessStep, 2);
  assert.equal(typeof record.popularity, "number");
  assert.equal(record.earlySkip, true);
  // Recorded once: a second play of the same song isn't the batch's.
  assert.equal(magicPlayEnded(ended.session, end(second, 4_000)).record, null);
  // A saved session keeps where its songs came from.
  const saved = parseMagicSession(JSON.parse(storedMagicSession(batch.session)));
  assert.deepEqual(magicPlayEnded(saved!, end(second, 4_000)).record, record);
});

test("a play of another queue, or a song no batch brought, records nothing", () => {
  const batch = completeMagicRadioBatch(session(), ranked(), []);
  assert.equal(
    magicPlayEnded(batch.session, end(batch.trackIds[0]!, 1, { id: "s2" })).record,
    null,
  );
  assert.equal(magicPlayEnded(batch.session, end("yt:elsewhere", 1)).record, null);
});

const record = (
  popularityStep: 1 | 2 | 3 | 4 | 5,
  popularity: number | null,
  earlySkip: boolean,
  playCountKnown = false,
): MagicPlayRecord => ({
  session: "s1",
  batch: 1,
  slot: 0,
  startedAt: 0,
  popularityStep,
  faithfulnessStep: 3,
  popularity,
  playCountKnown,
  earlySkip,
});

test("an early skip is Next within 30 s: 29 s is one, 31 s isn't", () => {
  const batch = completeMagicRadioBatch(session(), ranked(), []);
  const [first, second, third] = batch.trackIds;
  assert.equal(magicPlayEnded(batch.session, end(first!, 29_000)).record?.earlySkip, true);
  assert.equal(magicPlayEnded(batch.session, end(second!, 31_000)).record?.earlySkip, false);
  assert.equal(
    magicPlayEnded(batch.session, end(third!, 2_000, { endReason: "completed" })).record?.earlySkip,
    false,
  );
});

test("the report groups plays by slider step and popularity band, with early-skip rates", () => {
  const report = magicEarlySkipReport([
    record(3, 0.05, true),
    record(3, 0.1, false),
    record(3, 0.95, false, true),
    record(3, 1, true, true),
    record(1, 0.5, true),
    record(3, null, false),
  ]);
  assert.equal(report.plays, 6);
  assert.equal(report.earlySkips, 3);
  assert.equal(report.withPlayCount, 2);
  assert.deepEqual(
    report.groups.map(({ step, band, plays, earlySkips, rate }) => [
      step,
      band,
      plays,
      earlySkips,
      rate,
    ]),
    [
      [1, 3, 1, 1, 1],
      [3, 1, 2, 1, 0.5],
      [3, 5, 2, 1, 0.5],
      [3, null, 1, 0, 0],
    ],
  );
  assert.deepEqual([0, 0.19, 0.2, 0.5, 0.79, 0.8, 1].map(popularityBand), [1, 1, 2, 3, 4, 5, 5]);
});

test("the report's log line carries counts and rates only", () => {
  const line = magicEarlySkipLine(
    magicEarlySkipReport([record(3, 0.05, true), record(3, 0.1, false), record(5, null, false)]),
  );
  assert.equal(
    line,
    "Magic Queue early skips: 3 plays, 1 skipped within 30 s (33%), 0 with a play count; " +
      "Popularity 3: band 1 1 of 2 (50%); Popularity 5: no value 0 of 1 (0%)",
  );
  assert.doesNotMatch(line, /Title|Artist/);
});

test("an empty report has no groups and says so", () => {
  const report = magicEarlySkipReport([]);
  assert.equal(report.plays, 0);
  assert.equal(report.rate, null);
  assert.deepEqual(report.groups, []);
  assert.equal(magicEarlySkipLine(report), "Magic Queue early skips: no plays yet");
});

test("the plays are kept, newest last, up to a limit, and read back from storage", () => {
  let kept: readonly MagicPlayRecord[] = [];
  for (let at = 0; at < MAGIC_PLAYS_KEPT + 3; at++)
    kept = keptMagicPlays(kept, { ...record(3, 0.5, false), startedAt: at });
  assert.equal(kept.length, MAGIC_PLAYS_KEPT);
  assert.equal(kept[0]!.startedAt, 3);
  assert.deepEqual(readMagicPlays(storedMagicPlays(kept)), kept);
  assert.deepEqual(readMagicPlays("not json"), []);
  assert.deepEqual(readMagicPlays(null), []);
});

test("the report is due weekly", () => {
  const week = 7 * 24 * 60 * 60 * 1000;
  assert.equal(magicEarlySkipReportDue(null, 5), true);
  assert.equal(magicEarlySkipReportDue(0, week - 1), false);
  assert.equal(magicEarlySkipReportDue(0, week), true);
});

test("a device's play log keeps each batch play and writes the report weekly and when asked", () => {
  let kept: readonly MagicPlayRecord[] = [];
  let reportedAt: number | null = null;
  let now = 10;
  const lines: string[] = [];
  const log = createMagicPlayLog({
    load: () => kept,
    save: (records) => (kept = records),
    reportedAt: () => reportedAt,
    setReportedAt: (at) => (reportedAt = at),
    log: (line) => lines.push(line),
    now: () => now,
  });
  const batch = completeMagicRadioBatch(session(), ranked(), []);
  const saved = log.playEnded(batch.session, end(batch.trackIds[2]!, 5_000));
  assert.ok(saved !== null);
  assert.deepEqual(
    kept.map((play) => [play.batch, play.slot]),
    [[1, 2]],
  );
  // The first play writes the first weekly report; the next waits a week.
  assert.equal(lines.length, 1);
  assert.equal(log.playEnded(saved, end(batch.trackIds[3]!, 5_000)) === null, false);
  assert.equal(lines.length, 1);
  now += 7 * 24 * 60 * 60 * 1000;
  log.reportIfDue();
  assert.equal(lines.length, 2);
  log.report();
  assert.equal(lines.length, 3);
  assert.match(lines[2]!, /^Magic Queue early skips: 2 plays, 2 skipped within 30 s/);
  // A song no batch brought is neither kept nor saved.
  assert.equal(log.playEnded(saved, end("yt:elsewhere", 5_000)), null);
  assert.equal(kept.length, 2);
});
