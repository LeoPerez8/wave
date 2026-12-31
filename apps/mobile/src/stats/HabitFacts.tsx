import type { Ranked, StatsSong } from "@wave/client/db/statsQueries";
import {
  MOTION_MS,
  habitPartName,
  habitRecordLines,
  type HabitPart,
  type HabitRecords,
} from "@wave/core";
import { useMemo, useState } from "react";
import { useWindowDimensions, View } from "react-native";

import { CELL, twoLineRowHeight } from "@/catalog/grid";
import { SegmentedControl } from "@/components/SegmentedControl";
import { Text } from "@/components/Text";
import { Crossfade } from "@/motion/Crossfade";
import { useLocalisation } from "@/localisation/localisation";

import { RankedSongs } from "./StatsViews";

/** The year's records, a row each: the figure over what it is, and its day. */
export function HabitRecordRows({ records }: { records: HabitRecords }) {
  const { language } = useLocalisation();
  return (
    <View style={{ gap: CELL * 2 }}>
      {habitRecordLines(records, language).map(({ value, spoken, label, day, daySpoken }) => (
        <View
          key={label}
          accessible
          accessibilityLabel={`${label}, ${spoken}, ${daySpoken}`}
          className="flex-row items-center"
          style={{ gap: CELL }}
        >
          <View className="flex-1">
            <Text variant="title2" weight={500} tabular>
              {value}
            </Text>
            <Text variant="footnote" tone="secondary">
              {label}
            </Text>
          </View>
          <Text variant="footnote" tone="secondary">
            {day}
          </Text>
        </View>
      ))}
    </View>
  );
}

/** The songs played most in each part of the day, a tab a part; rows act as a ranking's do. */
export function HabitParts({ parts }: { parts: readonly HabitPart<Ranked<StatsSong>>[] }) {
  const { language, strings } = useLocalisation();
  const { fontScale } = useWindowDimensions();
  const [chosen, setChosen] = useState(parts[0]!.id);
  // A play removed meanwhile may have taken the chosen part with it.
  const { id, songs } = parts.find((part) => part.id === chosen) ?? parts[0]!;
  const context = useMemo(() => ({ kind: "stats", id: `habits-${id}` }) as const, [id]);
  const most = Math.max(...parts.map((part) => part.songs.length));
  return (
    <View style={{ gap: CELL * 2 }}>
      <SegmentedControl
        role="tab"
        fill
        label={strings.statsHabits.partsOfDay}
        selected={id}
        onSelect={setChosen}
        segments={parts.map((part) => {
          const { label, spoken } = habitPartName(part.id, language);
          return { id: part.id, label, accessibilityLabel: spoken };
        })}
      />
      {/* Room for the longest list, so the page's end doesn't move between tabs. */}
      <View style={{ minHeight: most * twoLineRowHeight(fontScale) }}>
        <Crossfade swapKey={id} duration={MOTION_MS.tabSwitch}>
          <RankedSongs ranking={songs} context={context} />
        </Crossfade>
      </View>
    </View>
  );
}
