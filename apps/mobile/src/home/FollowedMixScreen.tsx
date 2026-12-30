import { FOLLOWED_MIX_ID } from "@wave/core";
import IconCompass from "@tabler/icons-react-native/IconCompass";
import { useMemo } from "react";

import { EmptyMixPage } from "@/components/EmptyMixPage";
import { useScreenContent } from "@/lib/screenTiming";
import { useLocalisation } from "@/localisation/localisation";
import { YtSongList } from "@/ytmusic/YtSongList";
import { useFollowedMix } from "./followedMix";

/** Followed artists mix, on the page every Discover mix has. */
export function FollowedMixScreen() {
  const { strings } = useLocalisation();
  useScreenContent(true);
  const { artists, artworkUrl, listed, loading, gone } = useFollowedMix();
  const title = strings.home.followedArtistsMix;
  const head = useMemo(
    () => ({ title, line: artists.join(", "), artworkUrl }),
    [title, artists, artworkUrl],
  );
  const songs = useMemo(
    () => listed.flatMap((entry) => (entry.source === "stream" ? [entry.song] : [])),
    [listed],
  );
  if (listed.length === 0 && !loading)
    return (
      <EmptyMixPage
        icon={IconCompass}
        title={gone ? strings.discover.goneTitle : title}
        message={gone ? strings.discover.goneMessage : strings.newReleases.noAnswer}
      />
    );
  return (
    <YtSongList id={FOLLOWED_MIX_ID} head={head} songs={songs} listed={listed} artists={artists} />
  );
}
