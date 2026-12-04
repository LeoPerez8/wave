import { useState } from "react";
import { View, useWindowDimensions } from "react-native";
import { useThemeColor } from "@/theme/useThemeColor";
import { RADIUS, genreFamilyName, statsGenrePodium, type RecapGenre } from "@wave/core";

import { CELL } from "@/catalog/grid";
import { Text } from "@/components/Text";
import { useLocalisation } from "@/localisation/localisation";

/** The rank number's line (Title 2) and the edge in the background colour between bars. */
const RANK_LINE = 28;
const EDGE = 2;

/** The top genres on an overlapping podium, read as one summary in rank order. */
export function GenrePodium({ genres }: { genres: readonly RecapGenre[] }) {
  const { strings } = useLocalisation();
  const { fontScale } = useWindowDimensions();
  const [foreground, background] = useThemeColor(["foreground", "background"]);
  const [width, setWidth] = useState(0);
  // The smallest bar still holds its rank number between its top edge and padding.
  const floor = EDGE + CELL + RANK_LINE * fontScale + CELL;
  const bars = statsGenrePodium(genres, width, floor, { foreground, background });
  const summary = [...bars]
    // oxlint-disable-next-line unicorn/no-array-sort -- sorts a fresh copy; Hermes lacks toSorted
    .sort((a, b) => a.rank - b.rank)
    .map((bar) =>
      strings.stats.genreBarLabel(
        bar.rank,
        genreFamilyName(bar.family.name, strings),
        strings.stats.genrePercent(bar.share),
      ),
    )
    .join("; ");

  return (
    <View
      accessible
      accessibilityLabel={summary}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
    >
      {width > 0 && (
        <>
          <View style={{ height: Math.max(0, ...bars.map((bar) => bar.height)) }}>
            {/* Drawn back to front, so #1 covers its neighbours' inner edges. */}
            {[...bars]
              // oxlint-disable-next-line unicorn/no-array-sort -- sorts a fresh copy; Hermes lacks toSorted
              .sort((a, b) => a.layer - b.layer)
              .map((bar) => (
                <View
                  key={bar.family.key}
                  style={{
                    position: "absolute",
                    bottom: 0,
                    left: bar.left,
                    width: bar.width,
                    height: bar.height,
                    alignItems: "center",
                    paddingTop: CELL,
                    // The rank centres on the part its neighbours leave showing.
                    paddingLeft: bar.visibleLeft - bar.left,
                    paddingRight: bar.left + bar.width - (bar.visibleLeft + bar.visibleWidth),
                    backgroundColor: bar.fill,
                    borderColor: background,
                    borderWidth: EDGE,
                    borderBottomWidth: 0,
                    borderTopLeftRadius: RADIUS.tile,
                    borderTopRightRadius: RADIUS.tile,
                  }}
                >
                  <Text
                    variant="title2"
                    weight={500}
                    tone="none"
                    tabular
                    style={{ color: bar.ink }}
                  >
                    {bar.rank}
                  </Text>
                </View>
              ))}
          </View>
          <View
            style={{ flexDirection: "row", marginTop: CELL, marginLeft: bars[0]?.visibleLeft ?? 0 }}
          >
            {bars.map((bar) => (
              <View
                key={bar.family.key}
                style={{
                  width: bar.visibleWidth,
                  paddingHorizontal: CELL / 4,
                  alignItems: "center",
                }}
              >
                <Text
                  android_hyphenationFrequency="normal"
                  variant="footnote"
                  weight={500}
                  className="text-center"
                >
                  {genreFamilyName(bar.family.name, strings)}
                </Text>
                <Text variant="caption" weight={500} tone="secondary" tabular>
                  {strings.stats.genrePercent(bar.share)}
                </Text>
              </View>
            ))}
          </View>
        </>
      )}
    </View>
  );
}
