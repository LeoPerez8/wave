import type { DiscoveredArtist } from "@wave/client/db/discovery";
import { chartShade, RADIUS, type Discovery } from "@wave/core";
import { View } from "react-native";

import { CELL } from "@/catalog/grid";
import { Text } from "@/components/Text";
import { useLocalisation } from "@/localisation/localisation";
import { useThemeColor } from "@/theme/useThemeColor";

import { PlayedArtistRow } from "./PlayedEntityViews";

type Shown = Discovery<DiscoveredArtist>;

/** The two-part bar's height, and its legend's mark. */
const SPLIT = CELL * 3.5;
const MARK = 10;

function LegendItem({ label, colour }: { label: string; colour: string }) {
  return (
    <View className="flex-row items-center" style={{ gap: 6 }}>
      <View
        style={{ width: MARK, height: MARK, borderRadius: RADIUS.badge, backgroundColor: colour }}
      />
      <Text variant="footnote" tone="secondary">
        {label}
      </Text>
    </View>
  );
}

/** How many songs were new, and the share of plays they took: one summary to a screen reader. */
export function NewMusic({ newMusic }: { newMusic: NonNullable<Shown["newMusic"]> }) {
  const { strings } = useLocalisation();
  const [accent, background] = useThemeColor(["accent", "background"]);
  const known = chartShade(accent, background, 0.4);
  const { newPercent, knownPercent } = newMusic;
  const text = strings.statsDiscovery;
  const songs = text.newSongs(newMusic.songs);
  const labels = [text.newShare(newPercent), text.knownShare(knownPercent)] as const;
  return (
    <View accessible accessibilityLabel={[songs, ...labels].join(" ")} style={{ gap: CELL * 1.5 }}>
      <Text variant="body">{songs}</Text>
      <View className="flex-row" style={{ gap: 2, height: SPLIT }}>
        <View style={{ flex: newPercent, borderRadius: RADIUS.row, backgroundColor: accent }} />
        <View style={{ flex: knownPercent, borderRadius: RADIUS.row, backgroundColor: known }} />
      </View>
      <View className="flex-row flex-wrap" style={{ columnGap: CELL * 2, rowGap: CELL / 2 }}>
        <LegendItem label={labels[0]} colour={accent} />
        <LegendItem label={labels[1]} colour={known} />
      </View>
    </View>
  );
}

/** The artists discovered, each with the song that led to them, or that they were dropped. */
export function DiscoveredArtists({ artists }: { artists: Shown["artists"] }) {
  const { strings } = useLocalisation();
  const text = strings.statsDiscovery;
  return (
    <View>
      {artists.map(({ item, countedPlays, firstSong, stayed }, index) => {
        const detail = (plays: string): string => {
          if (!stayed) return text.thenStopped(plays);
          return firstSong === null ? plays : text.cameInWith(plays, firstSong);
        };
        return (
          <PlayedArtistRow
            key={item.id}
            artist={item}
            index={index}
            detail={detail(strings.stats.compactPlays(countedPlays))}
            spokenDetail={detail(strings.stats.plays(countedPlays))}
          />
        );
      })}
    </View>
  );
}

/** The largest sources of plays, each bar against the largest: one summary to a screen reader. */
export function PlaySources({ sources }: { sources: Shown["sources"] }) {
  const { strings } = useLocalisation();
  const [accent, fill] = useThemeColor(["accent", "fill"]);
  const text = strings.statsDiscovery;
  const rows = sources.map(({ source, percent, size, skippedPercent }) => ({
    source,
    size,
    share: text.sourceShare(text.source[source], percent),
    skipped: skippedPercent === null ? undefined : text.skipped(skippedPercent),
  }));
  const summary = rows
    .map(({ share, skipped }) => (skipped === undefined ? share : `${share}, ${skipped}`))
    .join("; ");
  return (
    <View accessible accessibilityLabel={summary} style={{ gap: CELL * 2 }}>
      {rows.map(({ source, size, share, skipped }) => (
        <View key={source} style={{ gap: 6 }}>
          <View className="flex-row justify-between" style={{ gap: CELL }}>
            <Text variant="body" className="flex-1">
              {share}
            </Text>
            {skipped !== undefined && (
              <Text variant="footnote" tone="secondary" tabular>
                {skipped}
              </Text>
            )}
          </View>
          <View style={{ height: CELL, borderRadius: RADIUS.row, backgroundColor: fill }}>
            <View
              style={{
                height: CELL,
                borderRadius: RADIUS.row,
                width: `${size * 100}%`,
                backgroundColor: accent,
              }}
            />
          </View>
        </View>
      ))}
    </View>
  );
}
