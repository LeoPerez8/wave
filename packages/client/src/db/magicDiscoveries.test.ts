import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";

import { MAGIC_DISCOVERY_MS, type PlayContext, type PlayEvent } from "@wave/core";
import { sql } from "drizzle-orm";

import { discoveryAfter } from "./magicDiscoveries.ts";
import { artistPlayedBefore, recordPlay } from "./playHistory.ts";
import {
  addTrack,
  closeTestDatabase,
  openTestDatabase,
  type TestDatabase,
} from "./testDatabase.ts";

const AT = 1_000_000;
const LATER = AT + 60_000;
const NOTHING = {
  again: false,
  favorite: false,
  playlist: false,
  download: false,
  disliked: false,
};

let db: TestDatabase;
let trackId: string;
beforeEach(async () => {
  db = await openTestDatabase();
  trackId = String(addTrack(db, { title: "Invented", artist: "Someone" }));
  play({ kind: "magic", id: "discovering" }, AT);
});
afterEach(() => closeTestDatabase(db));

const play = (
  context: PlayContext | null,
  startedAt: number,
  over: Partial<PlayEvent> = {},
): number =>
  recordPlay(db, {
    trackId,
    context,
    startedAt,
    listenedMs: 200_000,
    durationMs: 200_000,
    endReason: "completed",
    counted: true,
    source: "phone",
    ...over,
  });

const after = (chosen: readonly number[] = []) =>
  discoveryAfter(db, { trackId, startedAt: AT }, new Set(chosen));

const songOf = (id: string): number =>
  db.all<{ id: number }>(
    sql`SELECT song_id AS id FROM song_files WHERE track_id = ${Number(id)}`,
  )[0]!.id;

test("nothing done since is nothing, the discovering play included", () => {
  assert.deepEqual(after(), NOTHING);
  assert.equal(discoveryAfter(db, { trackId: "yt:never", startedAt: AT }, new Set()), null);
});

test("played again counts by choice, within the days, and once it counts as a play", () => {
  play({ kind: "magic", id: "discovering" }, LATER);
  play({ kind: "dj", id: "other" }, LATER + 1);
  play({ kind: "album", id: "1" }, LATER + 2, { counted: false });
  play({ kind: "album", id: "1" }, AT + MAGIC_DISCOVERY_MS + 1);
  assert.equal(after()!.again, false);
  play({ kind: "album", id: "1" }, LATER + 3);
  assert.equal(after()!.again, true);
});

test("a Magic Queue counts when the listener started it from the song, not as its first recorded play", () => {
  // Continue Queue, a queue from the song playing and one from an album all open on Wave's pick.
  play({ kind: "magic", id: "its own" }, LATER);
  assert.equal(after()!.again, false);
  assert.equal(after([LATER])!.again, true);
});

test("a playlist entry counts unless it may be another member's", () => {
  db.run(sql`INSERT INTO playlists (id, sync_id, name, created_at, updated_at, changed_at, phone_id)
    VALUES (1, 'shared', 'Invented', 0, 0, 0, 'p')`);
  const songId = songOf(trackId);
  db.run(sql`INSERT INTO playlist_items
      (sync_id, playlist_id, track_id, song_id, order_key, added_at, changed_at, phone_id)
    VALUES ('entry', 1, ${Number(trackId)}, ${songId}, 'a', ${LATER}, ${LATER}, 'p')`);
  assert.equal(after()!.playlist, true);
  db.run(sql`UPDATE playlist_items SET added_by = 'me'`);
  assert.equal(after()!.playlist, true);
  db.run(sql`INSERT INTO collaborations (playlist_sync_id, owned, owner_account_id, members)
    VALUES ('shared', 1, 'me', '[]')`);
  assert.equal(after()!.playlist, true);
  db.run(sql`UPDATE playlist_items SET added_by = 'a member'`);
  assert.equal(after()!.playlist, false);
});

test("a star or a dislike counts when made in the days, and not taken back", () => {
  const songId = songOf(trackId);
  const mark = (at: number, deleted: 0 | 1) => {
    db.run(sql`INSERT OR REPLACE INTO song_stars (song_id, added_at, changed_at, phone_id, deleted, pushed)
      VALUES (${songId}, ${at}, ${at}, 'p', ${deleted}, 0)`);
    db.run(sql`INSERT OR REPLACE INTO dislikes
      (song_key, title, artists, disliked_at, changed_at, phone_id, deleted, pushed)
      VALUES (${trackId}, 'Invented', '[]', ${at}, ${at}, 'p', ${deleted}, 0)`);
  };
  mark(LATER, 0);
  assert.deepEqual(after(), { ...NOTHING, favorite: true, disliked: true });
  for (const [at, deleted] of [
    [LATER, 1],
    [AT - 1, 0],
    [AT + MAGIC_DISCOVERY_MS + 1, 0],
  ] as const) {
    mark(at, deleted);
    assert.deepEqual(after(), NOTHING);
  }
});

test("a file that came in the days is a download", () => {
  db.run(sql`UPDATE tracks SET added_at = ${LATER} WHERE id = ${Number(trackId)}`);
  assert.equal(after()!.download, true);
  db.run(sql`UPDATE tracks SET added_at = ${AT - 1} WHERE id = ${Number(trackId)}`);
  assert.equal(after()!.download, false);
});

test("an artist was played before by any of their songs, before the play", () => {
  const other = String(addTrack(db, { title: "Another", artist: "Someone" }));
  const stranger = String(addTrack(db, { title: "Third", artist: "Nobody Yet" }));
  // A play is recorded before anyone hears it started, which gives a file its song.
  for (const id of [other, stranger]) play(null, LATER, { trackId: id });
  const played = (id: string, startedAt: number) =>
    artistPlayedBefore(db, { trackId: id, startedAt })?.played;
  assert.equal(played(other, LATER), true);
  assert.equal(played(other, AT), false);
  assert.equal(played(stranger, LATER), false);
  assert.equal(played("yt:never", LATER), undefined);
  const untagged = String(addTrack(db, { title: "Fourth", artist: "Unknown Artist" }));
  play(null, LATER, { trackId: untagged });
  assert.equal(played(untagged, LATER), undefined);
  // A streamed song of an artist known from a file, by its own credit.
  recordPlay(
    db,
    {
      trackId: "yt:stream",
      context: null,
      startedAt: LATER,
      listenedMs: 0,
      durationMs: 1,
      endReason: "interrupted",
      counted: false,
      source: "phone",
    },
    false,
    {
      videoId: "stream",
      title: "Streamed",
      artists: ["Someone", "Guest"],
      album: null,
      albumId: null,
      durationMs: 1,
      artworkUrl: null,
      explicit: false,
    },
  );
  assert.equal(played("yt:stream", LATER), true);
  assert.equal(played("yt:stream", AT), false);
});
