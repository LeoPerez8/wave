import type { SearchFilter } from "@wave/core";
import { ScrollView } from "react-native";

import { CELL, grid } from "@/catalog/grid";
import { FILTER_PILL_SLOP, FilterPill } from "@/components/FilterPill";
import { useLocalisation } from "@/localisation/localisation";

/**
 * Search's filter pills (#1815), a carousel under the field that runs edge to edge to show it
 * scrolls: [pills] in the carousel's order (Core's `SEARCH_FILTERS`), shown before anything is
 * typed too.
 * An on pill is filled in the accent with a check mark, so it doesn't rely on colour alone,
 * and each is a button announced with its selected state. Tapping one turns it on or off.
 */
export function SearchFilterPills({
  pills,
  on,
  onToggle,
}: {
  pills: readonly SearchFilter[];
  on: readonly SearchFilter[];
  onToggle: (filter: SearchFilter) => void;
}) {
  const { strings } = useLocalisation();
  const labels: Readonly<Record<SearchFilter, string>> = {
    songs: strings.playbackText.songs,
    coversAndRemixes: strings.playbackText.coversAndRemixes,
    albums: strings.playbackText.albums,
    artists: strings.playbackText.artists,
    lyrics: strings.playbackText.lyricsSearchSection,
  };
  if (pills.length === 0) return null;
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      accessibilityLabel={strings.playbackText.searchFilters}
      style={{ flexGrow: 0 }}
      contentContainerStyle={{
        gap: CELL,
        paddingHorizontal: grid.margin,
        paddingVertical: FILTER_PILL_SLOP,
      }}
    >
      {pills.map((filter) => {
        const selected = on.includes(filter);
        return (
          <FilterPill
            key={filter}
            label={labels[filter]}
            selected={selected}
            onPress={() => onToggle(filter)}
          />
        );
      })}
    </ScrollView>
  );
}
