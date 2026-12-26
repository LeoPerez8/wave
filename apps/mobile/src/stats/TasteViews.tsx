import {
  chartShade,
  genreFamilyName,
  RADIUS,
  statsDeviceLine,
  type PlaysByDecade,
  type StatsGenreMonths,
  type statsLibraryHeard,
} from "@wave/core";
import { useState } from "react";
import { useWindowDimensions, View } from "react-native";

import { EntryRow } from "@/catalog/EntryRow";
import { CELL, grid } from "@/catalog/grid";
import { SegmentedControl } from "@/components/SegmentedControl";
import { Text } from "@/components/Text";
import { openStatsDecade, openStatsNeverPlayed } from "@/library/routes";
import { useLocalisation } from "@/localisation/localisation";
import { useThemeColor } from "@/theme/useThemeColor";

import { BarChart } from "./BarChart";
import { ChartAxis, LegendItem, ShareBar } from "./ChartParts";
import { RankedSongs } from "./StatsViews";
import type { HeardOnDevice } from "./taste";

const MONTHS_HEIGHT = 150;
/** How far each family's shade stands from the background, the largest first and the others last. */
const SHADES = [1, 0.62, 0.38];
const OTHER_SHADE = 0.18;

/** The musical age: the number, and nothing that explains it. */
export function MusicalAge({ age }: { age: number }) {
  const { yearsOld } = useLocalisation().strings.statsTaste;
  return (
    <View
      accessible
      accessibilityLabel={`${age} ${yearsOld}`}
      className="flex-row items-end"
      style={{ gap: CELL * 1.5 }}
    >
      <Text variant="index" tabular>
        {age}
      </Text>
      <Text variant="title3" style={{ paddingBottom: CELL }}>
        {yearsOld}
      </Text>
    </View>
  );
}

/** Plays by decade of release, the one heard most at full colour. A bar opens its songs. */
export function DecadesHeard({ decades }: { decades: PlaysByDecade }) {
  const { strings } = useLocalisation();
  const text = strings.statsTaste;
  const { bars, strongest, percent } = decades;
  const most = bars[strongest]!.decade;
  return (
    <View style={{ gap: CELL * 1.5 }}>
      <Text variant="body">{text.mostHeard(percent, most)}</Text>
      <BarChart
        bars={bars.map(({ decade, plays }) => ({
          value: plays,
          openLabel: plays === 0 ? undefined : text.openDecade(decade, strings.stats.plays(plays)),
        }))}
        axis={bars.map(({ decade }) => String(decade % 100).padStart(2, "0"))}
        summary={text.decadesSummary(bars[0]!.decade, bars.at(-1)!.decade, percent, most)}
        strong={strongest}
        onOpen={(index) => openStatsDecade(bars[index]!.decade)}
      />
    </View>
  );
}

/** The largest genre families in each month, stacked to a whole: one summary to a screen reader. */
export function GenreMonths({ genres }: { genres: StatsGenreMonths }) {
  const { strings } = useLocalisation();
  const text = strings.statsTaste;
  const width = useWindowDimensions().width - 2 * grid.margin;
  const [accent, background] = useThemeColor(["accent", "background"]);
  const parts = [
    ...genres.families.map(({ family, share }, index) => ({
      name: genreFamilyName(family.name, strings),
      share,
      colour: chartShade(accent, background, SHADES[index]!),
    })),
    {
      name: text.otherGenres,
      share: genres.other,
      colour: chartShade(accent, background, OTHER_SHADE),
    },
  ];
  const shown = parts.filter(({ share }) => share > 0);
  const shares = shown.map(({ name, share }) => text.genreShare(name, Math.round(share * 100)));
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={text.genreMonthsSummary(genres.from, genres.to, shares.join(", "))}
      style={{ gap: CELL * 1.5 }}
    >
      <View>
        <View className="flex-row" style={{ height: MONTHS_HEIGHT, gap: 2 }}>
          {genres.months.map((month, index) => (
            <View key={index} className="flex-1 flex-col-reverse" style={{ gap: 2 }}>
              {month?.map((share, part) =>
                share === 0 ? null : (
                  <View
                    key={parts[part]!.name}
                    style={{
                      flex: share,
                      borderRadius: RADIUS.badge,
                      backgroundColor: parts[part]!.colour,
                    }}
                  />
                ),
              )}
            </View>
          ))}
        </View>
        <ChartAxis labels={genres.axis} bars={genres.months.length} width={width} />
      </View>
      <View className="flex-row flex-wrap" style={{ columnGap: CELL * 2, rowGap: CELL / 2 }}>
        {shown.map(({ name, colour }) => (
          <LegendItem key={name} label={name} colour={colour} />
        ))}
      </View>
    </View>
  );
}

/** How much of the Library was heard, and the songs that never were. */
export function LibraryHeard({
  library,
}: {
  library: NonNullable<ReturnType<typeof statsLibraryHeard>>;
}) {
  const text = useLocalisation().strings.statsTaste;
  return (
    <View style={{ gap: CELL }}>
      <Text variant="body">{text.songsHeard(library.heard, library.songs)}</Text>
      <ShareBar size={library.share} />
      {library.never > 0 && (
        <EntryRow
          label={text.neverPlayed}
          count={library.never}
          divider={false}
          onPress={openStatsNeverPlayed}
        />
      )}
    </View>
  );
}

/** Time and top songs on each device, a tab for each one music was heard on. */
export function DevicesHeard({ devices }: { devices: readonly HeardOnDevice[] }) {
  const { language, strings } = useLocalisation();
  const text = strings.statsTaste;
  const [chosen, setChosen] = useState(devices[0]!.device);
  // A device whose last play was removed leaves its tab.
  const shown = devices.find(({ device }) => device === chosen) ?? devices[0]!;
  const line = statsDeviceLine(shown, language);
  return (
    <View style={{ gap: CELL * 1.5 }}>
      <SegmentedControl
        role="tab"
        fill
        label={text.deviceTabs}
        selected={shown.device}
        onSelect={setChosen}
        segments={devices.map(({ device }) => ({ id: device, label: text.device[device] }))}
      />
      <Text variant="body" accessibilityLabel={line.spoken}>
        {line.text}
      </Text>
      <RankedSongs key={shown.device} ranking={shown.songs} context={shown.context} />
    </View>
  );
}
