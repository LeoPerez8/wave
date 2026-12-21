/// <reference types="node" />
import assert from "node:assert/strict";
import { test } from "node:test";
import { eq } from "drizzle-orm";
import { addTrack, openTestDatabase } from "./testDatabase.ts";
import { beatSource, keepBeatEdge } from "./beatEdges.ts";
import { tracks } from "./schema.ts";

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
