import { useMemo, useEffect } from "react";
import * as Effect from "effect/Effect";
import type { PlaylistAddResult } from "@wave/client";
import { LibraryStore, type LibraryStoreError } from "./LibraryStore";
import {
  libraryQuery,
  peekLibraryQuery,
  useLibraryQuery,
  keepRecentlyOpened,
  type LibraryQuery,
} from "./sharedQueries";
import { timelineVersionFromHistory } from "./playlistTimelinePresentation";
import { appRuntime } from "./runtime";
import { playlistsChanged } from "./playlists";

function useTimelineQuery<A>(query: LibraryQuery<A>) {
  useEffect(() => keepRecentlyOpened(query), [query]);
  return useLibraryQuery(query, undefined);
}

const openingQuery = (id: number) =>
  libraryQuery(
    `playlist-timeline-opening:${id}`,
    { playlists: [id] },
    Effect.flatMap(LibraryStore, (store) => store.playlistTimelineOpening(id)),
  );

const historyQuery = (id: number) =>
  libraryQuery(
    `playlist-timeline:${id}`,
    { playlists: [id] },
    Effect.flatMap(LibraryStore, (store) => store.playlistTimeline(id)),
  );

const currentQuery = (id: number) =>
  libraryQuery(
    `playlist-timeline-current:${id}`,
    { playlists: [id], tracks: true },
    Effect.flatMap(LibraryStore, (store) => store.currentPlaylistTimelineSongs(id)),
  );

export const preparePlaylistTimeline = (id: number) => keepRecentlyOpened(openingQuery(id));

export const usePlaylistTimeline = (id: number) => {
  const opening = useMemo(() => openingQuery(id), [id]);
  const history = useMemo(() => historyQuery(id), [id]);
  const latest = useTimelineQuery(opening);
  useEffect(() => keepRecentlyOpened(currentQuery(id)), [id]);
  return useLibraryQuery(history, latest);
};

export const useCurrentPlaylistTimelineSongs = (id: number) =>
  useTimelineQuery(useMemo(() => currentQuery(id), [id]));

export const usePlaylistTimelineVersion = (
  id: number,
  actionId: string,
  side: "before" | "after",
) => {
  const selected = useMemo(
    () =>
      timelineVersionFromHistory(
        peekLibraryQuery(historyQuery(id)) ?? peekLibraryQuery(openingQuery(id)) ?? [],
        actionId,
        side,
      ),
    [id, actionId, side],
  );
  const query = useMemo(
    () =>
      selected
        ? null
        : libraryQuery(
            `playlist-timeline-version:${id}:${actionId}:${side}`,
            { playlists: [id] },
            Effect.flatMap(LibraryStore, (store) =>
              store.playlistTimelineVersion(id, actionId, side),
            ),
          ),
    [selected, id, actionId, side],
  );
  return useLibraryQuery(query, selected);
};

export const playlistTimelineVersionEntries = (
  id: number,
  actionId: string,
  side: "before" | "after",
) =>
  appRuntime.runPromise(
    Effect.flatMap(LibraryStore, (store) =>
      store.playlistTimelineVersionEntries(id, actionId, side),
    ),
  );

export const useHiddenPlaylistTimelineActions = (id: number, accountId: string | null) => {
  const query = useMemo(
    () =>
      libraryQuery(
        `playlist-timeline-hidden:${id}:${accountId ?? "signed-out"}`,
        { playlists: [id] },
        Effect.flatMap(LibraryStore, (store) =>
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
  appRuntime
    .runPromise(Effect.flatMap(LibraryStore, run))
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
