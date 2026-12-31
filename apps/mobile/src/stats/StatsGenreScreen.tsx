import IconChartBar from "@tabler/icons-react-native/IconChartBar";
import { genreFamilyName, type StatsPeriod } from "@wave/core";
import { useMemo, useState } from "react";
import { View } from "react-native";

import { CELL, grid } from "@/catalog/grid";
import { PlayShuffle } from "@/catalog/PlayShuffle";
import { PlayShuffleSkeleton } from "@/catalog/Skeletons";
import { EmptyState } from "@/components/EmptyState";
import { ScreenHeader } from "@/components/ScreenHeader";
import { SegmentedControl } from "@/components/SegmentedControl";
import { Text } from "@/components/Text";
import { FlightStage } from "@/motion/flightScene";
import { MotionSlot } from "@/motion/MotionSlot";
import { usePageFlight } from "@/motion/pageFlight";
import { PageBody } from "@/motion/rowPage";
import { useScreenContent } from "@/lib/screenTiming";
import { useLocalisation } from "@/localisation/localisation";
import { PageTopGradient } from "@/pageGradient/PageGradient";
import { playRankedSongs } from "@/playback/snapshotSongs";

import { useStatsGenre, useStatsGenres } from "./hooks";
import { NothingPlayed, GenreRanking, statsGenreContext } from "./StatsViews";
import { usePageArrival } from "./usePageArrival";

type Tab = "songs" | "artists";

function GenreGone() {
  const { strings } = useLocalisation();
  return (
    <>
      <ScreenHeader title={strings.stats.genres} />
      <View style={{ paddingHorizontal: grid.margin }}>
        <EmptyState
          icon={IconChartBar}
          title={strings.stats.rankingGoneTitle}
          message={strings.stats.rankingGoneMessage}
        />
      </View>
    </>
  );
}

function Genre({ family, period }: { family: string; period: StatsPeriod }) {
  const { strings } = useLocalisation();
  const [tab, setTab] = useState<Tab>("songs");
  const flight = usePageFlight();
  const page = usePageArrival(flight, useStatsGenre(family, period), true);
  useScreenContent(page !== undefined);
  // The bar tapped is in memory: the title and the share stand before the songs are read.
  const bar = useStatsGenres(period)?.find((genre) => genre.family.key === family);
  const known = bar ?? page;
  const context = useMemo(() => statsGenreContext(family, period), [family, period]);
  const play = (shuffle: boolean) => {
    if (page) {
      const songs = page.songs.map((entry) => entry.item);
      void playRankedSongs(songs, undefined, context, { shuffle });
    }
  };

  const header = (
    <View>
      <Text variant="footnote" tone="secondary">
        {known ? strings.stats.genre.shareOf[period](strings.stats.genrePercent(known.share)) : " "}
      </Text>
      <View style={{ paddingVertical: CELL * 2 }}>
        <SegmentedControl
          role="tab"
          fill
          label={strings.stats.genre.tabs}
          selected={tab}
          onSelect={setTab}
          segments={[
            { id: "songs", label: strings.stats.facts.songs },
            { id: "artists", label: strings.stats.facts.artists },
          ]}
        />
      </View>
      <MotionSlot swapKey={page === undefined ? "loading" : "ready"}>
        {tab === "songs" && (
          <View style={{ paddingBottom: CELL }}>
            {page === undefined ? (
              <PlayShuffleSkeleton />
            ) : (
              <PlayShuffle onPlay={() => play(false)} onShuffle={() => play(true)} />
            )}
          </View>
        )}
      </MotionSlot>
    </View>
  );
  return (
    <>
      <FlightStage flight={flight} />
      <ScreenHeader
        title={known ? genreFamilyName(known.family.name, strings) : strings.stats.genres}
      />
      {page === null ? (
        <View style={{ paddingHorizontal: grid.margin }}>
          <NothingPlayed period={period} />
        </View>
      ) : (
        <PageBody>
          <GenreRanking page={page} tab={tab} context={context} header={header} />
        </PageBody>
      )}
    </>
  );
}

/**
 * A genre family's page in Stats over the period its bar was tapped in: its share, and its songs
 * and artists as Stats' own rankings show them.
 */
export function StatsGenreScreen({
  route,
}: {
  route: { readonly family: string; readonly period: StatsPeriod } | undefined;
}) {
  return (
    <View className="flex-1 bg-background">
      <PageTopGradient />
      {route === undefined ? <GenreGone /> : <Genre {...route} />}
    </View>
  );
}
