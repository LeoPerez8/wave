import { useLocalisation } from "@/localisation/localisation";
import { useViewabilityAmount } from "@legendapp/list/react-native";
import { MotionSlot } from "@/motion/MotionSlot";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useWindowDimensions, View } from "react-native";

import { Text } from "@/components/Text";

import { CELL } from "@/catalog/grid";
import { TitleHead } from "@/catalog/TitleHead";
import { TotalsLine } from "@/catalog/TotalsLine";
import type { SongRow } from "@wave/client";
import { perfMark, useRenderCount } from "@/perf/perf";

import { useArtistStats } from "./hooks";
import { RankedSongs } from "./StatsViews";

/**
 * An artist page's stats over all time, over the songs whose credit names
 * the artist, as in Stats (a collaboration counts for each of its artists):
 * plays, minutes listened, songs listened out of theirs and when they were
 * last played, then their most played songs (tapping one plays that list
 * from it). An artist never played reads so in one line, without the list.
 */
export function ArtistStatsBlock({
  artistId,
  songs,
}: {
  artistId: number;
  /** The artist's songs on the page; the block is read again when they change. */
  songs: readonly SongRow[];
}) {
  const { strings } = useLocalisation();
  useRenderCount("ArtistStatsBlock");
  const stats = useArtistStats(artistId, songs);
  const context = useMemo(() => ({ kind: "stats", id: `artist-${artistId}` }) as const, [artistId]);
  // The page's response in the release runner's push-artist scenario: the block on screen.
  useEffect(() => {
    if (stats === undefined) return;
    const frame = requestAnimationFrame(() =>
      perfMark("artist.stats", stats.played ? "played" : "not played"),
    );
    return () => cancelAnimationFrame(frame);
  }, [stats]);
  const { fontScale } = useWindowDimensions();
  const [visible, setVisible] = useState(false);
  useViewabilityAmount(useCallback(({ sizeVisible }) => setVisible(sizeVisible > 0), []));
  return (
    <View>
      <TitleHead label={strings.home.sections.stats} />
      <MotionSlot
        active={visible}
        swapKey={stats === undefined ? "loading" : stats.played ? "played" : "empty"}
      >
        {stats === undefined ? (
          // Two subheadline lines and the gap between them, as in the summary below.
          <View style={{ height: 40 * fontScale + CELL / 2 }} />
        ) : (
          <>
            {stats.played ? (
              <View style={{ gap: CELL / 2 }}>
                <TotalsLine totals={[stats.plays, stats.minutesListened, stats.songsListened]} />
                <Text variant="subheadline" tone="secondary">
                  {stats.lastPlayed}
                </Text>
              </View>
            ) : (
              <Text variant="subheadline" tone="secondary">
                {strings.stats.notPlayedYet}
              </Text>
            )}
            {stats.played && stats.mostPlayed.length > 0 && (
              <View>
                <TitleHead label={strings.stats.mostPlayed} />
                <RankedSongs immediate ranking={stats.mostPlayed} context={context} />
              </View>
            )}
          </>
        )}
      </MotionSlot>
    </View>
  );
}
