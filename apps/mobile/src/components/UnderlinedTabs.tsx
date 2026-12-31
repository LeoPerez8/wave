import { fullRadius, MOTION_MS } from "@wave/core";
import { useCallback, useEffect, useRef, useState } from "react";
import { type ScrollViewInstance, View } from "react-native";
import Animated, {
  Easing,
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { CELL } from "@/catalog/grid";
import { Text } from "@/components/Text";
import { HeldScrollView } from "@/motion/HeldScrollLock";
import { Press } from "@/motion/Press";
import { motionDuration, timingConfig, useReducedMotion } from "@/motion/motionDuration";
import { useThemeColor } from "@/theme/useThemeColor";
import { selectionTiming } from "./selectionTiming";
import { measuredBounds } from "./measuredBounds";

// Home sections already supply 12dp above and below each child. Apply this outside
// the motion slot so clipping its contents never cuts into the touch targets.
export const sectionTabMargins = { marginTop: -CELL, marginBottom: -CELL * 1.5 };

// Adjacent targets share the 24dp between labels. The outside edges stay flush.
const inset = CELL * 1.5;
const marker = { bottom: CELL, height: 3, borderRadius: fullRadius(3), left: 0 };
const TINT_EASE = Easing.out(Easing.cubic);

type Bounds = { x: number; width: number };
type Swipe = { position: SharedValue<number>; boundary: number };

/** Between two lists only the page crossing their boundary moves the line. */
function SwipeMarker({ position, boundary, start, end }: Swipe & { start: Bounds; end: Bounds }) {
  const underline = useAnimatedStyle(() => {
    const progress = Math.min(1, Math.max(0, position.get() - boundary));
    return {
      width: start.width + (end.width - start.width) * progress,
      transform: [{ translateX: start.x + (end.x - start.x) * progress }],
    };
  });
  return (
    <Animated.View
      pointerEvents="none"
      className="absolute bg-accent"
      style={[marker, underline]}
    />
  );
}

/** A swipe on the page or a remembered choice can select a tab beyond the viewport. */
export function UnderlinedTabs<Id extends string>({
  segments,
  selected,
  onSelect,
  label,
  swipe,
}: {
  segments: readonly { id: Id; label: string }[];
  selected: Id;
  onSelect: (id: Id) => void;
  label: string;
  swipe?: Swipe;
}) {
  const strip = useRef<ScrollViewInstance>(null);
  const bounds = useRef(new Map<Id, Bounds>());
  const pressX = useRef(new Map<Id, number>());
  const [edges, measure] = useState<readonly Bounds[]>([]);
  const viewport = useRef(0);
  const content = useRef(0);
  const reduced = useReducedMotion();
  const underlineX = useSharedValue(0);
  const underlineWidth = useSharedValue(0);
  const underlineReady = useRef(false);
  const selectedIndex = segments.findIndex((segment) => segment.id === selected);
  const selectedBounds = selectedIndex < 0 ? undefined : edges[selectedIndex];
  useEffect(() => {
    if (selectedBounds === undefined) return;
    if (!underlineReady.current) {
      underlineX.set(selectedBounds.x);
      underlineWidth.set(selectedBounds.width);
      underlineReady.current = true;
      return;
    }
    const config = {
      ...timingConfig(reduced ? 0 : motionDuration(MOTION_MS.tabSwitch)),
      easing: TINT_EASE,
    };
    underlineX.set(withTiming(selectedBounds.x, config));
    underlineWidth.set(withTiming(selectedBounds.width, config));
  }, [reduced, selectedBounds, underlineWidth, underlineX]);
  const underlineStyle = useAnimatedStyle(() => ({
    width: underlineWidth.get(),
    transform: [{ translateX: underlineX.get() }],
  }));
  const reveal = useCallback(
    (animated: boolean) => {
      const tab = bounds.current.get(selected);
      const overflow = content.current - viewport.current;
      if (tab && viewport.current > 0 && overflow > 0)
        strip.current?.scrollTo({
          x: Math.min(overflow, Math.max(0, tab.x + (tab.width - viewport.current) / 2)),
          animated,
        });
    },
    [selected],
  );
  // A tab chosen later scrolls the strip to it; the one it opens on is simply there.
  const revealed = useRef(selected);
  useEffect(() => {
    const chosen = revealed.current !== selected;
    revealed.current = selected;
    reveal(chosen && !reduced);
  }, [reveal, selected, reduced]);
  return (
    <HeldScrollView
      ref={strip}
      horizontal
      accessibilityRole="tablist"
      accessibilityLabel={label}
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      style={{ flexGrow: 0, marginBottom: CELL / 2 }}
      onContentSizeChange={(width) => {
        content.current = width;
        reveal(false);
      }}
      onLayout={({ nativeEvent }) => {
        viewport.current = nativeEvent.layout.width;
        reveal(false);
      }}
    >
      {segments.map(({ id, label: name }, index) => {
        const on = selected === id;
        const paddingLeft = index === 0 ? 0 : inset;
        const paddingRight = index === segments.length - 1 ? 0 : inset;
        return (
          <Press
            key={id}
            accessibilityRole="tab"
            accessibilityLabel={name}
            accessibilitySelected={on}
            accessibilityState={{ selected: on }}
            haptic="selection"
            onLayout={({ nativeEvent }) => {
              pressX.current.set(id, nativeEvent.layout.x);
              if (on) reveal(false);
            }}
            onPress={() => {
              if (!on) onSelect(id);
            }}
            style={{
              minHeight: CELL * 6,
              minWidth: CELL * 6,
              paddingLeft,
              paddingRight,
            }}
          >
            <View
              onLayout={({ nativeEvent }) => {
                const x = (pressX.current.get(id) ?? 0) + nativeEvent.layout.x;
                const width = nativeEvent.layout.width;
                bounds.current.set(id, { x, width });
                measure((previous) => measuredBounds(previous, index, x, width));
                if (on) reveal(false);
              }}
              style={{
                alignSelf: "flex-start",
                flexGrow: 1,
                justifyContent: "center",
                paddingVertical: inset,
              }}
            >
              <UnderlinedLabel selected={on} reduced={reduced} name={name} />
            </View>
          </Press>
        );
      })}
      {!swipe && selectedBounds !== undefined && (
        <Animated.View
          pointerEvents="none"
          className="absolute bg-accent"
          style={[marker, underlineStyle]}
        />
      )}
      {swipe && edges[0] && edges[1] && <SwipeMarker {...swipe} start={edges[0]} end={edges[1]} />}
    </HeldScrollView>
  );
}

function UnderlinedLabel({
  selected,
  reduced,
  name,
}: {
  selected: boolean;
  reduced: boolean;
  name: string;
}) {
  const [off, on] = useThemeColor(["secondary", "foreground"]);
  const progress = useSharedValue(selected ? 1 : 0);
  useEffect(() => {
    progress.set(
      withTiming(selected ? 1 : 0, {
        ...selectionTiming(reduced, TINT_EASE),
      }),
    );
  }, [progress, reduced, selected]);
  const tint = useAnimatedStyle(() => ({
    color: interpolateColor(progress.get(), [0, 1], [off, on]),
  }));
  return (
    <Text variant="subheadline" weight={500} tone="none" animated style={tint} numberOfLines={1}>
      {name}
    </Text>
  );
}
