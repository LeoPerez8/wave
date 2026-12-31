import { MOTION_MS, sliderFraction, sliderValueAt, stepSlider, type SliderRange } from "@wave/core";
import * as Haptics from "expo-haptics";
import { useEffect, useLayoutEffect, useRef } from "react";
import { View } from "react-native";
import {
  GestureDetector,
  useExclusiveGestures,
  usePanGesture,
  useTapGesture,
} from "react-native-gesture-handler";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { grid } from "@/catalog/grid";
import { countInteraction } from "@/lib/interactionCounts";
import { motionDuration, timingConfig, useReducedMotion } from "@/motion/motionDuration";
import { DISABLED_MARK } from "@/theme/disabled";

import { SettingsRow } from "./SettingsRow";

type Props = {
  label: string;
  value: number;
  range: SliderRange;
  /** The value as shown next to the label and read out by screen readers, e.g. "140 ms". */
  format: (value: number) => string;
  /** Called with each new value while dragging (only when it lands on a different step). */
  onChange: (value: number) => void;
  /** Called when the finger leaves the slider after a drag or a tap (not for TalkBack's steps). */
  onRelease?: () => void;
  /** In a card (a section's level card): the label at body size, the rows closer together. */
  compact?: boolean;
  /** Shown dimmed, taking no touch and no screen-reader step. */
  disabled?: boolean;
};

const THUMB = 24;
const TRACK = 4;
/** Horizontal movement that turns a touch into a drag; a vertical one stays with the list. */
const DRAG_SLOP = 6;

/**
 * Settings' slider: a label with its current value, over a track with a thumb.
 * Drag or tap the track to choose; values land on the range's steps.
 * Screen readers adjust it one step at a time. A drag finds the step under the
 * finger on the UI thread and calls JS only when it changes (Performance rule 7).
 */
export function SettingsSlider({
  label,
  value,
  range,
  format,
  onChange,
  onRelease,
  compact = false,
  disabled = false,
}: Props) {
  const width = useSharedValue(0);
  const reduced = useReducedMotion();
  const last = useRef(value);
  /** The step the drag last asked for, until it is drawn. */
  const dragged = useRef<number | undefined>(undefined);
  // The step the drag last landed on, as the UI thread knows it.
  const landed = useSharedValue(value);
  useEffect(() => {
    last.current = value;
    landed.set(value);
  }, [value, landed]);

  const choose = (next: number) => {
    if (next === last.current) return;
    last.current = next;
    void Haptics.selectionAsync();
    onChange(next);
  };
  const drag = (next: number) => {
    dragged.current = next;
    choose(next);
  };
  const release = (): void => {
    countInteraction("swipe");
    onRelease?.();
  };
  // The thumb's centre travels between the track's ends, inset by half a thumb.
  const at = (x: number) => {
    "worklet";
    return sliderValueAt(x - THUMB / 2, width.get() - THUMB, range);
  };
  const follow = (x: number) => {
    "worklet";
    const next = at(x);
    if (next === landed.get()) return;
    landed.set(next);
    scheduleOnRN(drag, next);
  };

  const pan = usePanGesture({
    activeOffsetX: [-DRAG_SLOP, DRAG_SLOP],
    failOffsetY: [-DRAG_SLOP * 2, DRAG_SLOP * 2],
    enabled: !disabled,
    onActivate: (event) => {
      "worklet";
      follow(event.x);
    },
    onUpdate: (event) => {
      "worklet";
      follow(event.x);
    },
    onDeactivate: () => {
      "worklet";
      scheduleOnRN(release);
    },
  });
  const tap = useTapGesture({
    enabled: !disabled,
    runOnJS: true,
    // A tap activates as the finger lifts.
    onActivate: (event) => {
      choose(at(event.x));
      onRelease?.();
    },
  });
  const gesture = useExclusiveGestures(pan, tap);

  const text = format(value);
  const fraction = sliderFraction(value, range);
  // The step a finger is dragging to shows under it at once. A tap, TalkBack or a reset slides there.
  const filled = useSharedValue(fraction);
  const drawn = useRef(fraction);
  useLayoutEffect(() => {
    const direct = dragged.current === value;
    dragged.current = undefined;
    if (drawn.current === fraction) return;
    drawn.current = fraction;
    filled.set(
      direct || reduced
        ? fraction
        : withTiming(fraction, {
            ...timingConfig(motionDuration(MOTION_MS.tabSwitch)),
            easing: Easing.out(Easing.cubic),
          }),
    );
  }, [value, fraction, filled, reduced]);
  const fillStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: `${filled.get() * 100 - 100}%` as const }],
  }));
  // Of its rail, a thumb shorter than the slider.
  const thumbStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: `${filled.get() * 100}%` as const }],
  }));

  return (
    <View
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ min: range.min, max: range.max, now: value, text }}
      accessibilityState={{ disabled }}
      accessibilityActions={disabled ? [] : [{ name: "increment" }, { name: "decrement" }]}
      onAccessibilityAction={(event) => {
        if (disabled) return;
        onChange(stepSlider(value, event.nativeEvent.actionName === "increment" ? 1 : -1, range));
      }}
      className={compact ? "pt-2" : "pb-1 pt-3"}
    >
      <SettingsRow label={label} value={text} dimmed={disabled} compact={compact} />
      <GestureDetector gesture={gesture}>
        <View
          onLayout={(event) => {
            width.set(event.nativeEvent.layout.width);
          }}
          // The touch target is a full row tall; the drawn track is thin.
          style={{ height: grid.row - 8, justifyContent: "center" }}
        >
          <View
            className="overflow-hidden rounded-full bg-fill"
            style={{ height: TRACK, marginHorizontal: THUMB / 2 }}
          >
            <Animated.View
              className={`rounded-full ${disabled ? DISABLED_MARK : "bg-accent"}`}
              style={[{ height: TRACK }, fillStyle]}
            />
          </View>
          <Animated.View
            pointerEvents="none"
            className="absolute left-0"
            style={[{ right: THUMB }, thumbStyle]}
          >
            <View
              className={`rounded-full ${disabled ? DISABLED_MARK : "bg-accent"}`}
              style={{ width: THUMB, height: THUMB }}
            />
          </Animated.View>
        </View>
      </GestureDetector>
    </View>
  );
}
