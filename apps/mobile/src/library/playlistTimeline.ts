import { useMemo, useEffect } from "react";
import * as Effect from "effect/Effect";
import type { PlaylistAddResult } from "@wave/client";
import { LibraryStore, type LibraryStoreError } from "./LibraryStore";
import {
  libraryQuery,
  useLibraryQuery,
  keepRecentlyOpened,
  type LibraryQuery,
} from "./sharedQueries";
import { appRuntime } from "./runtime";
import { playlistsChanged } from "./playlists";

function useTimelineQuery<A>(query: LibraryQuery<A>) {
  useEffect(() => keepRecentlyOpened(query), [query]);
  return useLibraryQuery(query, undefined);
}

export const usePlaylistTimeline = (id: number) => {
  const query = useMemo(
    () =>
      libraryQuery(
        `playlist-timeline:${id}`,
        { playlists: [id], tracks: true },
        // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
        LibraryStore.use((store) => store.playlistTimeline(id)),
      ),
    [id],
  );
  return useTimelineQuery(query);
};

export const useCurrentPlaylistTimelineSongs = (id: number) => {
  const query = useMemo(
    () =>
      libraryQuery(
        `playlist-timeline-current:${id}`,
        { playlists: [id], tracks: true },
        // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
        LibraryStore.use((store) => store.currentPlaylistTimelineSongs(id)),
      ),
    [id],
  );
  return useTimelineQuery(query);
};

export const usePlaylistTimelineVersions = (id: number) => {
  const query = useMemo(
    () =>
      libraryQuery(
        `playlist-timeline-versions:${id}`,
        { playlists: [id], tracks: true },
        // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
        LibraryStore.use((store) => store.playlistTimelineVersions(id)),
      ),
    [id],
  );
  return useTimelineQuery(query);
};

export const usePlaylistTimelineVersionEntries = (
  id: number,
  actionId: string,
  side: "before" | "after",
) => {
  const query = useMemo(
    () =>
      libraryQuery(
        `playlist-timeline-version-entries:${id}:${actionId}:${side}`,
        { playlists: [id], tracks: true },
        // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
        LibraryStore.use((store) => store.playlistTimelineVersionEntries(id, actionId, side)),
      ),
    [id, actionId, side],
  );
  return useTimelineQuery(query);
};

export const useHiddenPlaylistTimelineActions = (id: number, accountId: string | null) => {
  const query = useMemo(
    () =>
      libraryQuery(
        `playlist-timeline-hidden:${id}:${accountId ?? "signed-out"}`,
        { playlists: [id] },
        // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
        LibraryStore.use((store) =>
          accountId === null
            ? Effect.succeed([])
            : store.hiddenPlaylistTimelineActions(id, accountId),
        ),
      ),
    [id, accountId],
  );
  return useTimelineQuery(query);
};

const edit = <A>(
  run: (store: LibraryStore["Service"]) => Effect.Effect<A, LibraryStoreError>,
  playlistId?: number,
): Promise<A> =>
  // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service.
  appRuntime
    .runPromise(LibraryStore.use(run))
    .finally(() => playlistsChanged(playlistId === undefined ? undefined : [playlistId]));

export const hidePlaylistTimelineAction = (
  playlistId: number,
  actionId: string,
  accountId: string,
): Promise<void> =>
  edit((store) => store.hidePlaylistTimelineAction(playlistId, actionId, accountId), playlistId);
export const unhidePlaylistTimelineAction = (
  playlistId: number,
  actionId: string,
  accountId: string,
): Promise<void> =>
  edit((store) => store.unhidePlaylistTimelineAction(playlistId, actionId, accountId), playlistId);
export const recoverPlaylistTimeline = (
  playlistId: number,
  actionId: string,
  side: "before" | "after",
  selectedIds: readonly string[],
  expectedIds: readonly string[],
): Promise<boolean> =>
  edit(
    (store) =>
      store.recoverPlaylistTimelineSongs(playlistId, actionId, side, selectedIds, expectedIds),
    playlistId,
  );
export const savePlaylistTimelineCopy = (
  playlistId: number,
  actionId: string,
  side: "before" | "after",
  name: string,
): Promise<PlaylistAddResult> =>
  edit((store) => store.createPlaylistFromTimelineVersion(playlistId, actionId, side, name));
