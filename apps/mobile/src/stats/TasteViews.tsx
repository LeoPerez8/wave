import { statsDeviceLine, type PlaysByDecade, type statsLibraryHeard } from "@wave/core";
import { useState } from "react";
import { View } from "react-native";

import { EntryRow } from "@/catalog/EntryRow";
import { CELL } from "@/catalog/grid";
import { SegmentedControl } from "@/components/SegmentedControl";
import { Text } from "@/components/Text";
import { openStatsDecade, openStatsNeverPlayed } from "@/library/routes";
import { MotionSwap } from "@/motion/MotionSwap";
import { useLocalisation } from "@/localisation/localisation";

import { BarChart } from "./BarChart";
import { ShareBar } from "./ChartParts";
import { decadeDigits, useDecadeFlight } from "./decadeFlight";
import { RankedSongs } from "./StatsViews";
import type { HeardOnDevice } from "./taste";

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
  const { away, fly } = useDecadeFlight();
  return (
    <View style={{ gap: CELL * 1.5 }}>
      <Text variant="body">{text.mostHeard(percent, most)}</Text>
      <BarChart
        bars={bars.map(({ decade, plays }) => ({
          value: plays,
          openLabel: plays === 0 ? undefined : text.openDecade(decade, strings.stats.plays(plays)),
        }))}
        axis={bars.map(({ decade }) => decadeDigits(decade))}
        summary={text.decadesSummary(bars[0]!.decade, bars.at(-1)!.decade, percent, most)}
        strong={strongest}
        away={away}
        onOpen={(index, bar) => {
          const { decade, songs } = bars[index]!;
          fly(index, decade, songs, bar);
          openStatsDecade(decade, songs);
        }}
      />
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
      <MotionSwap swapKey={shown.device} wraps>
        <Text variant="body" accessibilityLabel={line.spoken}>
          {line.text}
        </Text>
      </MotionSwap>
      <RankedSongs
        key={shown.device}
        ranking={shown.songs}
        animateChanges
        context={shown.context}
      />
    </View>
  );
}
