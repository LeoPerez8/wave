import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  downloadBytesEstimate,
  playlistHealth,
  playlistHealthCount,
  playlistHealthEntry,
  playlistHealthRow,
  repeatsToRemove,
  type PlaylistHealthEntry,
} from "./index.ts";
import { ptBR } from "./cataloguePtBr.ts";

const entry = (id: number, over: Partial<PlaylistHealthEntry> = {}): PlaylistHealthEntry => ({
  id,
  playlistId: 1,
  kind: "library",
  key: `track:${id}`,
  durationMs: 200_000,
  ...over,
});

describe("playlistHealth", () => {
  const health = playlistHealth([
    entry(1),
    entry(2, { kind: "notFound", key: null }),
    entry(3, { kind: "localFile", key: null }),
    entry(4, { kind: "stream", key: "yt:a", videoGone: true }),
    entry(5, { kind: "stream", key: "yt:b", swapPending: true }),
    entry(6, { kind: "stream", key: "yt:c", durationMs: 60_000 }),
    entry(7, { kind: "unsearched", key: null, durationMs: null }),
    entry(8, { key: "track:1" }),
    entry(9, { key: "track:1" }),
    entry(10, { playlistId: 2, key: "track:1" }),
  ]);

  it("puts each entry in one row at most", () => {
    assert.deepEqual(health.ids, {
      videos: [5],
      notFound: [2],
      unavailable: [4],
      onlineOnly: [6, 7],
    });
  });

  it("leaves a Spotify local file out: there's nothing to search", () =>
    assert.equal(health.ids.notFound.includes(3), false));

  it("finds songs held twice in the same playlist, not across playlists", () => {
    assert.deepEqual(health.repeated, [{ playlistId: 1, ids: [1, 8, 9] }]);
    assert.equal(playlistHealthCount(health, "repeated"), 1);
    assert.deepEqual(repeatsToRemove(health.repeated), [8, 9]);
  });

  it("estimates the download at YouTube Music's rate, unknown lengths as 3½ minutes", () => {
    assert.equal(downloadBytesEstimate(60_000), 960_000);
    assert.equal(health.onlineOnlyBytes, 960_000 + downloadBytesEstimate(210_000));
  });

  it("counts entries and playlists", () => {
    assert.equal(health.entries, 10);
    assert.equal(health.playlists, 2);
  });
});

describe("playlistHealthRow", () => {
  const on = { online: true, ytMusicOn: true };
  it("offers each row's own action", () => {
    assert.equal(playlistHealthRow("notFound", 3, on).action, "searchAgain");
    assert.equal(playlistHealthRow("unavailable", 3, on).action, "find");
    assert.equal(playlistHealthRow("repeated", 3, on).action, "see");
    assert.equal(playlistHealthRow("onlineOnly", 3, on).action, "download");
    assert.equal(playlistHealthRow("videos", 3, on).action, null);
  });
  it("greys the network's actions offline; Keep One still works", () => {
    assert.equal(playlistHealthRow("notFound", 3, { ...on, online: false }).disabled, true);
    assert.equal(playlistHealthRow("onlineOnly", 3, { ...on, online: false }).disabled, true);
    assert.equal(playlistHealthRow("repeated", 3, { ...on, online: false }).disabled, false);
  });
  it("says so when YT Music is off, and still lets the list open", () => {
    assert.deepEqual(playlistHealthRow("notFound", 3, { ...on, ytMusicOn: false }), {
      source: "ytMusicOff",
      action: "see",
      disabled: false,
      neutral: false,
    });
  });
  it("keeps Only Play Online neutral, a zero says None", () => {
    assert.equal(playlistHealthRow("onlineOnly", 3, on).neutral, true);
    assert.equal(playlistHealthRow("notFound", 0, on).source, "none");
  });
  it("speaks pt-BR", () => {
    const p = ptBR.libraryHealth.playlists;
    assert.equal(p.line(255, 6), "255 músicas em 6 playlists");
    assert.equal(p.listLine.notFound(1), "1 música não encontrada online");
    assert.equal(p.repeatedLine(2, "Shazam"), "2 vezes em Shazam");
  });
});

describe("playlistHealthEntry", () => {
  const row = { id: 1, playlistId: 2, trackId: null, title: null, artist: null, durationMs: null };
  it("reads a Library entry by its track", () => {
    const item = playlistHealthEntry({ ...row, trackId: 7, ytSong: null, title: "A", artist: "B" });
    assert.equal(item?.kind, "library");
    assert.equal(item?.key, "track:7");
  });
  it("reads a stored music video and marks it pending while the swap is on it", () => {
    const ytSong = JSON.stringify({
      videoId: "v1",
      title: "Like A Villain",
      artists: ["Bad Omens"],
      album: null,
      durationMs: 250_000,
      artworkUrl: null,
      explicit: false,
      videoType: "MUSIC_VIDEO_TYPE_OMV",
    });
    const item = playlistHealthEntry({ ...row, ytSong }, { pending: true });
    assert.equal(item?.kind, "stream");
    assert.equal(item?.musicVideo, true);
    assert.equal(item?.swapPending, true);
    assert.equal(item?.artist, "Bad Omens");
  });
  it("reads an entry an import couldn't find", () => {
    const ytSong = JSON.stringify({
      unavailable: "notFound",
      title: "X",
      artists: ["Y"],
      album: null,
      durationMs: 1,
      artworkUrl: null,
    });
    assert.equal(playlistHealthEntry({ ...row, ytSong })?.kind, "notFound");
  });
});
