import type { QueueContext } from "@wave/core";
import type { ReactElement } from "react";
import { View } from "react-native";

import { CELL, grid } from "@/catalog/grid";
import { PlayShuffle } from "@/catalog/PlayShuffle";
import { ScreenHeader } from "@/components/ScreenHeader";
import { Text } from "@/components/Text";
import { useScreenContent } from "@/lib/screenTiming";
import { useLocalisation } from "@/localisation/localisation";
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
}: {
  title: string;
  /** Undefined while first read. */
  songs: readonly Ranked<StatsSong>[] | undefined;
  context: QueueContext;
  /** Ranked by plays; else each row shows its length. */
  numbered: boolean;
  /** What stands in place of a list with no songs. */
  empty: ReactElement;
}) {
  const { strings } = useLocalisation();
  useScreenContent(songs !== undefined);
  const play = (shuffle: boolean) => {
    if (songs === undefined) return;
    const items = songs.map(({ item }) => item);
    void playRankedSongs(items, undefined, context, { shuffle });
  };
  return (
    <View className="flex-1 bg-background">
      <PageTopGradient />
      <ScreenHeader title={title} />
      {songs?.length === 0 ? (
        <View style={{ paddingHorizontal: grid.margin }}>{empty}</View>
      ) : (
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
            </View>
          }
        />
      )}
    </View>
  );
}
