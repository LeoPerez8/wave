import { genreFamilyName, type GenreFamily, type RecapGenre } from "@wave/core";
import { View } from "react-native";

import { CELL, grid } from "@/catalog/grid";
import { useLocalisation } from "@/localisation/localisation";
import { MotionRow } from "@/motion/MotionRow";
import { MotionSlot } from "@/motion/MotionSlot";
import { Press } from "@/motion/Press";

import { ShareRow } from "./ChartParts";

/** Every genre family played with its share, its bar against the largest's: each opens its page. */
export function GenreShares({
  genres,
  onOpen,
}: {
  genres: readonly RecapGenre[];
  onOpen: (family: GenreFamily) => void;
}) {
  const { strings } = useLocalisation();
  const largest = genres[0]?.share ?? 1;
  return (
    <MotionSlot>
      {genres.map(({ family, share }) => {
        const name = genreFamilyName(family.name, strings);
        const percent = strings.stats.genrePercent(share);
        return (
          <MotionRow key={family.key}>
            <Press
              accessibilityRole="button"
              accessibilityLabel={`${name}, ${percent}`}
              haptic="selection"
              depth={0.015}
              onPress={() => onOpen(family)}
            >
              <View
                className="justify-center"
                style={{ minHeight: grid.libraryEntry, paddingVertical: CELL }}
              >
                <ShareRow label={name} value={percent} size={share / largest} />
              </View>
            </Press>
          </MotionRow>
        );
      })}
    </MotionSlot>
  );
}
