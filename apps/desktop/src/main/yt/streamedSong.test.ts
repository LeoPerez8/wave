import assert from "node:assert/strict";
import { test } from "node:test";
import { streamedSongMenu, type StreamedSongPorts } from "./streamedSong.ts";

const song = {
  videoId: "abcdefghijk",
  title: "Song",
  artists: ["Artist"],
  album: "Album",
  albumId: "album-id",
  durationMs: 180_000,
  artworkUrl: null,
  explicit: false,
  videoType: "MUSIC_VIDEO_TYPE_ATV",
} as const;

test("a playing streamed song's desktop menu still offers Favorite and Release Date", () => {
  const query = {
    from: () => query,
    leftJoin: () => query,
    orderBy: () => query,
    all: () => [],
  };
  const ports = {
    db: {
      select: () => query,
      all: () => [],
    },
    ytMusic: () => true,
    downloads: {
      yt: () => {},
      missing: () => {},
      cancel: () => {},
      retry: () => {},
      status: () => null,
      ytStatus: () => null,
      unstarred: () => {},
    },
    queue: async () => {},
    changed: () => {},
  } as unknown as StreamedSongPorts;

  const actions = streamedSongMenu(ports, song, true).entries.map(
    (entry) => entry.action as string,
  );
  assert.ok(actions.includes("favorite"));
  assert.ok(actions.includes("releaseDate"));
  assert.ok(!actions.includes("editSong"));
});
