import IconCheck from "@tabler/icons-react-native/IconCheck";
import { ICON, type SearchFilter } from "@wave/core";
import { ScrollView, View } from "react-native";

import { CELL, grid } from "@/catalog/grid";
import { TextButton } from "@/components/TextButton";
import { Text } from "@/components/Text";
import { useLocalisation } from "@/localisation/localisation";

/** A pill's drawn height; its touch target reaches 48dp through slop. */
const PILL_HEIGHT = CELL * 4.5;
const SLOP = (48 - PILL_HEIGHT) / 2;

/**
 * Search's filter pills (#1815), a carousel under the field that runs edge to edge to show it
 * scrolls: [pills] in the carousel's order (those with results and those on, Core's
 * `searchFilterPills`).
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
        paddingVertical: SLOP,
      }}
    >
      {pills.map((filter) => {
        const selected = on.includes(filter);
        return (
          <TextButton
            key={filter}
            variant="pill"
            tone="primary"
            label={labels[filter]}
            accessibilityLabel={labels[filter]}
            selected={selected}
            onPress={() => onToggle(filter)}
            hitSlop={{ top: SLOP, bottom: SLOP }}
            style={{ minHeight: PILL_HEIGHT, paddingHorizontal: CELL * 2 }}
          >
            {(color) => (
              <View className="flex-row items-center" style={{ gap: CELL / 2 }}>
                {selected && (
                  <IconCheck size={ICON.small.size} color={color} strokeWidth={ICON.small.stroke} />
                )}
                <Text variant="subheadline" weight={500} tone="none" style={{ color }}>
                  {labels[filter]}
                </Text>
              </View>
            )}
          </TextButton>
        );
      })}
    </ScrollView>
  );
}
