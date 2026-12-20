/// <reference types="node" />
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";

import { normalizeTrack } from "@wave/core";
import { eq } from "drizzle-orm";

import type { IndexedTrack } from "../types.ts";
import { creditSplits } from "./credits.ts";
import { pendingFileDeletions } from "./fileDeletions.ts";
import { recordPlay, selectFavoriteTrackIds, setFavorites } from "./playHistory.ts";
import { createPlaylist } from "./playlists.ts";
import {
  fixReplacementDuplicate,
  mergeDuplicateGroups,
  selectDuplicateCheckFiles,
  undoDuplicateMerges,
} from "./replacementDuplicates.ts";
import { saveBatch } from "./save.ts";
import * as schema from "./schema.ts";
import { openTestDatabase, type TestDatabase } from "./testDatabase.ts";

let db: TestDatabase;

beforeEach(async () => {
  db = await openTestDatabase();
});

const MP3 = "/Music/Arctic Monkeys/AM/Arctic Monkeys - 505.mp3";
const M4A = "/Music/Arctic Monkeys/AM/Arctic Monkeys - 505.m4a";

const file = (path: string, patch: Partial<IndexedTrack> = {}): IndexedTrack => ({
  ...normalizeTrack({
    path,
    title: "505",
    artist: "Arctic Monkeys",
    album: "Favourite Worst Nightmare",
    durationMs: 253_000,
  }),
  sizeBytes: 10_120_000,
  modifiedAt: 0,
  sampleRate: 44_100,
  bitrateKbps: 320,
  artworkHash: null,
  hasLyrics: true,
  explicit: "clean",
  ...patch,
});

const save = (tracks: readonly IndexedTrack[]) => saveBatch(db, creditSplits(), tracks, [], [], 1);

const idOf = (path: string): number =>
  db.select({ id: schema.tracks.id }).from(schema.tracks).where(eq(schema.tracks.path, path)).get()!
    .id;

const songs = () =>
  db
    .select({
      id: schema.tracks.id,
      path: schema.tracks.path,
      bitrateKbps: schema.tracks.bitrateKbps,
      fileName: schema.tracks.fileName,
    })
    .from(schema.tracks)
    .all();

/** The Oct-18 leftover: the MP3 with its history, and the M4A copy freeing space as a bare second song. */
const leftTwice = () => {
  save([file(MP3), file(M4A, { bitrateKbps: 128, sizeBytes: 4_050_000, hasLyrics: false })]);
  const mp3 = idOf(MP3);
  setFavorites(db, [mp3], true, 1);
  const indie = createPlaylist(db, "Indie", [{ source: "library", trackId: mp3 }], 1).playlistId;
  play(mp3, 5);
  return { mp3, m4a: idOf(M4A), indie };
};

const play = (trackId: number, startedAt: number) =>
  recordPlay(db, {
    trackId: String(trackId),
    startedAt,
    listenedMs: 253_000,
    durationMs: 253_000,
    endReason: "completed",
    counted: true,
    context: null,
    source: "phone",
  });

/** What the check read of Track [id]: its file, star and playlists (`selectDuplicateCheckFiles`). */
const checked = (id: number) => {
  const found = selectDuplicateCheckFiles(db).find((song) => song.id === id)!;
  return { id, path: found.path, favorite: found.favorite, playlists: found.playlists };
};

const liveEntries = () =>
  db
    .select({ playlistId: schema.playlistItems.playlistId, trackId: schema.playlistItems.trackId })
    .from(schema.playlistItems)
    .where(eq(schema.playlistItems.deleted, false))
    .orderBy(schema.playlistItems.playlistId)
    .all();

describe("the files the duplicate check looks at", () => {
  test("every file, with its recording, whether Wave downloaded it and its Track's star, plays and playlists", () => {
    const { mp3, m4a, indie } = leftTwice();
    play(mp3, 6);
    const rock = createPlaylist(db, "Rock", [{ source: "library", trackId: mp3 }], 1).playlistId;
    save([file("/Music/b.flac", { title: "Lossless" })]);
    const flac = idOf("/Music/b.flac");
    db.update(schema.tracks).set({ videoId: "abc" }).where(eq(schema.tracks.id, m4a)).run();
    assert.deepEqual(
      selectDuplicateCheckFiles(db).map((song) => [
        song.id,
        song.path,
        song.title,
        song.artists,
        song.durationMs,
        song.favorite,
        song.plays,
        song.playlists,
        song.recordingKey !== null,
        song.downloaded,
      ]),
      [
        [mp3, MP3, "505", ["Arctic Monkeys"], 253_000, true, 2, [indie, rock], true, false],
        // A file of a starred song is starred (`stars.ts`): both copies are one song.
        [m4a, M4A, "505", ["Arctic Monkeys"], 253_000, true, 0, [], true, true],
        [flac, "/Music/b.flac", "Lossless", ["Arctic Monkeys"], 253_000, false, 0, [], true, false],
      ],
    );
  });
});

describe("putting a song left twice back to one", () => {
  test("the Track with the history takes the M4A; the bare one goes and the MP3 is recorded to go", () => {
    const { mp3, m4a } = leftTwice();
    assert.equal(
      fixReplacementDuplicate(
        db,
        creditSplits(),
        { keep: checked(mp3), drop: checked(m4a), path: M4A, deleted: MP3, merge: null },
        2,
      ),
      true,
    );
    assert.deepEqual(songs(), [
      { id: mp3, path: M4A, bitrateKbps: 128, fileName: "Arctic Monkeys - 505.m4a" },
    ]);
    assert.deepEqual(selectFavoriteTrackIds(db), [mp3]);
    assert.deepEqual(
      db.select({ trackId: schema.playlistItems.trackId }).from(schema.playlistItems).all(),
      [{ trackId: mp3 }],
    );
    assert.deepEqual(
      db.select({ trackId: schema.playEvents.trackId }).from(schema.playEvents).all(),
      [{ trackId: mp3 }],
    );
    assert.deepEqual(pendingFileDeletions(db), [MP3]);
  });

  test("kept on the old file, only the bare Track goes and the new file is recorded to go", () => {
    const { mp3, m4a } = leftTwice();
    fixReplacementDuplicate(
      db,
      creditSplits(),
      { keep: checked(mp3), drop: checked(m4a), path: MP3, deleted: M4A, merge: null },
      2,
    );
    assert.deepEqual(songs(), [
      { id: mp3, path: MP3, bitrateKbps: 320, fileName: "Arctic Monkeys - 505.mp3" },
    ]);
    assert.deepEqual(pendingFileDeletions(db), [M4A]);
  });

  test("a Library changed since the check read it is left as it is", () => {
    const { mp3, m4a } = leftTwice();
    const [keep, drop] = [checked(mp3), checked(m4a)];
    // A scan moved the bare song meanwhile.
    db.update(schema.tracks)
      .set({ path: "/Music/moved.m4a" })
      .where(eq(schema.tracks.id, m4a))
      .run();
    assert.equal(
      fixReplacementDuplicate(
        db,
        creditSplits(),
        { keep, drop, path: M4A, deleted: MP3, merge: null },
        2,
      ),
      false,
    );
    assert.equal(songs().length, 2);
    assert.deepEqual(pendingFileDeletions(db), []);
  });

  test("both Tracks with history merge: either's star, all plays, entries named once", () => {
    const { mp3, m4a, indie } = leftTwice();
    // The bare song picked up a play, and entries in Indie (already holding the MP3) and Gym.
    play(m4a, 9);
    db.insert(schema.playlistItems)
      .values({ playlistId: indie, trackId: m4a, orderKey: "z", addedAt: 3, changedAt: 3 })
      .run();
    const gym = createPlaylist(db, "Gym", [{ source: "library", trackId: m4a }], 3).playlistId;
    setFavorites(db, [mp3], false, 4);
    setFavorites(db, [m4a], true, 4);
    const merge = { star: true, movePlays: true, repoint: [gym], remove: [indie] };
    assert.equal(
      fixReplacementDuplicate(
        db,
        creditSplits(),
        { keep: checked(mp3), drop: checked(m4a), path: M4A, deleted: MP3, merge },
        5,
      ),
      true,
    );
    assert.deepEqual(
      songs().map((song) => [song.id, song.path]),
      [[mp3, M4A]],
    );
    assert.deepEqual(selectFavoriteTrackIds(db), [mp3]);
    assert.deepEqual(
      db.select({ trackId: schema.playEvents.trackId }).from(schema.playEvents).all(),
      [{ trackId: mp3 }, { trackId: mp3 }],
    );
    assert.deepEqual(liveEntries(), [
      { playlistId: indie, trackId: mp3 },
      { playlistId: gym, trackId: mp3 },
    ]);
  });

  test("history that changed since the check read it leaves the pair as it is", () => {
    const { mp3, m4a } = leftTwice();
    const [keep, drop] = [checked(mp3), checked(m4a)];
    createPlaylist(db, "Gym", [{ source: "library", trackId: m4a }], 3);
    assert.equal(
      fixReplacementDuplicate(
        db,
        creditSplits(),
        { keep, drop, path: M4A, deleted: MP3, merge: null },
        5,
      ),
      false,
    );
    assert.equal(songs().length, 2);
  });
});

describe("Library Health's merge before the trash request", () => {
  const history = () => ({
    plays: db
      .select({ id: schema.playEvents.id, trackId: schema.playEvents.trackId })
      .from(schema.playEvents)
      .orderBy(schema.playEvents.id)
      .all(),
    entries: db
      .select({
        id: schema.playlistItems.id,
        trackId: schema.playlistItems.trackId,
        deleted: schema.playlistItems.deleted,
      })
      .from(schema.playlistItems)
      .orderBy(schema.playlistItems.id)
      .all(),
    favorites: selectFavoriteTrackIds(db),
  });

  test("the copy that stays takes the plays and entries, and the undo puts every row back", () => {
    const { mp3, m4a, indie } = leftTwice();
    // Both copies are in Rock; the MP3 alone is in Indie.
    const rock = createPlaylist(
      db,
      "Rock",
      [
        { source: "library", trackId: mp3 },
        { source: "library", trackId: m4a },
      ],
      1,
    ).playlistId;
    const before = history();
    const done = mergeDuplicateGroups(
      db,
      [
        {
          keep: checked(m4a),
          drop: [
            {
              copy: checked(mp3),
              merge: { star: false, movePlays: true, repoint: [indie], remove: [rock] },
            },
          ],
        },
      ],
      2,
    );
    assert.deepEqual(done.merged, [0]);
    assert.deepEqual(
      liveEntries().map((entry) => entry.trackId),
      [m4a, m4a],
    );
    assert.deepEqual(
      history().plays.map((p) => p.trackId),
      [m4a],
    );
    // Nothing leaves the Library before Android answers.
    assert.equal(songs().length, 2);

    undoDuplicateMerges(db, done.moved, 3);
    assert.deepEqual(history(), before);
  });

  test("a star the merge gave is taken back by the undo", () => {
    save([file("/Music/a.mp3", { title: "A" }), file("/Music/b.mp3", { title: "B" })]);
    const [a, b] = [idOf("/Music/a.mp3"), idOf("/Music/b.mp3")];
    setFavorites(db, [b], true, 1);
    const done = mergeDuplicateGroups(
      db,
      [
        {
          keep: checked(a),
          drop: [
            { copy: checked(b), merge: { star: true, movePlays: false, repoint: [], remove: [] } },
          ],
        },
      ],
      2,
    );
    assert.deepEqual(selectFavoriteTrackIds(db), [a, b]);
    undoDuplicateMerges(db, done.moved, 3);
    assert.deepEqual(selectFavoriteTrackIds(db), [b]);
  });

  test("a star the kept copy once had keeps its date through the merge's undo", () => {
    save([file("/Music/a.mp3", { title: "A" }), file("/Music/b.mp3", { title: "B" })]);
    const [a, b] = [idOf("/Music/a.mp3"), idOf("/Music/b.mp3")];
    // A was starred at 1 and unstarred since; B is starred at 5.
    setFavorites(db, [a], true, 1);
    setFavorites(db, [a], false, 2);
    setFavorites(db, [b], true, 5);
    const stars = () =>
      db
        .select({
          songId: schema.songStars.songId,
          addedAt: schema.songStars.addedAt,
          deleted: schema.songStars.deleted,
        })
        .from(schema.songStars)
        .orderBy(schema.songStars.songId)
        .all();
    const before = stars();
    const done = mergeDuplicateGroups(
      db,
      [
        {
          keep: checked(a),
          drop: [
            { copy: checked(b), merge: { star: true, movePlays: false, repoint: [], remove: [] } },
          ],
        },
      ],
      6,
    );
    assert.deepEqual(selectFavoriteTrackIds(db), [a, b]);
    undoDuplicateMerges(db, done.moved, 7);
    assert.deepEqual(stars(), before);
  });

  test("a group changed since the page read it is left as it is", () => {
    const { mp3, m4a, indie } = leftTwice();
    const [keep, drop] = [checked(m4a), checked(mp3)];
    // Another playlist took the MP3 meanwhile.
    createPlaylist(db, "Gym", [{ source: "library", trackId: mp3 }], 1);
    const before = history();
    const done = mergeDuplicateGroups(
      db,
      [
        {
          keep,
          drop: [
            { copy: drop, merge: { star: false, movePlays: true, repoint: [indie], remove: [] } },
          ],
        },
      ],
      2,
    );
    assert.deepEqual(done, { merged: [], moved: [] });
    assert.deepEqual(history(), before);
  });
});
