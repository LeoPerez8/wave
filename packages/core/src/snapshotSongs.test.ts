import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  catalogueOf,
  readSnapshotSongVideoId,
  snapshotSongFind,
  snapshotSongNotice,
  snapshotSongOf,
  snapshotSongRef,
  snapshotSongSearch,
  snapshotSongVideoId,
  type YtSong,
} from "./index.ts";

const yt = (videoId: string, fields: Partial<YtSong> = {}): YtSong => ({
  videoId,
  title: "Night Drive",
  artists: ["Synth Lane", "Echo Park"],
  album: "Coastline",
  durationMs: 214_000,
  artworkUrl: null,
  explicit: false,
  videoType: "MUSIC_VIDEO_TYPE_ATV",
  ...fields,
});

const song = {
  title: "Night Drive (feat. Echo Park)",
  artist: "Synth Lane feat. Echo Park",
  album: "Coastline",
  durationMs: 215_000,
};

describe("snapshot songs", () => {
  test("rank by their song id, negated so it meets no file's", () => {
    const ref = snapshotSongRef(12);
    assert.deepEqual(ref, { kind: "library", id: -12 });
    assert.equal(snapshotSongOf(ref), 12);
    assert.equal(snapshotSongOf({ kind: "library", id: 12 }), null);
    assert.equal(snapshotSongOf({ kind: "yt", videoId: "abc" }), null);
  });

  test("go by a video id no YouTube video has until one is found", () => {
    const id = snapshotSongVideoId(12);
    assert.equal(readSnapshotSongVideoId(id), 12);
    assert.equal(readSnapshotSongVideoId("dQw4w9WgXcQ"), null);
    assert.equal(readSnapshotSongVideoId("song:x"), null);
    assert.equal(readSnapshotSongVideoId("song:0"), null);
  });

  test("are searched by their own credit, each artist apart", () => {
    assert.deepEqual(snapshotSongSearch(song), {
      title: "Night Drive (feat. Echo Park)",
      artists: ["Synth Lane", "Echo Park"],
      album: "Coastline",
      durationMs: 215_000,
    });
  });

  test("play the same recording: remaster notes and featured credits aside", () => {
    const found = snapshotSongFind(song, {
      ok: true,
      songs: [yt("live", { title: "Night Drive (Live)" }), yt("same", { title: "Night Drive" })],
    });
    assert.deepEqual(found, { kind: "found", song: yt("same", { title: "Night Drive" }) });
  });

  test("a live take or another length is not the song", () => {
    assert.deepEqual(
      snapshotSongFind(song, {
        ok: true,
        songs: [yt("live", { title: "Night Drive (Live)" }), yt("long", { durationMs: 300_000 })],
      }),
      { kind: "notFound" },
    );
  });

  test("a song of unknown length matches by title and artist", () => {
    assert.equal(
      snapshotSongFind({ ...song, durationMs: null }, { ok: true, songs: [yt("a")] }).kind,
      "found",
    );
  });

  test("a failed search finds nothing and isn't a no match", () => {
    assert.deepEqual(snapshotSongFind(song, { ok: false, reason: "offline" }), {
      kind: "failed",
      reason: "offline",
    });
  });

  test("say why nothing plays, in the app's language", () => {
    const en = catalogueOf("en");
    const pt = catalogueOf("pt-BR");
    assert.equal(
      snapshotSongNotice({ kind: "notFound" }, "Night Drive", en),
      "Wave couldn't find “Night Drive” on YouTube Music.",
    );
    assert.equal(
      snapshotSongNotice({ kind: "notFound" }, "Night Drive", pt),
      "O Wave não encontrou “Night Drive” no YouTube Music.",
    );
    assert.equal(
      snapshotSongNotice({ kind: "failed", reason: "offline" }, "x", en),
      en.library.offline,
    );
    assert.equal(
      snapshotSongNotice({ kind: "failed", reason: "failed" }, "x", pt),
      pt.library.noAnswerTryLater,
    );
    assert.equal(
      snapshotSongNotice({ kind: "failed", reason: "disabled" }, "x", en),
      en.library.ytMusicOffInSettings,
    );
  });
});
