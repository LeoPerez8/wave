import type { StatsPeriod, StatsRanking } from "@wave/core";
import { useMemo } from "react";
import { useWindowDimensions, View } from "react-native";

import { CELL, twoLineRowHeight } from "@/catalog/grid";
import { TitledSection } from "@/catalog/TitledSection";
import { openStatsSeeAll } from "@/library/routes";
import { useLocalisation } from "@/localisation/localisation";

import { useTopAlbums, useTopArtists } from "./hooks";
import type { Ranked, StatsSong } from "./Stats";
import {
  RankedAlbums,
  RankedArtists,
  RankedSongs,
  RankingTabs,
  statsSongsContext,
} from "./StatsViews";

/** How many of each ranking Stats shows; its page has the rest. */
const SHOWN = 5;

const useShown = <A,>(ranking: readonly A[] | undefined): readonly A[] =>
  useMemo(() => ranking?.slice(0, SHOWN) ?? [], [ranking]);

function TopSongs({
  ranking,
  period,
}: {
  ranking: readonly Ranked<StatsSong>[];
  period: StatsPeriod;
}) {
  return (
    <RankedSongs
      ranking={useShown(ranking)}
      queued={ranking}
      animateChanges
      context={statsSongsContext(period)}
    />
  );
}

function TopArtists({ period }: { period: StatsPeriod }) {
  return <RankedArtists ranking={useShown(useTopArtists(period))} />;
}

function TopAlbums({ period }: { period: StatsPeriod }) {
  return <RankedAlbums ranking={useShown(useTopAlbums(period))} />;
}

/**
 * Stats' Most played: the first of the ranking chosen by its toggles. Artists and albums are read
 * once chosen; the opening period's are kept from startup.
 */
export function MostPlayed({
  songs,
  period,
  ranking,
  onRanking,
}: {
  songs: readonly Ranked<StatsSong>[];
  period: StatsPeriod;
  ranking: StatsRanking;
  onRanking: (ranking: StatsRanking) => void;
}) {
  const { strings } = useLocalisation();
  const { fontScale } = useWindowDimensions();
  const title = strings.stats.mostPlayed;
  return (
    <TitledSection
      title={title}
      open={{
        hint: strings.stats.opens(title),
        onPress: () => openStatsSeeAll(ranking, period),
      }}
    >
      <View style={{ gap: CELL * 2 }}>
        <RankingTabs ranking={ranking} onChange={onRanking} />
        {/* As tall as a full ranking, however short each is: what follows stays put between toggles
            and while one is read. */}
        <View style={{ minHeight: SHOWN * twoLineRowHeight(fontScale) }}>
          {ranking === "songs" && <TopSongs ranking={songs} period={period} />}
          {ranking === "artists" && <TopArtists period={period} />}
          {ranking === "albums" && <TopAlbums period={period} />}
        </View>
      </View>
    </TitledSection>
  );
}
