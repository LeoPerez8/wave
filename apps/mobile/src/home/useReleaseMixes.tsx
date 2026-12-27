import { useMemo, type ReactElement } from "react";
import { playlistMosaic, smartPlayContext } from "@wave/core";
import { PlaylistCard } from "@/catalog/cards/PlaylistCard";
import { grid } from "@/catalog/grid";
import { useLocalisation } from "@/localisation/localisation";
import { cardMosaic, useReleasesForYouPlaylist } from "@/madeForYou/madeForYou";
import { useReleasesForYouRefresh } from "@/madeForYou/releasesForYou";
import { openSmartPlaylistActions } from "@/madeForYou/SmartPlaylistCards";
import { menuLongPress } from "@/motion/menuLongPress";
import { playDiscoverSongs } from "@/playback/actions";
import { useHomeFollow } from "./useHomeFollow";
import { usePlayNewReleases } from "./usePlayNewReleases";

/** These two queue shortcuts are not individual, selectable albums or artist radios. */
export function useReleaseMixes(selecting: boolean): ReactElement[] {
  const { strings } = useLocalisation();
  const followedArtistsMix = strings.home.followedArtistsMix;
  const newReleasesMix = strings.home.newReleasesMix;
  const { releaseCards } = useHomeFollow();
  const followed = usePlayNewReleases(followedArtistsMix, releaseCards);
  useReleasesForYouRefresh();
  const playlist = useReleasesForYouPlaylist();
  const covers = useMemo(
    () => playlistMosaic(releaseCards.map((release) => release.artworkUrl)),
    [releaseCards],
  );
  const paths = useMemo(() => playlist && cardMosaic(playlist), [playlist]);
  const cards: ReactElement[] = [];
  if (releaseCards.length) {
    cards.push(
      <PlaylistCard
        key="followed"
        name={followedArtistsMix}
        label={strings.newReleases.playSection(followedArtistsMix)}
        detail=""
        shortcut
        size={grid.rowCover}
        playBadge={!selecting}
        unavailable={selecting || followed.busy}
        paths={covers}
        onPress={() => {
          if (!selecting) followed.play();
        }}
      />,
    );
  }
  if (playlist?.songs.length && paths) {
    cards.push(
      <PlaylistCard
        key="releases-for-you"
        name={newReleasesMix}
        label={strings.newReleases.playSection(newReleasesMix)}
        detail=""
        shortcut
        size={grid.rowCover}
        playBadge={!selecting}
        unavailable={selecting}
        paths={paths}
        onPress={() => {
          if (!selecting)
            void playDiscoverSongs(playlist.songs, undefined, smartPlayContext(playlist.id), {
              shuffle: false,
            });
        }}
        onLongPress={
          selecting ? undefined : menuLongPress(() => openSmartPlaylistActions(playlist))
        }
      />,
    );
  }
  return cards;
}
