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
