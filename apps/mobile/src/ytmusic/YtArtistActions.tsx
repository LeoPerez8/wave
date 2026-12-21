import { useFollow } from "@/library/follows";
import { followMenuPress } from "@/library/FollowButton";
import { artistMenu, type DiscoverSong } from "@wave/core";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";

import { ArtistImage } from "@/catalog/ArtistImage";
import { CELL } from "@/catalog/grid";
import type { SongRow } from "@wave/client";
import { appRuntime } from "@/library/runtime";
import { pressedMenuAllowed, pressedRect } from "@/motion/pressedRect";
import type { NativeYtSong } from "@/native/waveYtMusic";
import { CardHeading, CardHeadingLines } from "@/overlay/CardHeading";
import { MenuChoices, type MenuChoice } from "@/overlay/MenuChoices";
import { menuSheet } from "@/overlay/menuSheet";
import { followUp, openOverlay } from "@/overlay/overlay";
import { useLocalisation } from "@/localisation/localisation";
import { playPage, queueDiscoverSongs } from "@/playback/actions";
import { openAddToPlaylist } from "@/library/PlaylistSheets";
import { startMagicQueue } from "@/playback/MagicQueue";
import { runMagicQueueStart } from "@/playback/magicQueueStart";
import { ytMusicEnabled } from "@/settings/ytMusic";

import { ytArtistPageSongs } from "./artistPage";
import { currentLibraryFinder } from "./libraryFinder";

/** A YouTube Music artist as their row knows them (a Search result). */
export interface YtArtistTarget {
  /** Their artist page (`UC…`). */
  readonly browseId: string;
  readonly name: string;
  readonly artworkUrl?: string | null | undefined;
}

type Song = DiscoverSong<NativeYtSong, SongRow>;

/**
 * Opens a YouTube Music artist's long-press menu: the artist menu every artist has (Core's
 * `artistMenu`, as a Library artist's `openArtistActions`), for the songs their page plays
 * (`ytArtistPageSongs`: what was saved for it, else read now). The songs are read first, so the
 * card opens ready. With none (offline, or nothing playable), Follow is left.
 */
export const openYtArtistActions = (artist: YtArtistTarget): void => {
  const anchor = pressedRect();
  const allowed = pressedMenuAllowed();
  void followUp(async () => {
    const find = await currentLibraryFinder();
    const result = await appRuntime.runPromise(
      Effect.result(ytArtistPageSongs(artist.browseId, find)),
    );
    if (!allowed()) return;
    const songs = Result.isSuccess(result) ? result.success : [];
    openOverlay({
      label: artist.name,
      anchor,
      sheet: true,
      render: (close) => <YtArtistActionsMenu artist={artist} songs={songs} close={close} />,
    });
  });
};

/** The menu's sheet: the artist, then its cards and entries. */
function YtArtistActionsMenu({
  artist,
  songs,
  close,
}: {
  artist: YtArtistTarget;
  songs: readonly Song[];
  close: () => void;
}) {
  const { strings } = useLocalisation();
  const follow = useFollow(artist.name);
  // As their page plays them: the Library's files for the songs it has, the rest streamed.
  const context = { kind: "ytArtist", id: artist.browseId };
  const closing = (action: () => void) => () => {
    close();
    action();
  };
  const label = (key: keyof typeof strings.itemActions.labels) => strings.itemActions.labels[key];
  const planned = artistMenu({
    source: { kind: "stream" },
    followed: follow !== null,
    ytMusic: ytMusicEnabled(),
    empty: songs.length === 0,
  });
  const choices = planned.flatMap((entry): MenuChoice[] => {
    const { action } = entry;
    switch (action) {
      case "playNext":
      case "addToQueue":
        return [
          {
            action,
            label: label(action),
            onPress: closing(() => void queueDiscoverSongs(songs, action)),
          },
        ];
      case "magicQueue":
        return [
          {
            action,
            label: label(action),
            onPress: closing(() =>
              runMagicQueueStart(
                startMagicQueue(
                  { kind: "artist", id: artist.browseId, title: artist.name },
                  songs.flatMap((song) => (song.source === "library" ? [song.track] : [])),
                  songs.flatMap((song) => (song.source === "stream" ? [song.song] : [])),
                ),
              ),
            ),
          },
        ];
      case "addToPlaylist":
        return [
          {
            action,
            label: label(action),
            onPress: closing(() =>
              openAddToPlaylist({
                title: artist.name,
                songs: () =>
                  Promise.resolve(
                    songs.map((song) =>
                      song.source === "library"
                        ? { source: "library" as const, trackId: song.track.id }
                        : { source: "stream" as const, song: song.song },
                    ),
                  ),
              }),
            ),
          },
        ];
      case "follow":
      case "following":
        return [
          {
            action,
            label: label(action),
            onPress: () =>
              followMenuPress({ name: artist.name, ytBrowseId: artist.browseId }, close),
          },
        ];
      // A Library artist's alone (Fix Songs needs files); Search's rows can't select.
      case "fixSongs":
      case "select":
        return [];
    }
  });
  const sheet = menuSheet("ytArtist", choices, {
    empty: songs.length === 0,
    play: {
      run: (shuffle) => {
        close();
        void playPage(songs, undefined, context, { shuffle });
      },
      shuffleLabel: strings.itemActions.playLabels.shuffle,
    },
  });
  return (
    <>
      <CardHeading>
        <ArtistImage
          artist={{
            name: artist.name,
            thumbPath: null,
            artworkPath: null,
            imageUrl: artist.artworkUrl,
          }}
          size={CELL * 5}
        />
        <CardHeadingLines title={artist.name} subtitle="YouTube Music" />
      </CardHeading>
      <MenuChoices {...sheet} />
    </>
  );
}
