import type { PlaylistRow } from "@wave/client";
import { artworkUri } from "@wave/client/artworkUri";

import type { NativeYtSong } from "@/native/waveYtMusic";
import { keepYtList } from "@/ytmusic/knownYtPages";
import type { YtListHead } from "@/ytmusic/routes";

import { readLibrary as read } from "./libraryRead";

/** The made-up id the canvas's YouTube Music playlist opens as. */
export const CANVAS_YT_PLAYLIST = "PLcanvas";

/**
 * [playlist] as YouTube Music's page for it would read, kept as if read this session so its page
 * opens with its songs and asks nothing (on the web YouTube Music answers empty): its Library
 * songs under made-up video ids and its streamed ones as they are, under a placeholder maker.
 * Returns the head the tapped tile would know.
 */
export const ytPlaylistFixture = async (playlist: PlaylistRow): Promise<YtListHead> => {
  const items = (await read((store) => store.getPlaylist(playlist.id)))?.items ?? [];
  const songs = items.flatMap((item): NativeYtSong[] => {
    if (item.source === "stream") return [{ ...item.song, albumId: item.song.albumId ?? null }];
    if (item.source !== "library") return [];
    const { track } = item;
    return [
      {
        videoId: `canvas-playlist-${item.itemId}`,
        title: track.title,
        artists: [track.artist],
        album: track.album,
        albumId: null,
        durationMs: track.durationMs,
        artworkUrl: artworkUri(track, "medium") ?? null,
        explicit: false,
      },
    ];
  });
  const head = {
    title: playlist.name,
    line: "YouTube Music",
    artworkUrl: songs.find((song) => song.artworkUrl !== null)?.artworkUrl ?? null,
  };
  keepYtList("yt-playlist", CANVAS_YT_PLAYLIST, {
    status: "loaded",
    page: { head, kind: { type: "playlist" }, songs },
    rest: "read",
  });
  return head;
};
