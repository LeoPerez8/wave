import { sliderFraction, sliderValueAt, stepSlider, type SliderRange } from "@wave/core";
import * as Haptics from "expo-haptics";
import { useEffect, useRef } from "react";
import { Text, View } from "react-native";
import {
  GestureDetector,
  useExclusiveGestures,
  usePanGesture,
  useTapGesture,
} from "react-native-gesture-handler";
import { useSharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { grid } from "@/catalog/grid";
import { DISABLED_MARK, DISABLED_TEXT } from "@/theme/disabled";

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
  const last = useRef(value);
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
  const release = (): void => onRelease?.();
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
    scheduleOnRN(choose, next);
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
      <View className="flex-row flex-wrap items-baseline justify-between gap-x-2">
        <Text
          className={`max-w-full font-sans font-normal ${disabled ? DISABLED_TEXT : "text-foreground"} ${compact ? "text-body" : "text-title3"}`}
        >
          {label}
        </Text>
        <Text
          className="max-w-full font-sans text-body font-medium text-secondary"
          style={{ fontVariant: ["tabular-nums"] }}
        >
          {text}
        </Text>
      </View>
      <GestureDetector gesture={gesture}>
        <View
          onLayout={(event) => {
            width.set(event.nativeEvent.layout.width);
          }}
          // The touch target is a full row tall; the drawn track is thin.
          style={{ height: grid.row - 8, justifyContent: "center" }}
        >
          <View
            className="rounded-full bg-fill"
            style={{ height: TRACK, marginHorizontal: THUMB / 2 }}
          >
            <View
              className={`rounded-full ${disabled ? DISABLED_MARK : "bg-accent"}`}
              style={{ height: TRACK, width: `${fraction * 100}%` }}
            />
          </View>
          <View
            pointerEvents="none"
            className={`absolute rounded-full ${disabled ? DISABLED_MARK : "bg-accent"}`}
            style={{
              width: THUMB,
              height: THUMB,
              left: `${fraction * 100}%`,
              marginLeft: -fraction * THUMB,
            }}
          />
        </View>
      </GestureDetector>
    </View>
  );
}
