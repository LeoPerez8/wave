/// <reference types="node" />
import assert from "node:assert/strict";
import { test } from "node:test";
import { eq } from "drizzle-orm";
import { addTrack, openTestDatabase } from "./testDatabase.ts";
import { beatSource, keepBeatEdge } from "./beatEdges.ts";
import { tracks } from "./schema.ts";
import { selectLibraryToMeasure, saveMeasurements } from "./loudness.ts";

test("charging fills only stale windows, even with gain tags, without replacing a loudness result", async () => {
  const db = await openTestDatabase();
  const id = addTrack(db, { album: "A", title: "B", addedAt: 123 });
  const path = "/Music/A/B.mp3";
  const pending = () => selectLibraryToMeasure(db, 1);
  assert.equal(pending()[0]?.tasks, 7);
  const source = beatSource(db, path, false, 1)!;
  keepBeatEdge(db, source, "intro");
  assert.equal(pending()[0]?.tasks, 5);
  const song = pending()[0]!;
  assert.deepEqual(
    saveMeasurements(db, [
      { song, measurement: { loudness: -10, peak: 0.8 }, edges: { method: 1, tail: "outro" } },
    ]),
    [id],
  );
  assert.deepEqual(pending(), []);
  assert.equal(beatSource(db, path, true, 1)?.result, "outro");
  assert.equal(selectLibraryToMeasure(db, 2)[0]?.tasks, 6);
  db.update(tracks).set({ sizeBytes: 2000 }).where(eq(tracks.id, id)).run();
  saveMeasurements(db, [{ song, measurement: undefined, edges: { method: 1, head: "late" } }]);
  assert.equal(pending()[0]?.tasks, 6);
  const revision = pending()[0]!;
  saveMeasurements(db, [
    { song: revision, measurement: undefined, edges: { method: 1, head: "changed" } },
  ]);
  assert.equal(pending()[0]?.tasks, 4);
  assert.equal(db.select().from(tracks).get()?.measuredLoudness, -10);
  db.update(tracks).set({ tagTrackGain: 2, measuredSizeBytes: null }).run();
  assert.equal(pending()[0]?.tasks, 4);
  db.update(tracks).set({ path: null }).run();
  assert.deepEqual(pending(), []);
});

test("only a local file with matching size, date, window and method reuses an edge", async () => {
  const db = await openTestDatabase();
  const id = addTrack(db, { album: "A", title: "B" });
  const path = "/Music/A/B.mp3";
  const source = beatSource(db, path, false, 1);
  assert.ok(source);
  assert.equal(source.result, null);
  assert.equal(beatSource(db, "https://example.org", false, 1), undefined);
  keepBeatEdge(db, source, "first");
  assert.equal(beatSource(db, path, false, 1)?.result, "first");
  assert.equal(beatSource(db, path, true, 1)?.result, null);
  assert.equal(beatSource(db, path, false, 2)?.result, null);
  db.update(tracks).set({ sizeBytes: 2000 }).where(eq(tracks.id, id)).run();
  assert.equal(beatSource(db, path, false, 1)?.result, null);
  const changed = beatSource(db, path, false, 1)!;
  keepBeatEdge(db, changed, "updated");
  keepBeatEdge(db, source, "late");
  assert.equal(beatSource(db, path, false, 1)?.result, "updated");
  db.update(tracks)
    .set({ modifiedAt: changed.modifiedAt + 1 })
    .where(eq(tracks.id, id))
    .run();
  assert.equal(beatSource(db, path, false, 1)?.result, null);
  db.update(tracks).set({ path: null }).where(eq(tracks.id, id)).run();
  assert.equal(beatSource(db, path, false, 1), undefined);
});

test("a failed end waits for a new file, method or native build, and only while it's the one that failed", async () => {
  const failed = '{"failed":1}';
  const db = await openTestDatabase();
  const id = addTrack(db, { album: "A", title: "B", addedAt: 123 });
  const path = "/Music/A/B.mp3";
  db.update(tracks).set({ tagTrackGain: 2 }).run();
  const tasks = (method = 1, native: string | undefined = failed, normalize = true) =>
    selectLibraryToMeasure(db, method, native, normalize)[0]?.tasks;
  const song = selectLibraryToMeasure(db, 1, failed, true)[0]!;
  assert.equal(song.tasks, 6);
  // The head works and the tail doesn't.
  saveMeasurements(db, [
    { song, measurement: undefined, edges: { method: 1, head: "intro", tail: failed } },
  ]);
  assert.equal(tasks(), undefined);
  assert.equal(beatSource(db, path, false, 1)?.result, "intro");
  assert.equal(beatSource(db, path, true, 1)?.result, failed);
  // A build that reads more files tries the failure again, and keeps the measured head.
  assert.equal(tasks(1, '{"failed":2}'), 4);
  // An APK that can't say what it keeps for a failure tries it again, as it always did.
  assert.equal(selectLibraryToMeasure(db, 1)[0]?.tasks, 4);
  assert.equal(tasks(2), 6);
  db.update(tracks).set({ modifiedAt: 99 }).where(eq(tracks.id, id)).run();
  assert.equal(tasks(), 6);
  db.update(tracks).set({ modifiedAt: song.modifiedAt, sizeBytes: 2 }).run();
  assert.equal(tasks(), 6);
});

test("a failed end goes along with the song's loudness, and only then", async () => {
  const failed = '{"failed":1}';
  const db = await openTestDatabase();
  addTrack(db, { album: "A", title: "B", addedAt: 123 });
  const song = selectLibraryToMeasure(db, 1, failed, true)[0]!;
  saveMeasurements(db, [
    { song, measurement: undefined, edges: { method: 1, head: "intro", tail: failed } },
  ]);
  assert.equal(selectLibraryToMeasure(db, 1, failed, true)[0]?.tasks, 5);
  // With Normalize Volume off nothing reads the whole file, so the end would only fail again.
  assert.equal(selectLibraryToMeasure(db, 1, failed, false)[0]?.tasks, 1);
  saveMeasurements(db, [
    { song, measurement: { loudness: -9, peak: 1 }, edges: { method: 1, tail: "outro" } },
  ]);
  assert.deepEqual(selectLibraryToMeasure(db, 1, failed, true), []);
  assert.equal(beatSource(db, song.path, true, 1)?.result, "outro");
});

test("a failure never takes the place of the same file's measurement", async () => {
  const failed = '{"failed":1}';
  const db = await openTestDatabase();
  addTrack(db, { album: "A", title: "B", addedAt: 123 });
  const { path } = selectLibraryToMeasure(db, 1)[0]!;
  const source = beatSource(db, path, true, 1)!;
  keepBeatEdge(db, source, "outro");
  keepBeatEdge(db, source, failed);
  assert.equal(beatSource(db, path, true, 1)?.result, "outro");
  // The file changed, so the measurement is an old file's.
  db.update(tracks).set({ sizeBytes: 2000 }).run();
  keepBeatEdge(db, beatSource(db, path, true, 1)!, failed);
  assert.equal(beatSource(db, path, true, 1)?.result, failed);
});

test("only M4A ends are measured again when their method alone is raised, each once", async () => {
  const db = await openTestDatabase();
  const failed = '{"failed":2}';
  const mp3 = addTrack(db, { album: "A", title: "B", addedAt: 123 });
  const m4as = ["C", "D"].map((title) => addTrack(db, { album: "A", title, addedAt: 123 }));
  for (const [i, id] of m4as.entries())
    db.update(tracks)
      .set({ path: i ? "/Music/D.M4A" : "/Music/C.m4a" })
      .where(eq(tracks.id, id))
      .run();
  db.update(tracks).set({ tagTrackGain: 2 }).run();
  const pending = (m4aMethod?: number) =>
    selectLibraryToMeasure(db, 2, failed, true, m4aMethod).map(({ id, tasks }) => [id, tasks]);
  const measure = (method: number, ids: readonly number[]) =>
    saveMeasurements(
      db,
      selectLibraryToMeasure(db, 2, failed, true, 3)
        .filter(({ id }) => ids.includes(id))
        .map((song) => ({
          song,
          measurement: undefined,
          edges: { method, head: "intro", tail: "outro" },
        })),
    );
  measure(2, [mp3, ...m4as]);
  // An APK from before says nothing of M4A, and repeats nothing.
  assert.deepEqual(pending(), []);
  assert.deepEqual(pending(3), [
    [m4as[0], 6],
    [m4as[1], 6],
  ]);
  // Playback doesn't use the old number either.
  assert.equal(beatSource(db, "/Music/C.m4a", true, 3)?.result, null);
  // Stopped halfway: what's done stays done.
  measure(3, [m4as[0]!]);
  assert.deepEqual(pending(3), [[m4as[1], 6]]);
  measure(3, [m4as[1]!]);
  assert.deepEqual(pending(3), []);
});
