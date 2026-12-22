import {
  discoverSongs,
  discoverTrackId,
  playlistAbilities,
  ytPlaylistRestLine,
  type QueueContext,
} from "@wave/core";
import { useEffect, useMemo } from "react";

import type { PlaylistPageModel } from "@/catalog/PlaylistPage";
import { playPlaylistEntries, type PlaylistPageEntry } from "@/library/PlaylistItems";
import { useScreenContent, useScreenSettled } from "@/lib/screenTiming";
import { useLocalisation } from "@/localisation/localisation";
import { occurrenceKeys } from "@/songs/songRowState";

import { useLibraryFinder } from "./libraryFinder";
import { useYtListHead } from "./routes";
import { shownYtListHead, ytListHeadToKeep } from "./ytListHead";
import { YtPlaylistHead, type YtPlaylistSong } from "./YtPlaylistHead";
import { keepYtPlaylistHead } from "./ytPlaylistHeads";
import { useYtListPage } from "./YtSongList";

const ABILITIES = playlistAbilities("notOwned");

type Entry = YtPlaylistSong & PlaylistPageEntry;

/**
 * YouTube Music's reader of the Playlist page: the playlist [id], its songs (up to 5,000) shown
 * page by page as they load, the Library's file for each song the Library has and the rest
 * streamed. Until the first page arrives it keeps what the tapped tile knew; offline or with no
 * answer it's quiet, with Try Again. Wave doesn't own it, so it can't be edited.
 */
export const useYtPlaylistPage = (id: string): PlaylistPageModel => {
  const { language } = useLocalisation();
  const known = useYtListHead("yt-playlist", id);
  useScreenContent(true);
  const { load, retry } = useYtListPage("yt-playlist", id);
  // Recently played's card shows the playlist as it was last read here.
  const read = ytListHeadToKeep(load);
  const title = read?.title;
  const line = read?.line;
  const artworkUrl = read?.artworkUrl;
  useEffect(() => {
    if (title === undefined || line === undefined || artworkUrl === undefined) return;
    keepYtPlaylistHead(id, { title, line, artworkUrl });
  }, [id, title, line, artworkUrl]);
  const settled = useScreenSettled();
  const find = useLibraryFinder(settled && load.status === "loaded");
  const page = load.status === "loaded" ? load.page : null;
  const entries = useMemo((): readonly Entry[] | undefined => {
    if (page === null) return undefined;
    const songs = discoverSongs(page.songs, find);
    // By song, a real duplicate by its occurrence: a playlist filling in keeps its keys.
    const keys = occurrenceKeys(songs, discoverTrackId);
    return songs.map((song) => ({ ...song, key: keys.get(song)! }));
  }, [page, find]);
  const context = useMemo((): QueueContext => ({ kind: "ytPlaylist", id }), [id]);
  const head = shownYtListHead(load, known);
  const loading = load.status === "loading";
  const quiet = useMemo(
    () => (load.status === "quiet" ? { reason: load.reason, retry } : null),
    [load, retry],
  );
  return {
    id,
    gone: false,
    title: head?.title,
    cover: undefined,
    sortId: null,
    abilities: ABILITIES,
    playlistId: null,
    context,
    head:
      head === undefined && !loading ? null : (
        <YtPlaylistHead
          id={id}
          head={head}
          loading={loading}
          songs={entries ?? null}
          play={(shuffle) => {
            if (entries !== undefined)
              playPlaylistEntries(entries, undefined, context, { shuffle });
          }}
        />
      ),
    entries,
    customOrder: true,
    skeletons: loading
      ? "page"
      : load.status === "loaded" && load.rest === "reading"
        ? "rest"
        : null,
    emptyNote: true,
    restLine: load.status === "loaded" ? ytPlaylistRestLine(load.rest, language) : null,
    quiet,
  };
};
