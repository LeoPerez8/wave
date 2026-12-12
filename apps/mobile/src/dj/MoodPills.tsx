import { DJ_MOOD_FILTERS, type DjMood } from "@wave/core";
import { View } from "react-native";

import { CatalogLine } from "@/catalog/CatalogLine";
import { CELL } from "@/catalog/grid";
import { TextButton } from "@/components/TextButton";
import { useLocalisation } from "@/localisation/localisation";

/**
 * DJ's Mood pills under their "Mood" line: Energetic, Relaxing and Upbeat,
 * each a checkbox that turns on or off on its own ([onToggle]). [moods] are
 * the ones on. DJ's Adjust and Discover's card (Magic Queue's own moods,
 * #2088) show the same pills; each keeps its moods apart.
 */
export function MoodPills({
  moods,
  disabled = false,
  onToggle,
  paddingTop,
}: {
  moods: readonly DjMood[];
  disabled?: boolean;
  onToggle: (mood: DjMood) => void;
  /** The gap over the "Mood" line. */
  paddingTop: number;
}) {
  const { strings } = useLocalisation();
  return (
    <View style={{ paddingTop }}>
      <CatalogLine header>{strings.dj.mood}</CatalogLine>
      <View className="flex-row flex-wrap" style={{ gap: CELL, paddingTop: CELL }}>
        {DJ_MOOD_FILTERS.map((mood) => {
          const on = moods.includes(mood);
          return (
            <TextButton
              key={mood}
              variant="pill"
              tone="secondary"
              label={strings.dj.moodNames[mood]}
              selected={on}
              disabled={disabled}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
              onPress={() => onToggle(mood)}
              style={{ paddingHorizontal: CELL * 2 }}
            />
          );
        })}
      </View>
    </View>
  );
}
