/// <reference types="node" />
import assert from "node:assert/strict";
import { test } from "node:test";

import { decideGenre } from "@wave/core";
import { sql } from "drizzle-orm";
import {
  genreClassification,
  keepGenreClassification,
  keepTaggedTrackDecision,
  recordingOfCopy,
  trackGenreCopy,
  trackGenreDecision,
  trackListedGenres,
  videoGenreCopy,
  type TrackGenreDecision,
} from "./genreClassifications.ts";
import { databaseWrites } from "./libraryQueries.ts";
import { addTrack, openTestDatabase, traceQueries } from "./testDatabase.ts";
import { deleteTracksById, selectLibraryHealthSongs } from "./tracks.ts";

const empty = { recording: "r", rules: "incomplete", beside: null };
const precise = { genre: "Nu Metal", confirmed: false, origin: "wikidata" };
const populated = { ...empty, beside: precise, artist: "night ferry", offer: "Grunge" };
const decisionWrite =
  /^\s*(?:insert(?: or \w+)? into|replace into|update|delete from)\s+"?track_genre_decisions\b/i;

for (const [name, decision] of [
  ["empty", empty],
  ["populated", populated],
] as const) {
  test(`an identical ${name} tagged retry keeps the write count stable`, async () => {
    const db = await openTestDatabase();
    const id = addTrack(db, { title: "Bridge", genre: "Rock" });
    keepTaggedTrackDecision(db, id, { replacesTag: false, ...decision });
    const before = trackGenreDecision(db, id);
    assert.ok(before);
    const writes = databaseWrites(db);
    const { result, queries } = traceQueries(db, () => keepTaggedTrackDecision(db, id, decision));
    assert.equal(result, false);
    assert.deepEqual(trackGenreDecision(db, id), before);
    assert.equal(queries.filter(({ sql }) => decisionWrite.test(sql)).length, 0);
    assert.equal(databaseWrites(db), writes);
  });
}

test("a retry keeps each changed field even when there is no edit to announce", async () => {
  const db = await openTestDatabase();
  const id = addTrack(db, { title: "Bridge", genre: "Rock" });
  const keep = (decision: TrackGenreDecision) => keepTaggedTrackDecision(db, id, decision);
  const read = () => trackGenreDecision(db, id);
  assert.equal(keep(populated), true);
  const original = read();
  assert.ok(original);
  for (const [change, expected, edited] of [
    [{ rules: "2" }, { rules: "2" }, false],
    [{ recording: "other" }, { recording: "other" }, false],
    [{ artist: null }, { artist: null }, false],
    [{ beside: { ...precise, origin: "apple" } }, { origin: "apple" }, false],
    [{ beside: { ...precise, genre: "NU METAL" } }, { genre: "NU METAL" }, true],
    [{ beside: { ...precise, confirmed: true } }, { confirmed: true }, true],
    [{ replacesTag: true }, { replacesTag: true }, true],
    [{ offer: null }, { offer: null }, true],
  ] as const) {
    assert.equal(keep({ ...populated, ...change }), edited);
    assert.deepEqual(read(), { ...original, ...expected });
    assert.equal(keep(populated), edited);
    assert.deepEqual(read(), original);
  }
  // A stale key can disagree with the label even when all other fields match.
  db.run(sql`UPDATE track_genre_decisions SET genre_key = 'old' WHERE track_id = ${id}`);
  assert.equal(keep(populated), false);
  assert.equal(read()?.genreKey, "nu metal");
  const offer = () => selectLibraryHealthSongs(db, [id])[0]!.genreReplacement;
  assert.equal(offer(), "Grunge");
  db.run(sql`UPDATE tracks SET genres = '["Rock","Live"]' WHERE id = ${id}`);
  assert.equal(offer(), null);
  assert.equal(keep(populated), true);
  assert.equal(read()?.own, '["Rock","Live"]');
  assert.equal(offer(), "Grunge");
  assert.equal(keep(empty), true);
  assert.equal(offer(), null);
  assert.equal(read()?.genreKey, null);
  deleteTracksById(db, [id]);
  assert.equal(keep(populated), false);
  assert.equal(read(), null);
});

test("a repeat still registers the genre and repairs missing funk metadata", async () => {
  const db = await openTestDatabase();
  const id = addTrack(db, { title: "Bridge", genre: "Rock" });
  const decision = { ...empty, beside: { ...precise, genre: "Baile Funk" } };
  keepTaggedTrackDecision(db, id, decision);
  const sequence = () =>
    db.get<{ seq: number }>(sql`SELECT seq FROM sqlite_sequence WHERE name = 'genres'`)!.seq;
  const before = sequence();
  db.run(sql`DELETE FROM funk_genre_names WHERE name = 'Baile Funk'`);
  assert.equal(keepTaggedTrackDecision(db, id, decision), false);
  assert.equal(sequence(), before + 1);
  assert.ok(db.get(sql`SELECT 1 FROM funk_genre_names WHERE name = 'Baile Funk'`));
});

test("an unchanged decision still lets a tagged song leave its recording", async () => {
  const db = await openTestDatabase();
  const id = addTrack(db, { title: "Bridge", genre: "Rock" });
  const copy = trackGenreCopy(id);
  keepTaggedTrackDecision(db, id, populated);
  keepGenreClassification(db, "r", [copy], decideGenre({ claims: [] }), "1", 10);
  assert.equal(recordingOfCopy(db, copy), "r");
  assert.equal(keepTaggedTrackDecision(db, id, populated), false);
  assert.equal(recordingOfCopy(db, copy), null);
});

test("a linked retry advances the recording clock without reporting an edit", async () => {
  const db = await openTestDatabase();
  const id = addTrack(db, { title: "Bridge" });
  const copies = [trackGenreCopy(id), videoGenreCopy("v")];
  const keep = (now: number) =>
    keepGenreClassification(db, "r", copies, decideGenre({ claims: [] }), "1", now, precise);
  assert.deepEqual(keep(10), [copies[0]]);
  assert.deepEqual(keep(20), []);
  assert.equal(genreClassification(db, "r")?.decidedAt, 20);
  assert.deepEqual(trackListedGenres(db, id), [{ name: "Nu Metal", probable: true }]);
  for (const copy of copies) assert.equal(recordingOfCopy(db, copy), "r");
});
