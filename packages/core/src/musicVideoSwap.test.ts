import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  downloadedVideoType,
  entryVideoType,
  inferredTrackVideoType,
  isMusicVideo,
  readPlaylistImports,
  readPlaylistYtSong,
  recordedVideoType,
  resolveRecognizedSong,
  searchRecording,
  settleUnsearched,
  writePlaylistEntrySong,
  writePlaylistImports,
  type YtAlbumSong,
} from "./index.ts";

describe("video types", () => {
  it("records YouTube Music's kinds", () => {
    assert.equal(recordedVideoType("MUSIC_VIDEO_TYPE_ATV"), "song");
    assert.equal(recordedVideoType("MUSIC_VIDEO_TYPE_OMV"), "omv");
    assert.equal(recordedVideoType("MUSIC_VIDEO_TYPE_UGC"), "ugc");
    assert.equal(recordedVideoType("MUSIC_VIDEO_TYPE_PODCAST_EPISODE"), null);
    assert.equal(recordedVideoType(undefined), null);
  });

  it("infers a video for a file with a video id that came without an album", () => {
    assert.equal(inferredTrackVideoType({ videoType: null, albumless: "video" }), "video");
    assert.equal(inferredTrackVideoType({ videoType: null, albumless: "song" }), null);
    assert.equal(inferredTrackVideoType({ videoType: null, albumless: null }), null);
    assert.equal(inferredTrackVideoType({ videoType: "song", albumless: "video" }), "song");
  });

  it("infers an official video for an entry the video fallback matched", () => {
    assert.equal(entryVideoType({}, true), "omv");
    assert.equal(entryVideoType({}), null);
    assert.equal(entryVideoType({ videoType: "MUSIC_VIDEO_TYPE_ATV" }, true), "song");
  });

  it("counts official, user and inferred videos as music videos", () => {
    assert.deepEqual((["song", "omv", "ugc", "video", null] as const).map(isMusicVideo), [
      false,
      true,
      true,
      true,
      false,
    ]);
  });
});

describe("a download's video type", () => {
  const omv = { videoId: "omv", videoType: "MUSIC_VIDEO_TYPE_OMV" };

  it("is what YouTube said of the video it served", () => {
    assert.equal(downloadedVideoType("atv", omv, "MUSIC_VIDEO_TYPE_ATV"), "song");
    assert.equal(downloadedVideoType("omv", omv, "MUSIC_VIDEO_TYPE_UGC"), "ugc");
  });

  it("is the song's listed kind when YouTube said none and the video is the song's own", () => {
    assert.equal(downloadedVideoType("omv", omv, null), "omv");
    assert.equal(downloadedVideoType("omv", omv, undefined), "omv");
  });

  it("is unknown for another video YouTube said nothing of", () =>
    assert.equal(downloadedVideoType("atv", omv, null), null));

  it("is none without a video (a Soulseek download)", () =>
    assert.equal(downloadedVideoType(null, omv, "MUSIC_VIDEO_TYPE_OMV"), null));
});

/** The kind of [song] once a playlist stored it and read it back. */
const stored = (song: YtAlbumSong) =>
  entryVideoType(readPlaylistYtSong(writePlaylistEntrySong({ source: "stream", song }))!);

describe("an entry keeps YouTube Music's kind in its stored song", () => {
  const wanted = { title: "Skyfall", artists: ["Adele"], album: null, durationMs: 286_000 };
  const official: YtAlbumSong = {
    ...wanted,
    videoId: "DeumyOzKqgI",
    title: "Skyfall (Official Lyric Video)",
    albumId: null,
    durationMs: 290_000,
    artworkUrl: null,
    explicit: false,
    videoType: "MUSIC_VIDEO_TYPE_OMV",
  };

  it("from Search's song", () => assert.equal(stored(official), "omv"));

  it("from the official music video fallback", async () => {
    const song = { ...wanted, artworkUrl: null };
    const answer = await searchRecording(song, async (kind) => ({
      ok: true,
      songs: kind === "songs" ? [] : [official],
    }));
    assert.ok(answer?.ok);
    const settled = settleUnsearched(song, answer);
    assert.equal(settled.kind, "found");
    if (settled.kind === "found" && settled.becomes.source === "stream")
      assert.equal(stored(settled.becomes.song), "omv");
  });

  it("from Recognize", () => {
    const heard = { title: "Skyfall", artist: "Adele", album: null, coverUrl: null };
    const answer = { ok: true, songs: [official] } as const;
    const recognized = resolveRecognizedSong(
      { ...heard, isrc: null, releaseYear: null },
      [],
      answer,
    );
    assert.equal(recognized.kind, "resolved");
    if (recognized.kind === "resolved" && recognized.result.kind === "stream")
      assert.equal(stored(recognized.result.song), "omv");
    else assert.fail("Recognize found no stream");
  });

  it("from an import kept while Wave is closed", () => {
    const kept = readPlaylistImports(
      writePlaylistImports([
        {
          playlistId: 1,
          name: "Mix",
          service: "spotify",
          songs: [{ ...wanted, artworkUrl: null }],
          finds: [{ kind: "ytMusic", song: official }],
          leftOut: [],
          added: 0,
          state: { kind: "importing" },
          cut: null,
        },
      ]),
    );
    const find = kept[0]?.finds[0];
    assert.equal(find?.kind === "ytMusic" ? stored(find.song) : null, "omv");
  });
});
