import { useState } from "react";
import { View, useWindowDimensions } from "react-native";
import Animated, { LayoutAnimationConfig } from "react-native-reanimated";

import { useThemeColor } from "@/theme/useThemeColor";
import {
  RADIUS,
  genreFamilyName,
  statsGenrePodium,
  type GenreFamily,
  type RecapGenre,
} from "@wave/core";

import { CELL, grid } from "@/catalog/grid";
import { Text } from "@/components/Text";
import { useLocalisation } from "@/localisation/localisation";
import { useReducedMotion } from "@/motion/motionDuration";
import { enterContent, leaveContent } from "@/motion/MotionSlot";
import { MotionSwap } from "@/motion/MotionSwap";
import { Press } from "@/motion/Press";
import { visibleCellTransition } from "@/motion/visibleCellTransition";

/** The rank number's line (Title 2) and the edge in the background colour between bars. */
const RANK_LINE = 28;
const EDGE = 2;

/**
 * The top five of [genres] on an overlapping podium. A tap on a bar or its name opens that family. A screen
 * reader hears the bars as one summary in rank order, then each name under them as a button.
 */
export function GenrePodium({
  genres,
  onOpen,
}: {
  genres: readonly RecapGenre[];
  onOpen: (family: GenreFamily) => void;
}) {
  const { strings } = useLocalisation();
  const window = useWindowDimensions();
  const { fontScale } = window;
  const reduced = useReducedMotion();
  const [foreground, background] = useThemeColor(["foreground", "background"]);
  // Between the page's margins, so its first frame has its height.
  const [width, setWidth] = useState(window.width - 2 * grid.margin);
  // The smallest bar still holds its rank number between its top edge and padding.
  const floor = EDGE + CELL + RANK_LINE * fontScale + CELL;
  const bars = statsGenrePodium(genres, width, floor, { foreground, background });
  const labelOf = (bar: (typeof bars)[number]) =>
    strings.stats.genreBarLabel(
      bar.rank,
      genreFamilyName(bar.family.name, strings),
      strings.stats.genrePercent(bar.share),
    );
  const summary = [...bars]
    .sort((a, b) => a.rank - b.rank)
    .map(labelOf)
    .join("; ");

  return (
    <View onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
      {width > 0 && (
        <LayoutAnimationConfig skipEntering>
          <View
            accessible
            accessibilityLabel={summary}
            style={{ height: Math.max(0, ...bars.map((bar) => bar.height)) }}
          >
            {/* Drawn back to front, so #1 covers its neighbours' inner edges. */}
            {[...bars]
              .sort((a, b) => a.layer - b.layer)
              .map((bar) => (
                <Animated.View
                  key={bar.family.key}
                  layout={reduced ? undefined : visibleCellTransition}
                  entering={reduced ? undefined : enterContent}
                  exiting={reduced ? undefined : leaveContent}
                  style={{
                    position: "absolute",
                    bottom: 0,
                    left: bar.left,
                    width: bar.width,
                    height: bar.height,
                  }}
                >
                  {/* Its own ground: a press dims the bar towards that, not to its neighbours' edges. */}
                  <View
                    style={{
                      flex: 1,
                      backgroundColor: background,
                      borderTopLeftRadius: RADIUS.tile,
                      borderTopRightRadius: RADIUS.tile,
                    }}
                  >
                    <Press
                      accessible={false}
                      importantForAccessibility="no"
                      onPress={() => onOpen(bar.family)}
                      style={{
                        flex: 1,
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
                    </Press>
                  </View>
                </Animated.View>
              ))}
          </View>
          <View style={{ flexDirection: "row", marginLeft: bars[0]?.visibleLeft ?? 0 }}>
            {bars.map((bar) => {
              const { key, name } = bar.family;
              const percent = strings.stats.genrePercent(bar.share);
              return (
                // By place: the name standing there changes under the bar that moved over it.
                <Press
                  key={bar.rank}
                  accessibilityRole="button"
                  accessibilityLabel={labelOf(bar)}
                  onPress={() => onOpen(bar.family)}
                  style={{
                    width: bar.visibleWidth,
                    minHeight: CELL * 6,
                    paddingTop: CELL,
                    paddingHorizontal: CELL / 4,
                    alignItems: "center",
                  }}
                >
                  <MotionSwap swapKey={key} align="center">
                    <Text
                      android_hyphenationFrequency="normal"
                      variant="footnote"
                      weight={500}
                      className="text-center"
                    >
                      {genreFamilyName(name, strings)}
                    </Text>
                  </MotionSwap>
                  <MotionSwap swapKey={percent} align="center">
                    <Text variant="caption" weight={500} tone="secondary" tabular>
                      {percent}
                    </Text>
                  </MotionSwap>
                </Press>
              );
            })}
          </View>
        </LayoutAnimationConfig>
      )}
    </View>
  );
}
