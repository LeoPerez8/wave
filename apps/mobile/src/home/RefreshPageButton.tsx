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

import { QUEUE_FOOTER } from "./homeOpening";

const TURN_MS = 600;
/** Reaches the screen's edge, the empty footer beside it and the gap over the next heading. */
const REACH = { left: CELL * 5, right: grid.margin, bottom: CELL * 2 } as const;

/** Magic Queue's Refresh: each tap turns its icon once, the way its arrows point. */
export function RefreshPageButton({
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
      size={QUEUE_FOOTER}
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
