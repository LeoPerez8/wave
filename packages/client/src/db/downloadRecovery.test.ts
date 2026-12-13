import assert from "node:assert/strict";
import { test } from "node:test";
import { finishSteps, ytDownloadsToForget, type YtDownloadJournalJob } from "@wave/core";
import { downloadRecoverySteps, selectDownloadsToForget } from "./downloadRecovery.ts";
import { readConnections, replayRead } from "./offThreadReads.ts";
import { backfillRecordingTitles } from "./matchingSong.ts";
import {
  addLibrary,
  addMissingSong,
  addTrack,
  asyncReadClient,
  closeTestDatabase,
  openTestDatabase,
  traceQueries,
} from "./testDatabase.ts";
import { trackQuery } from "./tracks.ts";

const completedJob = (
  id: string,
  path: string,
  title = "Song",
  patch: Partial<YtDownloadJournalJob> = {},
): YtDownloadJournalJob => ({
  id,
  song: {
    videoId: id,
    title,
    artists: ["Artist"],
    album: "Album",
    durationMs: 180_000,
    artworkUrl: null,
    explicit: false,
  },
  phase: "completed",
  acknowledged: true,
  saved: { path },
  ...patch,
});

test("a large mixed journal replays a single statement and preserves forgotten job order", async () => {
  const db = await openTestDatabase();
  try {
    addTrack(db, { title: "Moved", album: "Album", artist: "Artist" });
    await backfillRecordingTitles(db);
    const jobs = Array.from({ length: 2200 }, (_, i) =>
      completedJob(
        String(i),
        i % 3 === 0 ? "/Music/Album/Moved.mp3" : `/old/${i}`,
        i % 3 === 1 ? "Moved" : `Gone ${i}`,
      ),
    );
    const expected = ytDownloadsToForget(jobs, trackQuery(db).all());
    const reads = readConnections(async () => asyncReadClient(db));
    const recovery = finishSteps(downloadRecoverySteps(jobs));
    const replayed = await replayRead(reads, recovery.read, () => 0);
    assert.equal(replayed.statements, 1);
    const matching = recovery.match(replayed.value);
    // The matcher must still yield after collecting every SQL row.
    for (let i = 0; i < replayed.value.length + expected.length; i++) {
      assert.equal(matching.next().done, false);
    }
    assert.deepEqual(finishSteps(matching), expected);
  } finally {
    closeTestDatabase(db);
  }
});

test("downloads still at their saved paths return no recording candidates", async () => {
  const db = await openTestDatabase();
  try {
    addLibrary(db, { tracks: 50, artists: 5, albums: 10 });
    addTrack(db, { title: "Kept One", album: "Album", artist: "Artist" });
    addTrack(db, { title: "Kept Two", album: "Album", artist: "Artist" });
    const jobs = [
      completedJob("kept-1", "/Music/Album/Kept One.mp3", "Kept One"),
      completedJob("kept-2", "/Music/Album/Kept Two.mp3", "Kept Two"),
    ];
    const measured = traceQueries(db, () => selectDownloadsToForget(db, jobs));
    assert.deepEqual(measured.result, []);
    assert.equal(measured.queries.length, 1);
    assert.equal(measured.queries[0]!.rows, 0);
  } finally {
    closeTestDatabase(db);
  }
});

test("no completed acknowledged jobs run zero database queries", async () => {
  const db = await openTestDatabase();
  try {
    const measured = traceQueries(db, () =>
      selectDownloadsToForget(db, [
        completedJob("unacked", "/Music/a.mp3", "A", { acknowledged: false }),
        completedJob("resumed", "/Music/b.mp3", "B", { resumed: true }),
      ]),
    );
    assert.deepEqual(measured.result, []);
    assert.equal(measured.queries.length, 0);
  } finally {
    closeTestDatabase(db);
  }
});

test("moved, missing-song, aliased and deleted downloads still match Core's reconciliation", async () => {
  const db = await openTestDatabase();
  try {
    addLibrary(db, { tracks: 100, artists: 10, albums: 20 });
    addTrack(db, { title: "InPlace", album: "Album", artist: "Artist" });
    const missingKeptId = addTrack(db, {
      title: "Retagged",
      album: "Album",
      artist: "Someone Else",
    });
    const missingGoneId = addMissingSong(db, { title: "Still Missing", artist: "Artist" });
    addTrack(db, { title: "Moved", album: "NewPlace", artist: "Artist" });
    await backfillRecordingTitles(db);

    const jobs: YtDownloadJournalJob[] = [
      completedJob("in-place", "/Music/Album/InPlace.mp3", "InPlace"),
      completedJob(`missing:${missingKeptId}`, "/old/missing-kept.mp3", "Old Name"),
      completedJob(`missing:${missingGoneId}`, "/old/missing-gone.mp3", "Still Missing"),
      completedJob("moved", "/old/moved.mp3", "Moved"),
      completedJob("alias", "/old/alias.mp3", "Wrong Title", {
        aliases: [completedJob("moved", "/old/moved.mp3", "Moved").song],
      }),
      completedJob("deleted", "/old/deleted.mp3", "Deleted Forever"),
    ];

    const expected = ytDownloadsToForget(jobs, trackQuery(db).all());
    const actual = selectDownloadsToForget(db, jobs);
    assert.deepEqual(actual, expected);
    assert.deepEqual(actual, [`missing:${missingGoneId}`, "deleted"]);
  } finally {
    closeTestDatabase(db);
  }
});
