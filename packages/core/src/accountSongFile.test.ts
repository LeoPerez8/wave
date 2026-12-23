import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  fileOfAccountSong,
  recordingKey,
  type AccountSong,
  type AccountSongFile,
} from "./index.ts";

const key = (title: string, trackNumber: number | null, album = "OK Computer") =>
  recordingKey({ title, album, albumArtist: "Radiohead", discNumber: null, trackNumber });

const song = (recordingKeyOf: string, overrides: Partial<AccountSong> = {}): AccountSong => ({
  recordingKey: recordingKeyOf,
  durationMs: 259_000,
  videoId: null,
  changedAt: 2_000,
  phoneId: "a",
  ...overrides,
});

const file = (
  recordingKeyOf: string,
  overrides: Partial<AccountSongFile<number>> = {},
): AccountSongFile<number> => ({
  id: 1,
  recordingKey: recordingKeyOf,
  durationMs: 259_000,
  videoId: null,
  sameSong: false,
  account: null,
  ...overrides,
});

/** A phone took the file's key out of the account, or has it there. */
const removedByA = { deleted: true, changedAt: 1_000, phoneId: "a" };
const heldByB = { deleted: false, changedAt: 1_000, phoneId: "b" };

describe("fileOfAccountSong", () => {
  test("a song given its track number is the file without one, and takes its key once the old one left", () => {
    const numbered = song(key("Lucky", 11));
    assert.deepEqual(fileOfAccountSong(numbered, [file(key("Lucky", null))]), {
      ids: [1],
      takesKey: false,
    });
    assert.deepEqual(
      fileOfAccountSong(numbered, [file(key("Lucky", null), { account: removedByA })]),
      {
        ids: [1],
        takesKey: true,
      },
    );
  });

  test("another place, title or album is a retag only for the same video", () => {
    const video = { videoId: "lucky" };
    const numbered = song(key("Lucky", 11), video);
    const before = [
      file(key("Lucky", 10), { ...video, account: removedByA }),
      file(key("Lukcy", 11), { ...video, account: removedByA }),
      file(key("Lucky", 11, "Best Of"), { ...video, account: removedByA }),
    ];
    for (const each of before) {
      assert.deepEqual(fileOfAccountSong(numbered, [each]), { ids: [1], takesKey: true });
      // A song deleted and another added in its place, or beside it, read alike.
      assert.equal(fileOfAccountSong(song(numbered.recordingKey), [each]), null);
      assert.equal(fileOfAccountSong(numbered, [{ ...each, videoId: null }]), null);
      assert.equal(fileOfAccountSong(numbered, [{ ...each, videoId: "other" }]), null);
      // By another phone, after the song was put in, or still in the account: not a retag, so
      // only the album tells.
      const sameAlbum = each.recordingKey.startsWith(key("", null).slice(0, -1));
      for (const account of [
        { ...removedByA, phoneId: "b" },
        { ...removedByA, changedAt: 3_000 },
        heldByB,
        null,
      ])
        assert.deepEqual(
          fileOfAccountSong(numbered, [{ ...each, account }]),
          sameAlbum ? { ids: [1], takesKey: account?.deleted === true } : null,
        );
    }
    // One local song (Core's `linkSong`) or not, two songs of a title have two places.
    const intro = file(key("Intro", 1), { sameSong: true, account: removedByA });
    assert.equal(fileOfAccountSong(song(key("Intro", 7)), [intro]), null);
  });

  test("two phones' own numbers for one video on one album are one song, each keeping its key", () => {
    const video = { videoId: "lucky" };
    const theirs = song(key("Lucky", 11), video);
    const own = { ...video, account: heldByB };
    assert.deepEqual(fileOfAccountSong(theirs, [file(key("Lucky", 10), own)]), {
      ids: [1],
      takesKey: false,
    });
    // On another album it's that album's song, and one phone's two keys are two songs.
    assert.equal(fileOfAccountSong(theirs, [file(key("Lucky", 10, "Best Of"), own)]), null);
    const both = { ...own, account: { ...heldByB, phoneId: "a" } };
    assert.equal(fileOfAccountSong(theirs, [file(key("Lucky", 10), both)]), null);
  });

  test("another album, version, length or place on the album is another song", () => {
    const lucky = song(key("Lucky", 11));
    assert.equal(fileOfAccountSong(lucky, [file(key("Lucky", 11, "Help"))]), null);
    assert.equal(
      fileOfAccountSong(lucky, [file(key("Lucky", 11, "Help"), { sameSong: true })]),
      null,
    );
    assert.equal(fileOfAccountSong(lucky, [file(key("Lucky (Live)", null))]), null);
    assert.equal(
      fileOfAccountSong(lucky, [file(key("Lucky", null), { durationMs: 263_000 })]),
      null,
    );
    assert.equal(fileOfAccountSong(lucky, [file(key("Lucky", null), { durationMs: 0 })]), null);
    assert.equal(fileOfAccountSong(lucky, [file(key("Lucky", 3), { sameSong: true })]), null);
  });

  test("a song that fits a file as well as another of the account's does is not told", () => {
    const unnumbered = file(key("Intro", null), { account: removedByA });
    const [first, second] = [song(key("Intro", 1)), song(key("Intro", 7))];
    assert.equal(fileOfAccountSong(first, [unnumbered], [second]), null);
    // One in before the key was taken out may be the file's too.
    assert.equal(fileOfAccountSong(first, [unnumbered], [{ ...second, changedAt: 500 }]), null);
    assert.equal(fileOfAccountSong(first, [{ ...unnumbered, account: null }], [second]), null);
    // One of another length, title or album is not.
    for (const other of [
      { ...second, durationMs: 270_000 },
      song(key("Outro", 7)),
      song(key("Intro", 7, "Help")),
    ])
      assert.equal(fileOfAccountSong(first, [unnumbered], [other])?.takesKey, true);
    // The same video tells them apart.
    const video = { videoId: "intro" };
    assert.deepEqual(
      fileOfAccountSong({ ...first, ...video }, [{ ...unnumbered, ...video }], [second])?.ids,
      [1],
    );
  });

  test("a phone that has both songs in the account has two songs", () => {
    const own = file(key("Intro", null), { account: { ...heldByB, phoneId: "a" } });
    assert.equal(fileOfAccountSong(song(key("Intro", 1)), [own]), null);
    assert.deepEqual(fileOfAccountSong(song(key("Intro", 1)), [{ ...own, account: heldByB }]), {
      ids: [1],
      takesKey: false,
    });
  });

  test("a file with the song's own key comes first, and files that fit alike leave it untold", () => {
    const own = file(key("Lucky", 11), { id: 2 });
    assert.deepEqual(
      fileOfAccountSong(song(key("Lucky", 11)), [
        file(key("Lucky", null), { account: removedByA }),
        own,
      ]),
      { ids: [2], takesKey: false },
    );
    const untold = [file(key("Untitled", 3)), file(key("Untitled", 7), { id: 2 })];
    assert.equal(fileOfAccountSong(song(key("Untitled", null)), untold), null);
    // Two copies with one key are one song.
    const copies = [file(key("Lucky", null)), file(key("Lucky", null), { id: 2 })];
    assert.deepEqual(fileOfAccountSong(song(key("Lucky", 11)), copies)?.ids, [1, 2]);
    // Of other lengths, they may be two recordings.
    const two = copies.map((each, n) => ({ ...each, durationMs: 259_000 + n * 1_000 }));
    assert.equal(fileOfAccountSong(song(key("Lucky", 11)), two), null);
  });
});
