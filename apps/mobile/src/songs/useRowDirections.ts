import {
  isDisliked,
  NO_DISLIKES,
  playRowSwipeDirections,
  songRowSwipeDirections,
  songRowTrackId,
  streamedArtistLink,
  swipesChoose,
  type RowSwipeActions,
} from "@wave/core";
import { useCallback } from "react";
import type { SongListEntry } from "./songListSources";
import { songRowState, type SongListSnapshot } from "./songRowState";
import { useDislikedSongs } from "@/library/dislikes";
import { currentRouteNow, useCurrentRoute, type CurrentRoute } from "@/library/routes";
import { lyricsAndGenreLookupsEnabled } from "@/settings/lyricsAndGenre";
import { useSwipeSettings } from "@/settings/swipeActions";
import { useBuiltLibraryFinders } from "@/ytmusic/libraryFinder";
import { ytAlbumPageHere } from "@/ytmusic/routes";
import { streamedArtistContextNow } from "@/ytmusic/streamedArtist";
import type { NativeYtSong } from "@/native/waveYtMusic";
const NO_SWIPE: RowSwipeActions = { right: null, left: null };
const pathOf = (route: CurrentRoute): string => route.pathname;
const nowhere = (): string => "";
export function useRowDirections(ytMusic: boolean) {
  const settings = useSwipeSettings();
  // Only a direction set to Dislike shows whether a song is disliked: unfollowed otherwise.
  const dislikeSwipes = swipesChoose(settings, "dislike");
  const followedDislikes = useDislikedSongs(dislikeSwipes);
  const disliked = dislikeSwipes ? followedDislikes : NO_DISLIKES;
  // Only a Go to depends on the page showing. The route's store hears of a pushed page as that
  // page commits, so a list that read it there drew all its rows a second time (#3358).
  const goes = swipesChoose(settings, "goToAlbum") || swipesChoose(settings, "goToArtist");
  const here = useCurrentRoute(goes ? pathOf : nowhere, false);
  // A finder built since is read by the rows' next directions.
  const finders = useBuiltLibraryFinders();
  const directionsOf = useCallback(
    (entry: SongListEntry, starred: boolean, state: ReturnType<typeof songRowState>["state"]) => {
      const { source } = entry;
      if (source.kind === "ytMusic") {
        const find = finders.read();
        return songRowSwipeDirections(
          {
            kind: "ytMusic",
            options: {
              favorite: starred,
              // By its video, or as the Library song it is by now, as its menu reads it.
              disliked: isDisliked(disliked, {
                id: find?.(source.song)?.id,
                videoId: source.song.videoId,
              }),
              album: (source.song as NativeYtSong).albumId,
              ytAlbumHere: ytAlbumPageHere(here),
              ytMusic,
              inPlaylist: entry.facts?.inPlaylist === true,
            },
            download: state.download,
            inLibrary: find === null || find(source.song) !== null,
            artists: streamedArtistLink(
              source.song.artists ?? [],
              streamedArtistContextNow(currentRouteNow()),
            ),
          },
          settings,
        );
      }
      if (source.kind === "unavailable")
        return songRowSwipeDirections({ kind: "unavailable" }, settings);
      if (entry.facts === undefined) return NO_SWIPE;
      return songRowSwipeDirections(
        {
          kind: "track",
          item: {
            ...entry.facts,
            favorite: starred,
            // The set holds a disliked Library song's Track id, whatever key keeps it (Core's `dislikedSongs`).
            disliked: disliked.has(songRowTrackId(source) ?? ""),
            download: state.download,
          },
          here,
          onlineLookups: lyricsAndGenreLookupsEnabled(),
        },
        settings,
      );
    },
    [here, ytMusic, settings, disliked, finders],
  );

  /** A play's row: its song's directions, as that song's own row has them, then the play's. */
  const playDirectionsOf = useCallback(
    (song: SongListEntry | null, key: string, snapshot: SongListSnapshot) => {
      if (song === null) return playRowSwipeDirections(NO_SWIPE, settings);
      const { state } = songRowState(song, key, snapshot);
      return playRowSwipeDirections(directionsOf(song, state.starred === true, state), settings);
    },
    [directionsOf, settings],
  );

  return { directionsOf, playDirectionsOf, settings, here, disliked };
}
