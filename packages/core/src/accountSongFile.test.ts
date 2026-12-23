import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { fileOfAccountSong, recordingKey, type AccountSongFile } from "./index.ts";

const key = (title: string, trackNumber: number | null, album = "OK Computer") =>
  recordingKey({ title, album, albumArtist: "Radiohead", discNumber: null, trackNumber });

const song = (recordingKeyOf: string, durationMs = 259_000) => ({
  recordingKey: recordingKeyOf,
  durationMs,
  changedAt: 2_000,
  phoneId: "a",
});

const file = (
  recordingKeyOf: string,
  overrides: Partial<AccountSongFile<number>> = {},
): AccountSongFile<number> => ({
  id: 1,
  recordingKey: recordingKeyOf,
  durationMs: 259_000,
  sameSong: false,
  removed: null,
  ...overrides,
});

const byA = { changedAt: 1_000, phoneId: "a" };

describe("fileOfAccountSong", () => {
  test("a song given its track number is the file without one, and takes its key once the old one left", () => {
    const numbered = song(key("Lucky", 11));
    assert.deepEqual(fileOfAccountSong(numbered, [file(key("Lucky", null))]), {
      ids: [1],
      takesKey: false,
    });
    assert.deepEqual(fileOfAccountSong(numbered, [file(key("Lucky", null), { removed: byA })]), {
      ids: [1],
      takesKey: true,
    });
  });

  test("a corrected number or title is the file whose key the same phone took out before", () => {
    const wrongNumber = file(key("Lucky", 10), { removed: byA });
    assert.deepEqual(fileOfAccountSong(song(key("Lucky", 11)), [wrongNumber])?.takesKey, true);
    const wrongTitle = file(key("Lukcy", 11), { removed: byA });
    assert.deepEqual(fileOfAccountSong(song(key("Lucky", 11)), [wrongTitle])?.takesKey, true);
    // By another phone, after the song was put in, or still in the account: not a retag.
    for (const removed of [
      { changedAt: 1_000, phoneId: "b" },
      { ...byA, changedAt: 3_000 },
      null,
    ]) {
      assert.equal(fileOfAccountSong(song(key("Lucky", 11)), [{ ...wrongNumber, removed }]), null);
      assert.equal(fileOfAccountSong(song(key("Lucky", 11)), [{ ...wrongTitle, removed }]), null);
    }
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

  test("a file with the song's own key comes first, and files that fit alike leave it untold", () => {
    const own = file(key("Lucky", 11), { id: 2 });
    assert.deepEqual(
      fileOfAccountSong(song(key("Lucky", 11)), [file(key("Lucky", null), { removed: byA }), own]),
      { ids: [2], takesKey: false },
    );
    const untold = [file(key("Untitled", 3)), file(key("Untitled", 7), { id: 2 })];
    assert.equal(fileOfAccountSong(song(key("Untitled", null)), untold), null);
    // Two copies with one key are one song.
    const copies = [file(key("Lucky", null)), file(key("Lucky", null), { id: 2 })];
    assert.deepEqual(fileOfAccountSong(song(key("Lucky", 11)), copies)?.ids, [1, 2]);
  });
});
