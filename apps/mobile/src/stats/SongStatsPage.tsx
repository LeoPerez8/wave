import { fullRadius, RADIUS, songStats, type SongStatsChart } from "@wave/core";
import { useMemo } from "react";
import { View } from "react-native";

import { Artwork } from "@/catalog/Artwork";
import { CELL, grid } from "@/catalog/grid";
import { TitledSection } from "@/catalog/TitledSection";
import { useChromeInset } from "@/chrome/chrome";
import { ScreenHeader } from "@/components/ScreenHeader";
import { StagedSections } from "@/components/StagedSections";
import { Text } from "@/components/Text";
import { useMemorySongCover } from "@/library/libraryMemory";
import type { StatsOfSong } from "@/library/routes";
import { useScreenContent } from "@/lib/screenTiming";
import { useListScroll } from "@/lib/useListScroll";
import { useLocalisation } from "@/localisation/localisation";
import { HeldAnimatedScrollView } from "@/motion/HeldScrollLock";
import { PageTopGradient } from "@/pageGradient/PageGradient";
import { useThemeColor } from "@/theme/useThemeColor";

import { BarChart } from "./BarChart";
import { useSongStats } from "./songStatsQuery";
import { StatFacts } from "./StatFacts";
import { NothingPlayed } from "./StatsViews";

const COVER = CELL * 11;
/** The hours' bars, lower than the months'. */
const HOURS_HEIGHT = CELL * 8;
/** A section's height for `StagedSections`, on the short side. */
const SECTION_ESTIMATE = CELL * 14;

/** The song the page is of, drawn on its first frame from what the card and memory know. */
function SongHead({ song: { detailed, title, artist } }: { song: StatsOfSong }) {
  const cover = useMemorySongCover(detailed.trackId);
  return (
    <View className="flex-row items-center" style={{ gap: CELL * 2, marginVertical: CELL * 2 }}>
      <Artwork
        identity={{ title, artist, videoId: detailed.song?.videoId }}
        uri={cover ?? detailed.song?.artworkUrl ?? undefined}
        size={COVER}
        radius={RADIUS.tile}
        sharp
      />
      <View className="flex-1">
        <Text variant="title3" weight={500} verbatim numberOfLines={2}>
          {title}
        </Text>
        <Text variant="subheadline" tone="secondary" numberOfLines={1}>
          {artist}
        </Text>
      </View>
    </View>
  );
}

const Chart = ({ chart, height }: { chart: SongStatsChart; height?: number }) => (
  <BarChart
    bars={chart.bars.map((value) => ({ value }))}
    axis={chart.axis}
    summary={chart.summary}
    {...(height !== undefined && { height })}
  />
);

/** How much of the track [share] fills; the line over it says the figure. */
function Meter({ share }: { share: number }) {
  const [accent, fill] = useThemeColor(["accent", "fill"]);
  const bar = { height: CELL, borderRadius: fullRadius(CELL) };
  return (
    <View style={{ ...bar, backgroundColor: fill }}>
      <View style={{ ...bar, width: `${share * 100}%`, backgroundColor: accent }} />
    </View>
  );
}

/** A song's stats, opened from Song Details (Core's `songStats` decides what shows). */
export function SongStatsPage({ song }: { song: StatsOfSong }) {
  const { language, strings } = useLocalisation();
  const text = strings.songStats;
  const plays = useSongStats(song.detailed);
  useScreenContent(plays !== undefined);
  const shown = useMemo(
    () => (plays === undefined ? undefined : songStats(plays, language)),
    [plays, language],
  );
  const bottomInset = useChromeInset();
  const { scrollRef } = useListScroll(0);
  return (
    <View className="flex-1 bg-background">
      <PageTopGradient />
      <ScreenHeader title={text.title} />
      <HeldAnimatedScrollView
        ref={scrollRef}
        scrollEventThrottle={16}
        contentContainerStyle={{ paddingHorizontal: grid.margin, paddingBottom: bottomInset }}
      >
        <SongHead song={song} />
        {shown === null && <NothingPlayed period="all" />}
        {shown != null && (
          <StagedSections name="SongStatsSections" estimate={SECTION_ESTIMATE}>
            <View style={{ marginTop: CELL * 2 }}>
              <StatFacts facts={shown.facts} />
            </View>
            {shown.months !== null && (
              <TitledSection title={text.months}>
                <Chart chart={shown.months} />
              </TitledSection>
            )}
            {shown.toTheEnd !== null && (
              <TitledSection title={text.toTheEnd}>
                <View style={{ gap: CELL }}>
                  <Text variant="body">{shown.toTheEnd.line}</Text>
                  <Meter share={shown.toTheEnd.share} />
                </View>
              </TitledSection>
            )}
            {shown.hours !== null && (
              <TitledSection title={text.hours}>
                <Chart chart={shown.hours} height={HOURS_HEIGHT} />
              </TitledSection>
            )}
          </StagedSections>
        )}
      </HeldAnimatedScrollView>
    </View>
  );
}
