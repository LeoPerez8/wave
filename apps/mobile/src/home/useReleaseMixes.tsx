import { useMemo, type ReactElement } from "react";
import { FOLLOWED_MIX_ID, playlistMosaic } from "@wave/core";
import { PlaylistCard } from "@/catalog/cards/PlaylistCard";
import { grid } from "@/catalog/grid";
import { useLocalisation } from "@/localisation/localisation";
import { cardMosaic, useReleasesForYouPlaylist } from "@/madeForYou/madeForYou";
import { useReleasesForYouRefresh } from "@/madeForYou/releasesForYou";
import { openSmartPlaylist } from "@/madeForYou/routes";
import { openSmartPlaylistActions } from "@/madeForYou/SmartPlaylistCards";
import { menuLongPress } from "@/motion/menuLongPress";
import { openDiscoverMix } from "@/ytmusic/routes";
import { useHomeFollow } from "./useHomeFollow";
import { openFollowedMixActions } from "./FollowedMixActions";

/** These two mixes open their pages like the others, but are not individual, selectable albums or artist radios. */
export function useReleaseMixes(selecting: boolean): ReactElement[] {
  const {
    strings: { home },
  } = useLocalisation();
  const { releaseCards } = useHomeFollow();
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
        name={home.followedArtistsMix}
        detail=""
        shortcut
        size={grid.rowCover}
        unavailable={selecting}
        paths={covers}
        onPress={() => {
          if (!selecting) openDiscoverMix(FOLLOWED_MIX_ID);
        }}
        onLongPress={
          selecting ? undefined : menuLongPress(() => openFollowedMixActions(releaseCards))
        }
      />,
    );
  }
  if (playlist?.songs.length && paths) {
    cards.push(
      <PlaylistCard
        key="releases-for-you"
        name={home.newReleasesMix}
        detail=""
        shortcut
        size={grid.rowCover}
        unavailable={selecting}
        paths={paths}
        onPress={() => {
          if (!selecting) openSmartPlaylist(playlist.id);
        }}
        onLongPress={
          selecting ? undefined : menuLongPress(() => openSmartPlaylistActions(playlist))
        }
      />,
    );
  }
  return cards;
}
