import type { QueueContext } from "@wave/core";
import type { ReactElement, ReactNode } from "react";
import { View } from "react-native";
import Animated, { useAnimatedStyle } from "react-native-reanimated";

import { CELL, grid } from "@/catalog/grid";
import { PlayShuffle } from "@/catalog/PlayShuffle";
import { ScreenHeader } from "@/components/ScreenHeader";
import { Text } from "@/components/Text";
import { useScreenContent } from "@/lib/screenTiming";
import { useLocalisation } from "@/localisation/localisation";
import { useFlightProgress } from "@/motion/FlightLayer";
import { FlightStage } from "@/motion/flightScene";
import { sceneStep } from "@/motion/sceneStep";
import { PageTopGradient } from "@/pageGradient/PageGradient";
import { playRankedSongs } from "@/playback/snapshotSongs";

import type { Ranked, StatsSong } from "./Stats";
import { RankedSongList } from "./StatsViews";

/** A page of songs over all time that Taste and Library opens: Play, Shuffle and the list. */
export function StatsSongListScreen({
  title,
  songs,
  context,
  numbered,
  empty,
  flight = "",
  titleCarried,
  rowsStart,
}: {
  title: string;
  /** Undefined while first read. */
  songs: readonly Ranked<StatsSong>[] | undefined;
  context: QueueContext;
  /** Ranked by plays; else each row shows its length. */
  numbered: boolean;
  /** What stands in place of a list with no songs. */
  empty: ReactElement;
  /** The flight that opened the page, and the letters of its title it brings. */
  flight?: string;
  titleCarried?: string | undefined;
  /** Stands where the rows start, under Play and Shuffle. */
  rowsStart?: ReactNode;
}) {
  const { strings } = useLocalisation();
  useScreenContent(songs !== undefined);
  const progress = useFlightProgress(flight, 1);
  // Under what the flight draws over the covers, which gives way to them one by one.
  const listIn = useAnimatedStyle(() => ({ opacity: sceneStep(progress.get(), 0.5, 0.62) }));
  const play = (shuffle: boolean) => {
    if (songs === undefined) return;
    const items = songs.map(({ item }) => item);
    void playRankedSongs(items, undefined, context, { shuffle });
  };
  return (
    <View className="flex-1 bg-background">
      <PageTopGradient />
      <FlightStage flight={flight} />
      <ScreenHeader title={title} titleFlight={flight} titleCarried={titleCarried} />
      {songs?.length === 0 ? (
        <View style={{ paddingHorizontal: grid.margin }}>{empty}</View>
      ) : (
        <Animated.View className="flex-1" style={listIn}>
          <RankedSongList
            ranking={songs ?? []}
            context={context}
            numbered={numbered}
            header={
              <View style={{ paddingBottom: CELL, gap: CELL * 2 }}>
                <Text variant="footnote" tone="secondary">
                  {strings.stats.periods.all.label}
                </Text>
                <PlayShuffle onPlay={() => play(false)} onShuffle={() => play(true)} />
                {rowsStart}
              </View>
            }
          />
        </Animated.View>
      )}
    </View>
  );
}
