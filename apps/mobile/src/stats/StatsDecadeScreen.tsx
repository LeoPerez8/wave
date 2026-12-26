import type { QueueContext } from "@wave/core";
import { useMemo } from "react";
import { View } from "react-native";

import { CELL, grid } from "@/catalog/grid";
import { PlayShuffle } from "@/catalog/PlayShuffle";
import { ScreenHeader } from "@/components/ScreenHeader";
import { Text } from "@/components/Text";
import { useScreenContent } from "@/lib/screenTiming";
import { useLocalisation } from "@/localisation/localisation";
import { PageTopGradient } from "@/pageGradient/PageGradient";
import { playRankedSongs } from "@/playback/snapshotSongs";

import { NothingPlayed, RankedSongList } from "./StatsViews";
import { useStatsDecade } from "./taste";

function DecadeSongs({ decade }: { decade: number }) {
  const { strings } = useLocalisation();
  const songs = useStatsDecade(decade);
  useScreenContent(songs !== undefined);
  const context = useMemo(
    (): QueueContext => ({ kind: "stats", id: `decade-${decade}` }),
    [decade],
  );
  const play = (shuffle: boolean) => {
    if (songs !== undefined)
      void playRankedSongs(
        songs.map(({ item }) => item),
        undefined,
        context,
        { shuffle },
      );
  };
  if (songs?.length === 0)
    return (
      <View style={{ paddingHorizontal: grid.margin }}>
        <NothingPlayed period="all" />
      </View>
    );
  return (
    <RankedSongList
      ranking={songs ?? []}
      context={context}
      header={
        <View style={{ paddingBottom: CELL, gap: CELL * 2 }}>
          <Text variant="footnote" tone="secondary">
            {strings.stats.periods.all.label}
          </Text>
          <PlayShuffle onPlay={() => play(false)} onShuffle={() => play(true)} />
        </View>
      }
    />
  );
}

/** A decade's songs, by when they first came out, as Stats' own ranking shows them. */
export function StatsDecadeScreen({ decade }: { decade: number | undefined }) {
  const { statsTaste } = useLocalisation().strings;
  return (
    <View className="flex-1 bg-background">
      <PageTopGradient />
      <ScreenHeader title={decade === undefined ? statsTaste.decades : statsTaste.decade(decade)} />
      {decade === undefined ? (
        <View style={{ paddingHorizontal: grid.margin }}>
          <NothingPlayed period="all" />
        </View>
      ) : (
        <DecadeSongs decade={decade} />
      )}
    </View>
  );
}
