import { fullRadius } from "@wave/core";
import { useCallback, useEffect, useRef, useState } from "react";
import { type ScrollViewInstance, View } from "react-native";
import Animated, { useAnimatedStyle, type SharedValue } from "react-native-reanimated";
import { CELL } from "@/catalog/grid";
import { Text } from "@/components/Text";
import { HeldScrollView } from "@/motion/HeldScrollLock";
import { Press } from "@/motion/Press";

// Home sections already supply 12dp above and below each child. Apply this outside
// the motion slot so clipping its contents never cuts into the touch targets.
export const sectionTabMargins = { marginTop: -CELL, marginBottom: -CELL * 1.5 };

// Adjacent targets share the 24dp between labels. The outside edges stay flush.
const inset = CELL * 1.5;
const marker = { bottom: CELL, height: 3, borderRadius: fullRadius(3), left: 0 };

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
  const [edges, measure] = useState<readonly Bounds[]>([]);
  const viewport = useRef(0);
  const content = useRef(0);
  const reveal = useCallback(() => {
    const tab = bounds.current.get(selected);
    const overflow = content.current - viewport.current;
    if (tab && viewport.current > 0 && overflow > 0)
      strip.current?.scrollTo({
        x: Math.min(overflow, Math.max(0, tab.x + (tab.width - viewport.current) / 2)),
        animated: false,
      });
  }, [selected]);
  useEffect(reveal, [reveal]);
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
        reveal();
      }}
      onLayout={({ nativeEvent }) => {
        viewport.current = nativeEvent.layout.width;
        reveal();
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
            accessibilityState={{ selected: on }}
            haptic="selection"
            onLayout={({ nativeEvent }) => {
              bounds.current.set(id, nativeEvent.layout);
              if (swipe) {
                const { x, width } = nativeEvent.layout;
                measure((previous) => {
                  const next = [...previous];
                  next[index] = { x: x + paddingLeft, width: width - paddingLeft - paddingRight };
                  return next;
                });
              }
              if (on) reveal();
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
              style={{
                alignSelf: "flex-start",
                flexGrow: 1,
                justifyContent: "center",
                paddingVertical: inset,
              }}
            >
              <Text
                variant="subheadline"
                weight={500}
                tone={on ? "foreground" : "secondary"}
                numberOfLines={1}
              >
                {name}
              </Text>
              {on && !swipe && (
                <View pointerEvents="none" className="absolute right-0 bg-accent" style={marker} />
              )}
            </View>
          </Press>
        );
      })}
      {swipe && edges[0] && edges[1] && <SwipeMarker {...swipe} start={edges[0]} end={edges[1]} />}
    </HeldScrollView>
  );
}
