import { useFollow } from "@/library/follows";
import { followMenuPress } from "@/library/FollowButton";
import { artistMenu, type DiscoverSong } from "@wave/core";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";

import { MenuArtistPortrait } from "@/overlay/MenuArtwork";
import type { SongRow } from "@wave/client";
import { appRuntime } from "@/library/runtime";
import { pressedMenuAllowed, pressedRect } from "@/motion/pressedRect";
import type { NativeYtSong } from "@/native/waveYtMusic";
import { CardHeading, CardHeadingLines } from "@/overlay/CardHeading";
import { MenuChoices, type MenuChoice } from "@/overlay/MenuChoices";
import { menuSheet } from "@/overlay/menuSheet";
import { followUp, openOverlay } from "@/overlay/overlay";
import { playPage } from "@/playback/actions";
import { ytMusicEnabled } from "@/settings/ytMusic";

import { ytArtistPageSongs } from "./artistPage";
import { currentLibraryFinder } from "./libraryFinder";
import { useStreamedMenu } from "./useStreamedMenu";

/** A YouTube Music artist as their row knows them (a Search result, a recent search). */
export interface YtArtistTarget {
  /** Their artist page (`UC…`); null when only the name is known, which finds it. */
  readonly browseId: string | null;
  readonly name: string;
  readonly artworkUrl?: string | null | undefined;
}

type Song = DiscoverSong<NativeYtSong, SongRow>;

/** [artist]'s page and its songs (`ytArtistPageSongs`); null when they couldn't be read. */
const readSongs = async (artist: YtArtistTarget) => {
  const find = await currentLibraryFinder();
  const result = await appRuntime.runPromise(Effect.result(ytArtistPageSongs(artist, find)));
  return Result.isSuccess(result) ? result.success : null;
};

/**
 * Opens a YouTube Music artist's long-press menu: the artist menu every artist has (Core's
 * `artistMenu`, as a Library artist's `openArtistActions`), for the songs their page plays
 * (`ytArtistPageSongs`: what was saved for it, else read now). The songs are read first, so the
 * card opens ready. With none (offline, YT Music off, or nothing playable), Follow is left.
 */
export const openYtArtistActions = (artist: YtArtistTarget): void => {
  const anchor = pressedRect();
  const allowed = pressedMenuAllowed();
  void followUp(async () => {
    const read = ytMusicEnabled() ? await readSongs(artist) : null;
    if (!allowed()) return;
    const { browseId, songs } = read ?? { browseId: artist.browseId, songs: [] };
    const found = { ...artist, browseId };
    openOverlay({
      label: artist.name,
      anchor,
      sheet: true,
      render: (close) => <YtArtistActionsMenu artist={found} songs={songs} close={close} />,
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
  const follow = useFollow(artist.name);
  // As their page plays them: the Library's files for the songs it has, the rest streamed.
  // With no page found there are no songs, so nothing plays from the name.
  const id = artist.browseId ?? artist.name;
  const context = { kind: "ytArtist", id } as const;
  const seed = { kind: "artist", id, title: artist.name } as const;
  const menu = useStreamedMenu(seed, songs, close);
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
      case "magicQueue":
      case "addToPlaylist":
        return [menu.songsChoice(action)];
      case "follow":
      case "following":
        return [
          {
            action,
            label: menu.strings.itemActions.labels[action],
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
    play: menu.play((shuffle) => void playPage(songs, undefined, context, { shuffle })),
  });
  return (
    <>
      <CardHeading>
        <MenuArtistPortrait
          artist={{
            name: artist.name,
            thumbPath: null,
            artworkPath: null,
            imageUrl: artist.artworkUrl,
          }}
        />
        <CardHeadingLines title={artist.name} subtitle="YouTube Music" />
      </CardHeading>
      <MenuChoices {...sheet} />
    </>
  );
}
