import type { Catalogue } from "@wave/core";
import { View } from "react-native";

import { EntryRow } from "@/catalog/EntryRow";
import { CELL } from "@/catalog/grid";
import {
  openStatsDiscovery,
  openStatsHabits,
  openStatsSongs,
  openStatsTaste,
} from "@/library/routes";
import { useLocalisation } from "@/localisation/localisation";

interface StatsPageRow {
  readonly label: (strings: Catalogue) => string;
  readonly open: () => void;
}

/** The pages Stats opens, one line each, in order: Songs, Habits, Discovery, Taste and Library. */
const PAGES: readonly StatsPageRow[] = [
  { label: (strings) => strings.statsSongs.title, open: openStatsSongs },
  { label: (strings) => strings.statsHabits.title, open: openStatsHabits },
  { label: (strings) => strings.statsDiscovery.title, open: openStatsDiscovery },
  { label: (strings) => strings.statsTaste.title, open: openStatsTaste },
];

/** Stats' last rows, which open its other pages. */
export function StatsPageRows() {
  const { strings } = useLocalisation();
  return (
    <View style={{ marginTop: CELL * 5 }}>
      {PAGES.map(({ label, open }, index) => (
        <EntryRow
          key={label(strings)}
          label={label(strings)}
          onPress={open}
          divider={index < PAGES.length - 1}
        />
      ))}
    </View>
  );
}
