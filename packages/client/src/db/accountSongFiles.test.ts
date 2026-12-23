/// <reference types="node" />
import assert from "node:assert/strict";
import { test } from "node:test";

import { missingSongTrack, recordingKey } from "@wave/core";
import { sql } from "drizzle-orm";

import { selectAccountSongFiles } from "./accountSongFiles.ts";
import { linkSongs } from "./songs.ts";
import { addTrack, openTestDatabase, type TestDatabase } from "./testDatabase.ts";

interface Tags {
  readonly title: string;
  readonly album?: string;
  readonly trackNumber?: number;
  readonly videoId?: string;
}

const keyOf = ({ title, album, trackNumber }: Tags): string =>
  recordingKey({
    title,
    album: album ?? null,
    albumArtist: "Radiohead",
    discNumber: null,
    trackNumber: trackNumber ?? null,
  });

const addFile = (db: TestDatabase, tags: Tags): number => {
  const { videoId, ...track } = tags;
  const id = addTrack(db, { ...track, artist: "Radiohead", durationMs: 200_000 });
  db.run(sql`UPDATE tracks SET recording_key = ${keyOf(tags)}, video_id = ${videoId ?? null}
    WHERE id = ${id}`);
  return id;
};

/** A song another phone put in the account. */
const addAccountSong = (db: TestDatabase, tags: Tags): string => {
  const song = {
    title: tags.title,
    credit: "Radiohead",
    album: tags.album ?? null,
    albumArtist: "Radiohead",
    genre: null,
    releaseDate: null,
    year: null,
    trackNumber: tags.trackNumber ?? null,
    discNumber: null,
    durationMs: 200_000,
    videoId: tags.videoId ?? null,
    addedAt: 1,
  };
  assert.equal(missingSongTrack(song).title, tags.title);
  db.run(sql`INSERT INTO account_songs (recording_key, song, changed_at, phone_id, deleted, pushed)
    VALUES (${keyOf(tags)}, ${JSON.stringify(song)}, 1, 'other', 0, 1)`);
  return keyOf(tags);
};

/** The rows SQLite gives back while [read] runs. */
const rowsRead = (db: TestDatabase, read: () => unknown): number => {
  const { all } = db;
  let rows = 0;
  db.all = ((...args: Parameters<typeof all>) => {
    const found = all.apply(db, args);
    rows += found.length;
    return found;
  }) as typeof all;
  try {
    read();
  } finally {
    db.all = all;
  }
  return rows;
};

test("an account song is looked for among few songs, however many its album or artist has", async () => {
  for (const album of ["Everything", undefined]) {
    const read: number[] = [];
    for (const songs of [10, 80]) {
      const db = await openTestDatabase();
      const keys: string[] = [];
      for (let i = 1; i <= songs; i++) {
        const other = album === undefined ? `Song ${i} there` : `Song ${i}`;
        addFile(db, { title: `Song ${i}`, album });
        keys.push(addAccountSong(db, { title: other, album, trackNumber: i }));
      }
      linkSongs(db);
      const asked = keys.slice(0, 5);
      let found = 0;
      read.push(rowsRead(db, () => (found = selectAccountSongFiles(db, asked).size)));
      assert.equal(found, album === undefined ? 0 : 5);
    }
    assert.equal(read[0], read[1], `${album}: rows read with 10 songs and with 80`);
  }
});

test("a song another of the account's fits as well is left untold: by its title, and by its video", async () => {
  const album = "OK Computer";
  for (const others of [[], [{ title: "Lucky", album, trackNumber: 12 }]]) {
    const db = await openTestDatabase();
    const file = addFile(db, { title: "Lucky", album });
    const key = addAccountSong(db, { title: "Lucky", album, trackNumber: 11 });
    for (const other of others) addAccountSong(db, other);
    linkSongs(db);
    const found = selectAccountSongFiles(db, [key]).get(key);
    assert.deepEqual(found?.ids, others.length === 0 ? [file] : undefined);
  }
  for (const others of [[], [{ title: "Lucky Two", album, trackNumber: 12, videoId: "vLucky" }]]) {
    const db = await openTestDatabase();
    const file = addFile(db, { title: "Lucky", album, trackNumber: 10, videoId: "vLucky" });
    const key = addAccountSong(db, { title: "Luck", album, trackNumber: 11, videoId: "vLucky" });
    for (const other of others) addAccountSong(db, other);
    linkSongs(db);
    const found = selectAccountSongFiles(db, [key]).get(key);
    assert.deepEqual(found?.ids, others.length === 0 ? [file] : undefined);
  }
});
