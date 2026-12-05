import { useLocalisation } from "@/localisation/localisation";
import { useScreenContent } from "@/lib/screenTiming";
import IconCompass from "@tabler/icons-react-native/IconCompass";
import { discoverMixCaption, placeDiscoverMixSongs } from "@wave/core";
import { Redirect, useLocalSearchParams } from "expo-router";
import { useMemo } from "react";
import { ScrollView, View } from "react-native";

import { EmptyState } from "@/components/EmptyState";
import { ScreenHeader } from "@/components/ScreenHeader";
import { useChromeInset } from "@/chrome/chrome";
import { newSongsOf, useDiscoverMix, useLibraryTracks } from "@/home/discoverMixes";
import { useLibraryFinder } from "@/ytmusic/libraryFinder";
import { YtSongList, type YtListLoad } from "@/ytmusic/YtSongList";
import { PageTopGradient } from "@/pageGradient/PageGradient";
import { TAB_PATH } from "@wave/core";
import { discoverMixDestination } from "@/ytmusic/discoverMixDestination";

/**
 * One of Home's Discover mixes, as the owner's level blends it: its cover
 * (its tile's, following the level), its name and artists, Play / Shuffle /
 * Download (every song it streams, new or familiar, with the progress in the
 * head) and its songs, as last built, the familiar ones among the new ones.
 * Songs downloaded since play their files.
 */
export default function DiscoverMixRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const mixId = id ?? "";
  if (discoverMixDestination(mixId) === TAB_PATH.index) return <Redirect href={TAB_PATH.index} />;
  return <DiscoverMixScreen mixId={mixId} />;
}

function DiscoverMixScreen({ mixId }: { readonly mixId: string }) {
  const { strings } = useLocalisation();
  useScreenContent(true);
  const tracks = useLibraryTracks();
  const mix = useDiscoverMix(mixId, tracks);
  const find = useLibraryFinder();
  const load = useMemo<YtListLoad | null>(() => {
    if (mix === null) return null;
    const caption = discoverMixCaption(mix, strings);
    return {
      status: "loaded",
      page: {
        head: { title: caption.title, line: caption.artists, artworkUrl: caption.artworkUrl },
        kind: { type: "mix" },
        songs: newSongsOf(mix),
        listed: placeDiscoverMixSongs(mix, {
          find,
          track: (trackId) => tracks?.get(trackId) ?? null,
        }),
      },
      rest: "read",
    };
  }, [mix, find, tracks, strings]);
  const context = useMemo(() => ({ kind: "discoverMix", id: mixId }) as const, [mixId]);

  if (load === null) return <GoneMix />;
  return (
    <YtSongList
      known={undefined}
      load={load}
      context={context}
      numbered={false}
      albumDownload="mix"
    />
  );
}

/** Keep the message reachable in a short window and above the floating player. */
function GoneMix() {
  const { strings } = useLocalisation();
  const bottomInset = useChromeInset();
  return (
    <View className="flex-1 bg-background">
      <PageTopGradient />
      <ScreenHeader />
      <ScrollView className="flex-1" contentContainerStyle={{ paddingBottom: bottomInset }}>
        <EmptyState
          icon={IconCompass}
          title={strings.discover.goneTitle}
          message={strings.discover.goneMessage}
        />
      </ScrollView>
    </View>
  );
}
