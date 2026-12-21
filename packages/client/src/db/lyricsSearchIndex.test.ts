/// <reference types="node" />
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";

import { normalizeTrack } from "@wave/core";
import { desc, eq, sql } from "drizzle-orm";

import type { IndexedTrack } from "../types.ts";
import { creditSplits } from "./credits.ts";
import {
  keepLyricsSearchText,
  selectLyricsCandidates,
  selectLyricsSearchChange,
  selectLyricsIndexPage,
  selectLyricsSearchText,
  selectStaleLyricsIndexPage,
} from "./lyricsSearchIndex.ts";
import { saveBatch } from "./save.ts";
import { deleteTracksById } from "./tracks.ts";
import * as schema from "./schema.ts";
import {
  openTestDatabase,
  reopenTestDatabase,
  traceQueries,
  type TestDatabase,
} from "./testDatabase.ts";

let db: TestDatabase;

beforeEach(async () => {
  db = await openTestDatabase();
});

const file = (title: string): IndexedTrack => ({
  ...normalizeTrack({
    path: `/Music/${title}.mp3`,
    title,
    artist: "Artist",
    album: "Album",
    durationMs: 200_000,
  }),
  sizeBytes: 1_000,
  modifiedAt: 1,
  sampleRate: null,
  bitrateKbps: null,
  artworkHash: null,
  hasLyrics: true,
  explicit: "unknown",
  videoId: null,
});

const saveTrack = (title: string): number => {
  saveBatch(db, creditSplits(), [file(title)], [], [], 1_000);
  return db
    .select({ id: schema.tracks.id })
    .from(schema.tracks)
    .orderBy(desc(schema.tracks.id))
    .get()!.id;
};

describe("local lyrics search index", () => {
  test("long lyrics keep one word insert and phrase positions across the whole song", () => {
    const id = saveTrack("Long");
    const text = "verse ".repeat(999) + "last chorus";
    const { queries } = traceQueries(db, () => keepLyricsSearchText(db, id, text));
    assert.equal(queries.filter((q) => /insert into lyrics_search_words/i.test(q.sql)).length, 1);
    assert.deepEqual(selectLyricsCandidates(db, "verse last chorus"), [
      { trackId: id, lyrics: text },
    ]);
  });
  test("the token index narrows phrase candidates with punctuation and diacritics folded", () => {
    const id = saveTrack("Trem bala");
    keepLyricsSearchText(db, id, "Trem-Balá!\nOther line");

    assert.deepEqual(selectLyricsCandidates(db, "trem bala"), [
      { trackId: id, lyrics: "Trem-Balá!\nOther line" },
    ]);
    assert.deepEqual(selectLyricsCandidates(db, "bala trem"), []);
  });

  test("a phrase repeated in a chorus finds its song once", () => {
    const id = saveTrack("Chorus");
    const lyrics = "I love you\nyes I love you\nI love you";
    keepLyricsSearchText(db, id, lyrics);

    assert.deepEqual(selectLyricsCandidates(db, "i love"), [{ trackId: id, lyrics }]);
  });

  test("a common word hands Search at most 100 songs", () => {
    saveBatch(
      db,
      creditSplits(),
      Array.from({ length: 101 }, (_, n) => file(`Song ${n}`)),
      [],
      [],
      1_000,
    );
    for (const { id } of db.select({ id: schema.tracks.id }).from(schema.tracks).all())
      keepLyricsSearchText(db, id, "love\nlove");

    assert.equal(selectLyricsCandidates(db, "love").length, 100);
  });

  test("background pages include only songs with lyrics that have no index row", () => {
    const first = saveTrack("First");
    const second = saveTrack("Second");
    keepLyricsSearchText(db, first, "first line");

    assert.deepEqual(selectLyricsIndexPage(db, 0, 20), [
      { id: second, path: "/Music/Second.mp3", hasLyrics: true },
    ]);
  });

  test("a song whose lyrics read as empty is checked once and leaves the background pages", () => {
    const id = saveTrack("Blank");
    keepLyricsSearchText(db, id, "  ");

    assert.deepEqual(selectLyricsIndexPage(db, 0, 20), []);
    assert.deepEqual(selectLyricsCandidates(db, "blank"), []);
    keepLyricsSearchText(db, id, "now it has words");
    assert.equal(selectLyricsCandidates(db, "has words")[0]?.trackId, id);
  });

  test("refresh replaces text, no text removes it, and deleting a track cascades", () => {
    const id = saveTrack("First");
    keepLyricsSearchText(db, id, "old phrase");
    keepLyricsSearchText(db, id, "new phrase");
    assert.equal(selectLyricsSearchText(db, id), "new phrase");
    assert.deepEqual(selectLyricsCandidates(db, "old phrase"), []);
    keepLyricsSearchText(db, id, null);
    assert.equal(selectLyricsSearchText(db, id), null);
    assert.deepEqual(selectLyricsCandidates(db, "new phrase"), []);

    keepLyricsSearchText(db, id, "new phrase");
    deleteTracksById(db, [id]);
    assert.equal(selectLyricsSearchText(db, id), null);
    assert.deepEqual(selectLyricsCandidates(db, "new phrase"), []);
  });

  test("a rescan of a file whose lyrics didn't change leaves its index rows untouched", () => {
    const id = saveTrack("Same");
    const lyrics = "Every word of a long verse\nand the chorus again";
    keepLyricsSearchText(db, id, lyrics);
    const changes = () => db.get<{ n: number }>(sql`SELECT total_changes() AS n`).n;
    const before = changes();

    keepLyricsSearchText(db, id, `${lyrics}\n`);

    assert.equal(changes(), before);
    assert.deepEqual(selectLyricsCandidates(db, "long verse"), [{ trackId: id, lyrics }]);
  });

  test("lyrics stay indexed across a database reopen", async () => {
    const id = saveTrack("Persistent");
    keepLyricsSearchText(db, id, "keep this phrase");
    db = await reopenTestDatabase(db);

    assert.equal(selectLyricsSearchText(db, id), "keep this phrase");
    assert.equal(selectLyricsCandidates(db, "keep this phrase")[0]?.trackId, id);
  });

  test("synced lyrics are kept as LRC and found by their words alone, as plain lyrics are", () => {
    const synced = saveTrack("Synced");
    const plain = saveTrack("Plain");
    const lrc = "[00:12.400]Oh, a tarde cai\n[01:42.150]Que amar é um deserto";
    keepLyricsSearchText(db, synced, lrc);
    keepLyricsSearchText(db, plain, "Oh, a tarde cai\nQue amar é um deserto");
    const words = (id: number) =>
      db
        .all<{ word: string }>(
          sql`SELECT word FROM lyrics_search_words WHERE track_id = ${id} ORDER BY position`,
        )
        .map(({ word }) => word);

    assert.equal(selectLyricsSearchText(db, synced), lrc);
    assert.deepEqual(words(synced), words(plain));
    assert.deepEqual(
      selectLyricsCandidates(db, "amar e um deserto").map(({ trackId }) => trackId),
      [synced, plain],
    );
    assert.deepEqual(selectLyricsCandidates(db, "01 42"), []);
  });

  test("rows written before lyrics kept their times stay found and are read once more", () => {
    const old = saveTrack("Old");
    keepLyricsSearchText(db, old, "Oh, a tarde cai");
    db.run(sql`UPDATE lyrics_search_index SET version = 0`);

    assert.deepEqual(selectLyricsCandidates(db, "tarde cai"), [
      { trackId: old, lyrics: "Oh, a tarde cai" },
    ]);
    assert.deepEqual(selectLyricsIndexPage(db, 0, 20), [
      { id: old, path: "/Music/Old.mp3", hasLyrics: true },
    ]);
    // Re-read as the same plain lyrics: the row is current now and leaves the pages.
    keepLyricsSearchText(db, old, "Oh, a tarde cai");
    assert.deepEqual(selectLyricsIndexPage(db, 0, 20), []);
    assert.equal(selectLyricsCandidates(db, "tarde cai")[0]?.trackId, old);
  });

  test("a re-read that only adds line times keeps the song's word rows as they are", () => {
    const id = saveTrack("Timed");
    keepLyricsSearchText(db, id, "Oh, a tarde cai\nQue amar é um deserto");
    db.run(sql`UPDATE lyrics_search_index SET version = 0`);
    const lrc = "[00:12.400]Oh, a tarde cai\n[01:42.150]Que amar é um deserto";
    const rows = () =>
      db.all(sql`SELECT rowid, position, word FROM lyrics_search_words WHERE track_id = ${id}`);
    const before = rows();

    const { queries } = traceQueries(db, () => keepLyricsSearchText(db, id, lrc));

    assert.deepEqual(
      queries.filter((q) => /(insert into|delete from) lyrics_search_words/i.test(q.sql)),
      [],
    );
    assert.deepEqual(rows(), before);
    assert.equal(selectLyricsSearchText(db, id), lrc);
    assert.deepEqual(selectLyricsIndexPage(db, 0, 20), []);
    assert.deepEqual(selectLyricsCandidates(db, "tarde cai"), [{ trackId: id, lyrics: lrc }]);
  });

  test("a re-read whose words changed writes the song's words again", () => {
    const shorter = saveTrack("Shorter");
    const longer = saveTrack("Longer");
    keepLyricsSearchText(db, shorter, "one two three four");
    keepLyricsSearchText(db, longer, "one two three");
    db.run(sql`UPDATE lyrics_search_index SET version = 0`);
    const words = (id: number) =>
      db
        .all<{ position: number; word: string }>(
          sql`SELECT position, word FROM lyrics_search_words WHERE track_id = ${id} ORDER BY position`,
        )
        .map(({ position, word }) => `${position}:${word}`);

    keepLyricsSearchText(db, shorter, "[00:01.00]one two three");
    keepLyricsSearchText(db, longer, "[00:01.00]one two three four");

    assert.deepEqual(words(shorter), ["0:one", "1:two", "2:three"]);
    assert.deepEqual(words(longer), ["0:one", "1:two", "2:three", "3:four"]);
    assert.deepEqual(
      selectLyricsCandidates(db, "three four").map(({ trackId }) => trackId),
      [longer],
    );
  });

  test("a read says what a write would change, and the write given it does just that (#2467)", () => {
    const timed = saveTrack("Timed");
    const reworded = saveTrack("Reworded");
    const fresh = saveTrack("Fresh");
    keepLyricsSearchText(db, timed, "Oh, a tarde cai\nQue amar é um deserto");
    keepLyricsSearchText(db, reworded, "one two three");
    db.run(sql`UPDATE lyrics_search_index SET version = 0`);
    const lrc = "[00:12.400]Oh, a tarde cai\n[01:42.150]Que amar é um deserto";
    const wordRows = () =>
      db.all(sql`SELECT rowid, track_id, position, word FROM lyrics_search_words`);

    assert.equal(selectLyricsSearchChange(db, timed, lrc), "text", "only line times were added");
    assert.equal(selectLyricsSearchChange(db, reworded, "[00:01.00]one three two"), "all");
    assert.equal(selectLyricsSearchChange(db, reworded, "[00:01.00]one two three four"), "all");
    assert.equal(selectLyricsSearchChange(db, fresh, "new song"), "all", "not indexed yet");
    assert.equal(selectLyricsSearchChange(db, timed, null), "all", "removing it");

    const before = wordRows();
    const { queries } = traceQueries(db, () => keepLyricsSearchText(db, timed, lrc, "text"));
    assert.deepEqual(
      queries.map((q) => q.sql.split(" ")[0]!.toUpperCase()),
      ["UPDATE"],
      "the write reads nothing and leaves the words alone",
    );
    assert.deepEqual(wordRows(), before);
    assert.equal(selectLyricsSearchText(db, timed), lrc);
    assert.equal(selectLyricsSearchChange(db, timed, lrc), "none", "written at this version");
    assert.equal(selectLyricsSearchChange(db, timed, ` ${lrc}\n`), "none", "trimmed as written");

    keepLyricsSearchText(db, reworded, "[00:01.00]one three two", "all");
    assert.deepEqual(
      selectLyricsCandidates(db, "three two").map(({ trackId }) => trackId),
      [reworded],
    );
  });

  test("a song with no words, read again with times, keeps its empty row", () => {
    const id = saveTrack("Instrumental");
    keepLyricsSearchText(db, id, "...");
    db.run(sql`UPDATE lyrics_search_index SET version = 0`);
    assert.equal(selectLyricsSearchChange(db, id, "[00:01.00]..."), "text");
  });

  test("a Library song that lost its file is found by the stale-index sweep", () => {
    const id = saveTrack("Missing file");
    keepLyricsSearchText(db, id, "old local lyric");
    db.update(schema.tracks).set({ path: null }).where(eq(schema.tracks.id, id)).run();

    assert.deepEqual(selectStaleLyricsIndexPage(db, 0, 20), [{ id, path: null, hasLyrics: true }]);
  });
});
