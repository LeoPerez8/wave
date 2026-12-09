import IconCheck from "@tabler/icons-react-native/IconCheck";
import { ICON } from "@wave/core";
import { useCallback, useEffect, useSyncExternalStore } from "react";
import { View } from "react-native";

import { CELL } from "@/catalog/grid";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { useLocalisation } from "@/localisation/localisation";

import { createInLibraryVisits } from "@/library/inLibraryVisits";

/** The pill's drawn height; its touch target reaches 48dp through slop, as Search's pills do. */
const PILL_HEIGHT = CELL * 4;
const SLOP = (48 - PILL_HEIGHT) / 2;

/** Each artist's visit: their page and its Songs screen share the filter. */
const visits = createInLibraryVisits();

/**
 * The In Library filter of the artist [key]'s visit and its toggle: off as a
 * visit starts, kept while the page or its Songs screen stays open.
 */
export const useInLibraryVisit = (key: string): readonly [on: boolean, toggle: () => void] => {
  useEffect(() => visits.hold(key), [key]);
  const on = useSyncExternalStore(visits.subscribe, () => visits.on(key));
  const toggle = useCallback(() => visits.toggle(key), [key]);
  return [on, toggle];
};

/**
 * In Library: narrows an artist's songs to the ones in the Library (Core's
 * `inLibraryFilter`). Search's filter pill, on its own and sized to its
 * label: filled in the accent with a check while on.
 */
export function InLibraryPill({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  const { strings } = useLocalisation();
  const label = strings.library.inLibrary;
  return (
    <TextButton
      variant="pill"
      tone="primary"
      label={label}
      accessibilityLabel={label}
      selected={on}
      onPress={onToggle}
      hitSlop={{ top: SLOP, bottom: SLOP }}
      style={{ minHeight: PILL_HEIGHT, paddingHorizontal: CELL * 1.5, alignSelf: "flex-start" }}
    >
      {(color) => (
        <View className="flex-row items-center" style={{ gap: CELL / 2 }}>
          {on && <IconCheck size={ICON.small.size} color={color} strokeWidth={ICON.small.stroke} />}
          <Text variant="footnote" weight={500} tone="none" style={{ color }}>
            {label}
          </Text>
        </View>
      )}
    </TextButton>
  );
}
