import { memo } from "react";
import { View } from "react-native";
import Animated, { LayoutAnimationConfig } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CELL } from "@/catalog/grid";
import { BACKDROP } from "@/chrome/chrome";
import { enterContent, leaveContent } from "@/motion/MotionSlot";
import { useReducedMotion } from "@/motion/motionDuration";
import { SelectionBar, SelectionHeaderRow } from "@/selection/SelectionChrome";
import { useIsSelecting } from "@/selection/selection";

import { Background, type GroundColors } from "./Background";

/** The sheet's header row (the chevron and ⋯), which the selection's heading covers. */
export const NOW_PLAYING_HEADER = CELL * 7;

/**
 * Selection mode's chrome inside Now Playing, for whichever of its lists is
 * selecting (Up Next today): "N selected", Select All and Done over the
 * sheet's header, on the sheet's own gradient, and the glass action bar at its
 * foot, through the sheet's content (`BACKDROP.nowPlaying`). A list plugs in
 * by selecting with `place: "nowPlaying"` (`useListSelection`); the sheet
 * draws this last, over every page and Related.
 */
export const NowPlayingSelectionChrome = memo(function NowPlayingSelectionChrome({
  ground,
}: {
  ground: GroundColors;
}) {
  const insets = useSafeAreaInsets();
  const selecting = useIsSelecting("nowPlaying");
  const reduced = useReducedMotion();
  return (
    <LayoutAnimationConfig skipEntering skipExiting>
      {selecting && (
        <Animated.View
          className="absolute inset-0"
          pointerEvents="box-none"
          entering={reduced ? undefined : enterContent}
          exiting={reduced ? undefined : leaveContent}
        >
          <View
            className="absolute left-0 right-0 top-0 justify-center overflow-hidden"
            style={{ height: insets.top + NOW_PLAYING_HEADER, paddingTop: insets.top }}
          >
            <Background colors={ground} />
            <SelectionHeaderRow />
          </View>
          <SelectionBar backdropId={BACKDROP.nowPlaying} />
        </Animated.View>
      )}
    </LayoutAnimationConfig>
  );
});
