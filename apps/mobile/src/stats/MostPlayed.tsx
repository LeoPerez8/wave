import type { StatsPeriod, StatsRanking } from "@wave/core";
import { useMemo, useState } from "react";
import { useWindowDimensions, View } from "react-native";

import { CELL, twoLineRowHeight } from "@/catalog/grid";
import { TitledSection } from "@/catalog/TitledSection";
import { openStatsSeeAll } from "@/library/routes";
import { useLocalisation } from "@/localisation/localisation";

import { useTopAlbums, useTopArtists } from "./hooks";
import type { Ranked, StatsSong } from "./Stats";
import { MOST_PLAYED_ROWS } from "./statsSectionLayout";
import {
  RankedAlbums,
  RankedArtists,
  RankedSongs,
  RankingTabs,
  statsSongsContext,
} from "./StatsViews";

const useShown = <A,>(ranking: readonly A[] | undefined): readonly A[] =>
  useMemo(() => ranking?.slice(0, MOST_PLAYED_ROWS) ?? [], [ranking]);

function TopSongs({
  ranking,
  period,
  firstRows,
}: {
  ranking: readonly Ranked<StatsSong>[];
  period: StatsPeriod;
  firstRows?: number | undefined;
}) {
  return (
    <RankedSongs
      ranking={useShown(ranking)}
      queued={ranking}
      context={statsSongsContext(period)}
      firstRows={firstRows}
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
  firstSongRows,
}: {
  songs: readonly Ranked<StatsSong>[];
  period: StatsPeriod;
  ranking: StatsRanking;
  onRanking: (ranking: StatsRanking) => void;
  /** Top songs rows that start on screen in Stats' first frame. */
  firstSongRows?: number | undefined;
}) {
  const { strings } = useLocalisation();
  const { fontScale } = useWindowDimensions();
  const [showFirstRows, setShowFirstRows] = useState(true);
  const firstRows = showFirstRows ? firstSongRows : undefined;
  const choose = (next: StatsRanking) => {
    setShowFirstRows(false);
    onRanking(next);
  };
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
        <RankingTabs ranking={ranking} onChange={choose} />
        {/* As tall as a full ranking, however short each is: what follows stays put between toggles
            and while one is read. */}
        <View style={{ minHeight: MOST_PLAYED_ROWS * twoLineRowHeight(fontScale) }}>
          {ranking === "songs" && (
            <TopSongs ranking={songs} period={period} firstRows={firstRows} />
          )}
          {ranking === "artists" && <TopArtists period={period} />}
          {ranking === "albums" && <TopAlbums period={period} />}
        </View>
      </View>
    </TitledSection>
  );
}
