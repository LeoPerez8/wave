import assert from "node:assert/strict";
import { test } from "node:test";
import { sql } from "drizzle-orm";
import { createPlaylist } from "./playlists.ts";
import { songArtwork } from "./songArtwork.ts";
import { openTestDatabase } from "./testDatabase.ts";
import { linkToSong, streamCandidate } from "./songs.ts";

const row = { videoId: "video", title: "Song", album: "Album", artist: "Band" };
const stream = {
  ...row,
  artists: ["Band"],
  albumId: null,
  durationMs: null,
  explicit: false,
  artworkUrl: null,
};

test("a skipped stream does not qualify, a counted play recovers earlier art after a sparse replay", async () => {
  const db = await openTestDatabase();
  const { candidate, credit } = streamCandidate(stream, null);
  const { songId } = linkToSong(db, candidate, credit);
  const play = (time: number, counted: number, artworkUrl: string | null) =>
    db.run(sql`INSERT INTO play_events (song_id, video_id, counted, started_at, listened_ms, end_reason, streamed_song)
       VALUES (${songId}, 'video', ${counted}, ${time}, 1000, 'completed', ${JSON.stringify({ ...stream, artworkUrl })})`);
  play(1, 0, "https://img/cover");
  assert.equal(songArtwork(db, row).eligible, false);
  play(2, 1, null);
  assert.deepEqual(songArtwork(db, { ...row, videoId: "song:" + songId }), {
    eligible: true,
    artworkUrl: "https://img/cover",
    videoId: "video",
  });
});

test("a starred song supplies its album cover, without borrowing the video or a namesake album", async () => {
  const db = await openTestDatabase();
  const { candidate, credit } = streamCandidate(
    { ...stream, artworkUrl: "https://img/cover" },
    null,
  );
  const { songId } = linkToSong(db, candidate, credit);
  db.run(
    sql`INSERT INTO song_stars (song_id, added_at, changed_at, phone_id) VALUES (${songId}, 1, 1, 'test')`,
  );
  const other = { title: "Other", artist: "Band", album: "Album" };
  assert.equal(songArtwork(db, { ...other, isAlbum: true }).eligible, true);
  assert.deepEqual(songArtwork(db, other), {
    eligible: false,
    artworkUrl: "https://img/cover",
    videoId: null,
  });
  assert.equal(songArtwork(db, { ...other, artist: "Different" }).artworkUrl, null);
  assert.equal(
    songArtwork(db, { title: "", artist: "", artworkUrl: "https://img/cover" }).eligible,
    true,
  );
});

test("an unplayed playlist song qualifies until removed", async () => {
  const db = await openTestDatabase();
  const { playlistId } = createPlaylist(db, "Drive", [{ source: "stream", song: stream }], 1);
  assert.equal(songArtwork(db, row).eligible, true);
  db.run(sql`UPDATE playlist_items SET deleted = 1 WHERE playlist_id = ${playlistId}`);
  assert.equal(songArtwork(db, row).eligible, false);
});

import { artworkReferences } from "./artworkExpiry.ts";

test("playlist and recent history protect covers, absent artists lose only old photos", async () => {
  const db = await openTestDatabase();
  createPlaylist(db, "Drive", [{ source: "stream", song: stream }], 1);
  db.run(
    sql`INSERT INTO artist_photos (artist_key,outcome,checked_at,path,thumb_path) VALUES ('old','found',1,'old.jpg','thumb.jpg'),('new','found',20,'new.jpg','thumb2.jpg')`,
  );
  const refs = artworkReferences(db, 10);
  assert.ok(refs.keys.has("v:video"));
  assert.deepEqual(refs.photos, ["new.jpg"]);
  db.run(sql`UPDATE playlist_items SET deleted=1`);
  assert.equal(artworkReferences(db, 10).keys.has("v:video"), false);
  const { candidate, credit } = streamCandidate(stream, null);
  const { songId } = linkToSong(db, candidate, credit);
  db.run(
    sql`INSERT INTO play_events (song_id,video_id,counted,started_at,listened_ms,end_reason) VALUES (${songId},'video',1,15,20000,'completed')`,
  );
  assert.ok(artworkReferences(db, 10).keys.has("v:video"));
  assert.equal(artworkReferences(db, 16).keys.has("v:video"), false);
});
