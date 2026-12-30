/**
 * The long-press menu of an opened result among the recent searches (docs/spec.md, story 50b): the
 * one its search result has, for the artist, album or song as its tap finds it now. What the tap
 * would take off the list leaves it here too; opening a menu never reorders the list.
 */
import { openedPageTap, type OpenedResult } from "@wave/core";

import { withPageDestination } from "@/library/pageOpening";
import { currentLocalisation } from "@/localisation/localisation";
import { openPressedMenu } from "@/overlay/pressedMenu";
import { showToast } from "@/overlay/toast";
import { openAlbumActions, openArtistActions } from "@/playback/ActionsMenu";
import { ytMusicEnabled } from "@/settings/ytMusic";
import { openMixedSongActions } from "@/songs/mixedSongs";
import { currentLibraryFinder } from "@/ytmusic/libraryFinder";
import { openYtAlbumActions } from "@/ytmusic/YtAlbumActions";
import { openYtArtistActions } from "@/ytmusic/YtArtistActions";

import { recentSongNow, type OpenedEntry } from "./openRecent";
import { removeRecentSearch } from "./recentSearches";

/** Opens a menu, or says why there is none; null when the row stays as it is. */
type Open = (() => void) | null;

const sayYtMusicIsOff = (): void =>
  void showToast(currentLocalisation().strings.playbackText.yTMusicIsOffSoOnlyYourLibraryPlays);

const songMenu = async (
  entry: OpenedEntry,
  result: Extract<OpenedResult, { readonly kind: "song" }>,
): Promise<Open> => {
  const song = await recentSongNow(result);
  if (song === null) return () => removeRecentSearch(entry);
  if (song === "off") return sayYtMusicIsOff;
  // The Library's copy, as the tap plays it.
  const track = song.source === "stream" ? (await currentLibraryFinder())(song.song) : song.track;
  return () => openMixedSongActions(track === null ? song : { source: "library", track });
};

const pageMenu = (
  entry: OpenedEntry,
  result: Exclude<OpenedResult, { readonly kind: "song" }>,
): Promise<Open> =>
  withPageDestination(openedPageTap(result), (destination, libraryRead): Open => {
    if (destination === undefined) return libraryRead ? () => removeRecentSearch(entry) : null;
    switch (destination.kind) {
      case "album":
        return () => openAlbumActions(destination.album);
      case "artist":
        return () => openArtistActions(destination.artist);
      case "yt-artist":
        return () =>
          openYtArtistActions({
            name: destination.name,
            browseId: destination.browseId,
            artworkUrl: result.imageUrl,
          });
      case "yt-album": {
        if (!ytMusicEnabled()) return sayYtMusicIsOff;
        const [title, line] =
          result.kind === "album" ? [result.title, result.artist] : [result.name, ""];
        const { browseId } = destination;
        return () => openYtAlbumActions({ browseId, title, line, artworkUrl: result.imageUrl });
      }
    }
  });

/** Opens [entry]'s menu next to its pressed row. A Library that can't be read opens nothing. */
export const openRecentMenu = (entry: OpenedEntry): void => {
  const { result } = entry;
  openPressedMenu(() =>
    (result.kind === "song" ? songMenu(entry, result) : pageMenu(entry, result)).catch(() => null),
  );
};
