import type { ArtistRow } from "@wave/client";
import { useMemo } from "react";
import {
  downloadGroupKey,
  downloadSlot,
  FAVORITES_ORIGIN,
  itemActions,
  orderMenuEntries,
  type NativeMenuEntry,
  type YtPlaylistDownloadAction,
} from "@wave/core";

import type { LibrarySection } from "@/catalog/sections";
import { useFavoritesMenuFacts } from "@/library/favoritesMenuFacts";
import { favoriteEntriesQuery } from "@/library/hooks";
import { libraryQueryResult } from "@/library/sharedQueries";
import { currentLocalisation } from "@/localisation/localisation";
import type { ActionItems } from "@/playback/actionTargets";
import { itemActionPress } from "@/playback/itemActions";
import { playTarget } from "@/playback/playTarget";
import { ytMusicEnabled } from "@/settings/ytMusic";
import { toggleDownloadGroup } from "@/ytmusic/DownloadGroupControls";
import { knownLibraryFinder } from "@/ytmusic/libraryFinder";
import { useListDownloadLines } from "@/ytmusic/listDownloadProgress";
import {
  downloadGroupControlsNow,
  runFavoritesDownloadAction,
  useOwnerPause,
} from "@/ytmusic/YtDownloads";

/**
 * What the Favorites entry's download entries are planned from, kept by the Library column so
 * no hold reads anything: whether anything starred lacks its file (one read per change, the
 * store's `favoritesMenuFacts`), whether its songs are on their way, and whether its group is
 * paused. Undefined until read: no download entries yet.
 */
export interface FavoritesMenuState {
  readonly downloadable: boolean;
  readonly onItsWay: boolean;
  readonly paused: boolean;
}

const DOWNLOAD_ACTIONS: ReadonlySet<string> = new Set<YtPlaylistDownloadAction>([
  "downloadPlaylist",
  "cancelPlaylistDownload",
  "retryFailed",
]);

const FAVORITES_GROUP = downloadGroupKey(FAVORITES_ORIGIN);

/**
 * The Favorites entry's menu state as the Library column follows it: its facts (one read per
 * change), its group's download line and pause. Undefined until its facts are read.
 */
export const useFavoritesMenuState = (): FavoritesMenuState | undefined => {
  const facts = useFavoritesMenuFacts();
  // Read as the lines change: they change as the journal does.
  const lines = useListDownloadLines();
  const pause = useOwnerPause();
  return useMemo(
    () =>
      facts === undefined
        ? undefined
        : {
            downloadable: facts.downloadable,
            onItsWay: lines !== undefined && downloadGroupControlsNow(FAVORITES_GROUP) !== null,
            paused: new Set(pause.groups).has(FAVORITES_GROUP),
          },
    [facts, lines, pause],
  );
};

/** Favorites' download entries (Core's `downloadSlot`), as its React menu reserves them. */
const favoritesDownloads = (state: FavoritesMenuState): NativeMenuEntry[] => {
  const { strings } = currentLocalisation();
  return downloadSlot(state).map((action): NativeMenuEntry =>
    action === "pauseDownloads"
      ? state.paused
        ? { action: "resumeDownloads", label: strings.itemActions.labels.resumeDownloads }
        : { action: "pauseDownloads", label: strings.itemActions.labels.pauseDownloads }
      : { action, label: strings.downloads.favoritesActions[action] },
  );
};

/**
 * A Library entry's native menu (#2251): its sheet's Play and Shuffle, then Core's entries for
 * a Library entry, planned from what is in memory so the Activity's native host can show it
 * before JavaScript hears of the hold; Favorites' also has its download entries, from
 * [favorites] (Core's `orderMenuEntries` places them). [run] runs a chosen entry as the React
 * menu would.
 */
export const librarySectionMenu = (
  section: LibrarySection,
  here: string,
  favorites?: FavoritesMenuState | undefined,
): {
  readonly entries: readonly NativeMenuEntry[];
  readonly run: (action: string) => void;
} => {
  const target: ActionItems = { kind: "section", items: [section] };
  const planned = itemActions<ArtistRow>({
    kind: "section",
    items: [{}],
    surface: "menu",
    here,
    ytMusic: ytMusicEnabled(),
  });
  const downloads =
    section.slug === "favorites" && favorites !== undefined ? favoritesDownloads(favorites) : [];
  return {
    entries: [
      { action: "play" },
      { action: "shuffle" },
      ...orderMenuEntries<NativeMenuEntry>(
        planned.map(({ action }) => ({ action })),
        downloads,
        [],
      ),
    ],
    run: (action) => {
      if (action === "play" || action === "shuffle")
        return playTarget(target, action === "shuffle");
      if (downloads.some((entry) => entry.action === action)) {
        if (action === "pauseDownloads" || action === "resumeDownloads")
          return toggleDownloadGroup(FAVORITES_GROUP, action === "resumeDownloads");
        if (!DOWNLOAD_ACTIONS.has(action)) return;
        // Its songs are read at the tap, as the React menu reads them as it opens.
        void libraryQueryResult(favoriteEntriesQuery).then((entries) => {
          const find = knownLibraryFinder();
          runFavoritesDownloadAction(
            action as YtPlaylistDownloadAction,
            entries ?? [],
            (song) => find === null || find(song) !== null,
          );
        });
        return;
      }
      const entry = planned.find((each) => each.action === action);
      if (entry === undefined) return;
      itemActionPress({ target, surface: "menu", finish: () => {}, here, find: () => null })(
        entry,
      )();
    },
  };
};
