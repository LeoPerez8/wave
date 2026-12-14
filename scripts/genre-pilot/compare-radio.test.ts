import { DatabaseSync } from "node:sqlite";
import { priorSongTaste } from "./prior-song-taste.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { matchedDistances } from "./compare-radio.ts";

test("compare only dimensions present on both endpoints in every arm", () => {
  const low = { energy: 0, valence: 0, acousticness: 0 };
  const high = { energy: 1, valence: 0, acousticness: 1 };
  const partial = { energy: 1, valence: 0 };
  assert.deepEqual(
    matchedDistances([
      [low, high],
      [low, low],
      [low, partial],
    ]),
    [2 / 3, 0, 2 / 3],
  );
  assert.equal(
    matchedDistances([
      [low, high],
      [low, low],
      [low, {}],
    ]),
    null,
  );
  assert.equal(
    matchedDistances([
      [low, high],
      [low, { acousticness: 1, valence: 0 }],
      [low, partial],
    ]),
    null,
  );
});

test("song preference uses only pre-study evidence for the same video", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(`
 CREATE TABLE tracks (id INTEGER, video_id TEXT);
 CREATE TABLE favorites (track_id INTEGER, deleted INTEGER, changed_at INTEGER);
 CREATE TABLE play_events(track_id INTEGER, video_id TEXT, started_at INTEGER, listened_ms INTEGER, end_reason TEXT, context_type TEXT,context_id TEXT, ongoing INTEGER);
 INSERT INTO tracks VALUES(1,'one'),(2,'two'),(3,'three');
 INSERT INTO favorites VALUES(1,0,90000),(2,1,90000),(3,0,100000);
 INSERT INTO play_events VALUES
 (1,'other',1000,100,'completed',null,null,0),
 (2,NULL,1000,100,'skipped',null,null,0),
 (3,NULL,1000,100,'completed','orbit',null,0),
 (3,NULL,1000,100,'completed','replay','jam:x',0),
 (NULL,'next',100000,100,'completed',null,null,0),
 (NULL,'ongoing',1000,100,'completed',null,null,1),
 (NULL,'four',1000,100,'completed',null,null,0);`);
    const taste = priorSongTaste(db, 100000);
    assert.deepEqual([...taste.keys()].sort(), ["four", "one", "two"]);
    assert(taste.get("one")! > taste.get("four")!);
    assert(taste.get("four")! > 0.5);
    assert(taste.get("two")! < 0.5);
  } finally {
    db.close();
  }
});
