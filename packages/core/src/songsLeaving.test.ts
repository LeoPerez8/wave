import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { leavingSongEntry, songsLeaving } from "./index.ts";

describe("songsLeaving", () => {
  test("a removed song leaves the account with its playlist entries, each a tombstone, and keeps its star", () => {
    const removal = songsLeaving({
      removed: true,
      leaving: [
        {
          recordingKey: "lucky",
          star: { changedAt: 50, deleted: false },
          entries: [
            { id: "night-1", changedAt: 40 },
            { id: "drive-3", changedAt: 900 },
          ],
        },
      ],
      staying: [],
      account: [{ recordingKey: "lucky", changedAt: 700, deleted: false }],
      now: 100,
      phoneId: "me",
    });

    assert.deepEqual(removal, {
      songs: [{ id: "lucky", changedAt: 701, phoneId: "me", deleted: true }],
      // The star stays with its song.
      favorites: [],
      playlistEntries: [
        { id: "night-1", changedAt: 100, phoneId: "me", deleted: true },
        { id: "drive-3", changedAt: 901, phoneId: "me", deleted: true },
      ],
    });
  });

  test("a song another Track still has stays, as does a retagged Track's star while a staying Track is starred", () => {
    const leaving = [
      {
        recordingKey: "intro",
        star: { changedAt: 50, deleted: false },
        entries: [{ id: "e1", changedAt: 10 }],
      },
    ];
    const account = [{ recordingKey: "intro", changedAt: 20, deleted: false }];
    const base = { removed: false, leaving, account, now: 100, phoneId: "me" };

    assert.deepEqual(
      songsLeaving({ ...base, staying: [{ recordingKey: "intro", starred: true }] }),
      {
        songs: [],
        favorites: [],
        playlistEntries: [{ id: "e1", changedAt: 100, phoneId: "me", deleted: true }],
      },
    );
    // The Track staying isn't starred: the account's star was the leaving one's.
    assert.deepEqual(
      songsLeaving({ ...base, staying: [{ recordingKey: "intro", starred: false }] }).favorites,
      [{ id: "intro", changedAt: 100, phoneId: "me", deleted: true }],
    );
  });

  test("a song the account doesn't have, or has removed already, sends no tombstone", () => {
    const leaving = [{ recordingKey: "new", star: null, entries: [] }];
    const base = { removed: true, leaving, staying: [], now: 100, phoneId: "me" };

    assert.deepEqual(songsLeaving({ ...base, account: [] }).songs, []);
    assert.deepEqual(
      songsLeaving({ ...base, account: [{ recordingKey: "new", changedAt: 90, deleted: true }] })
        .songs,
      [],
    );
  });

  test("two Tracks retagged off one key send one song and one star", () => {
    const removal = songsLeaving({
      removed: false,
      leaving: [
        { recordingKey: "intro", star: { changedAt: 300, deleted: false }, entries: [] },
        { recordingKey: "intro", star: { changedAt: 50, deleted: false }, entries: [] },
      ],
      staying: [],
      account: [{ recordingKey: "intro", changedAt: 20, deleted: false }],
      now: 100,
      phoneId: "me",
    });

    assert.deepEqual(removal.songs, [
      { id: "intro", changedAt: 100, phoneId: "me", deleted: true },
    ]);
    assert.deepEqual(removal.favorites, [
      { id: "intro", changedAt: 301, phoneId: "me", deleted: true },
    ]);
  });
  test("a removed Track never takes its star off the account, starred Track staying or not", () => {
    const leaving = [
      { recordingKey: "intro", star: { changedAt: 50, deleted: false }, entries: [] },
    ];
    for (const staying of [[], [{ recordingKey: "intro", starred: false }]]) {
      const removal = songsLeaving({
        removed: true,
        leaving,
        staying,
        account: [{ recordingKey: "intro", changedAt: 20, deleted: false }],
        now: 100,
        phoneId: "me",
      });
      assert.deepEqual(removal.favorites, []);
    }
  });

  test("a removed Track unstarred since the last push takes the star off the account, unless its song stays starred", () => {
    const unstarred = {
      recordingKey: "intro",
      star: { changedAt: 50, deleted: true },
      entries: [],
    };
    const base = {
      removed: true,
      account: [{ recordingKey: "intro", changedAt: 20, deleted: false }],
      now: 100,
      phoneId: "me",
    };

    assert.deepEqual(songsLeaving({ ...base, leaving: [unstarred], staying: [] }).favorites, [
      { id: "intro", changedAt: 100, phoneId: "me", deleted: true },
    ]);
    // Another Track of the song is starred, staying or leaving.
    assert.deepEqual(
      songsLeaving({
        ...base,
        leaving: [unstarred],
        staying: [{ recordingKey: "intro", starred: true }],
      }).favorites,
      [],
    );
    assert.deepEqual(
      songsLeaving({
        ...base,
        leaving: [
          unstarred,
          { recordingKey: "intro", star: { changedAt: 30, deleted: false }, entries: [] },
        ],
        staying: [],
      }).favorites,
      [],
    );
  });
});

describe("leavingSongEntry", () => {
  const lucky = {
    title: "Lucky",
    artist: "Radiohead",
    artists: ["Radiohead"],
    album: "OK Computer",
    durationMs: 259_000,
    explicit: false,
  };

  test("a song downloaded from YouTube Music becomes a YT Music entry of its video, which streams", () => {
    assert.deepEqual(leavingSongEntry({ ...lucky, videoId: "lucky-video", explicit: true }), {
      source: "stream",
      song: {
        videoId: "lucky-video",
        title: "Lucky",
        artists: ["Radiohead"],
        album: "OK Computer",
        durationMs: 259_000,
        artworkUrl: null,
        explicit: true,
      },
    });
  });

  test("a music video keeps its kind, so its entry still swaps for the original", () => {
    const entry = (videoType: "omv" | "ugc" | "video" | "song") =>
      leavingSongEntry({ ...lucky, videoId: "lucky-video", videoType });
    const kind = (videoType: "omv" | "ugc" | "video" | "song") => {
      const left = entry(videoType);
      return left.source === "stream" ? left.song.videoType : null;
    };
    assert.equal(kind("omv"), "MUSIC_VIDEO_TYPE_OMV");
    assert.equal(kind("ugc"), "MUSIC_VIDEO_TYPE_UGC");
    assert.equal(kind("video"), "MUSIC_VIDEO_TYPE_OMV");
    assert.equal(kind("song"), "MUSIC_VIDEO_TYPE_ATV");
  });

  test("the owner's own file becomes an unsearched entry with its title, artists, album and length", () => {
    assert.deepEqual(
      leavingSongEntry({
        ...lucky,
        videoId: null,
        artist: "Jay-Z & Linkin Park",
        artists: ["Jay-Z", "Linkin Park"],
      }),
      {
        source: "unsearched",
        song: {
          title: "Lucky",
          artists: ["Jay-Z", "Linkin Park"],
          album: "OK Computer",
          durationMs: 259_000,
          artworkUrl: null,
        },
      },
    );
  });

  test("what the Library didn't know stays unknown: no album, no length, the credit as its artist", () => {
    assert.deepEqual(
      leavingSongEntry({
        ...lucky,
        videoId: null,
        artists: [],
        album: "Unknown Album",
        durationMs: 0,
      }).song,
      { title: "Lucky", artists: ["Radiohead"], album: null, durationMs: null, artworkUrl: null },
    );
  });
});
