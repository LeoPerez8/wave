import IconRefresh from "@tabler/icons-react-native/IconRefresh";
import { ICON } from "@wave/core";
import { useRef } from "react";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

import { CELL, grid } from "@/catalog/grid";
import { IconButton } from "@/components/IconButton";
import { motionDuration, timingConfig, useReducedMotion } from "@/motion/motionDuration";

import { HEADING_TARGET_MARGIN } from "./homeOpening";

const TURN_MS = 600;
const TARGET = CELL * 6;
/** The target's room beside its drawing, the glyph's own 3dp included; it hangs over the right edge. */
const INSET = (TARGET - ICON.button.size) / 2 + 3;
/** Reaches the screen's edge, and up as far as a tab row under the heading covers the target. */
const REACH = { right: grid.margin - INSET, top: CELL } as const;
/** The room Refresh takes in a heading. */
export const REFRESH_WIDTH = TARGET - INSET;

/**
 * A Home heading's Refresh: its drawing ends flush with the grid under it, and its 48dp target
 * uses the space above and below the title line. Each tap turns the icon once, the way its
 * arrows point.
 */
export function RefreshButton({
  label,
  disabled,
  onPress,
}: {
  label: string;
  disabled: boolean;
  onPress: () => void;
}) {
  const reduced = useReducedMotion();
  const turns = useRef(0);
  const turned = useSharedValue(0);
  const style = useAnimatedStyle(() => ({ transform: [{ rotate: `${turned.get() * -360}deg` }] }));
  return (
    <IconButton
      size={TARGET}
      style={{ marginVertical: HEADING_TARGET_MARGIN, marginRight: -INSET }}
      hitSlop={REACH}
      label={label}
      disabled={disabled}
      tone="secondary"
      onPress={() => {
        if (!reduced) {
          // A tap mid-turn adds a turn to the one under way.
          turns.current += 1;
          turned.set(
            withTiming(turns.current, {
              ...timingConfig(motionDuration(TURN_MS)),
              easing: Easing.out(Easing.cubic),
            }),
          );
        }
        onPress();
      }}
      renderIcon={(color) => (
        <Animated.View style={style}>
          <IconRefresh size={ICON.button.size} color={color} strokeWidth={ICON.button.stroke} />
        </Animated.View>
      )}
    />
  );
}
