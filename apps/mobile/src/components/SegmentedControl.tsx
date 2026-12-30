import { useEffect, useRef, useState, type ComponentRef, type ComponentType } from "react";
import { View } from "react-native";
import Animated, {
  Easing,
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { MOTION_MS } from "@wave/core";

import { CELL } from "@/catalog/grid";
import { enterContent } from "@/motion/MotionSlot";
import { Press } from "@/motion/Press";
import { motionDuration, timingConfig, useReducedMotion } from "@/motion/motionDuration";
import { useArrival } from "@/motion/useArrival";
import { useThemeColor } from "@/theme/useThemeColor";

import { segmentAccessibility, segmentSelects, type SegmentRole } from "./segmentRules";
import { Text } from "./Text";
import { measuredBounds } from "./measuredBounds";

type IconProps = { size?: number; color?: string; strokeWidth?: number };

/** The drawn track's height. */
const HEIGHT = CELL * 4;
/** Each segment's target: 48dp tall, reaching past the drawn track above and below. */
const TARGET = CELL * 6;
/** How far the targets reach past the track on each side; the row lays the control out at [HEIGHT]. */
const SLOP = (TARGET - HEIGHT) / 2;
/** The inset of the selected segment's pill inside the track. */
const INSET = 2;
const RADIUS = HEIGHT / 2;
const SEGMENT_RADIUS = RADIUS - INSET;
const GLYPH = 18;
const PILL_EASE = Easing.out(Easing.cubic);

type SegmentBounds = { x: number; width: number };

interface Segment<Id extends string> {
  readonly id: Id;
  /** What it shows; with [icon] and `iconsOnly`, what TalkBack reads. */
  readonly label: string;
  /** The full name, where the label is short ("7 days" for "Last 7 days"). */
  readonly accessibilityLabel?: string;
  readonly hint?: string;
  readonly icon?: ComponentType<IconProps>;
}

type Props<Id extends string> = {
  segments: readonly Segment<Id>[];
  /** Null while none is (the Recognize card before its source is known). */
  selected: Id | null;
  onSelect: (id: Id) => void;
  /** The group's name for TalkBack. */
  label: string;
  /** Radio buttons (a choice of view) or tabs (a choice of page). */
  role?: SegmentRole;
  /** Icons alone where the row is tight; the labels stay for screen readers. */
  iconsOnly?: boolean;
  /** The control spans its row, the segments sharing it by their labels' widths. */
  fill?: boolean;
  /** A neutral mode switch on DJ or its compact Home card. */
  neutral?: "screen" | "card";
  disabled?: boolean;
  /** Pressed again, the selected segment still calls [onSelect]. */
  repeat?: boolean;
  /** A long press on any segment; it highlights the whole track and a card anchors to it. */
  onLongPress?: () => void;
};

/**
 * Wave's one segmented control (DESIGN.md › Headers and controls): segments on
 * a fill-tone track, the selected one a teal pill with on-accent ink, the rest
 * graphite. Search's and the pages' Library | Online, Stats' periods and the
 * Recognize card's source all draw with it.
 */
export function SegmentedControl<Id extends string>({
  segments,
  selected,
  onSelect,
  label,
  role = "radio",
  iconsOnly = false,
  fill = false,
  neutral,
  disabled = false,
  repeat = false,
  onLongPress,
}: Props<Id>) {
  // The drawn track: a long press on any segment highlights all of it, in its own shape,
  // and anchors the card to it (the control is one control).
  const track = useRef<ComponentRef<typeof View>>(null);
  const { group } = segmentAccessibility(role, false);
  const reduced = useReducedMotion();
  const screen = neutral === "screen";
  const inset = screen ? 3 : INSET;
  const slop = screen ? (TARGET - HEIGHT - inset * 2) / 2 : SLOP;
  const radius = screen ? HEIGHT / 2 + inset : RADIUS;
  const [bounds, setBounds] = useState<readonly (SegmentBounds | undefined)[]>([]);
  const pillX = useSharedValue(0);
  const pillWidth = useSharedValue(0);
  const pillReady = useRef(false);
  const selectedIndex = segments.findIndex((segment) => segment.id === selected);
  const target = selectedIndex < 0 ? undefined : bounds[selectedIndex];
  useEffect(() => {
    if (target === undefined) return;
    const x = target.x + (screen ? 0 : INSET);
    const width = Math.max(0, target.width - (screen ? 0 : INSET * 2));
    if (!pillReady.current) {
      pillX.set(x);
      pillWidth.set(width);
      pillReady.current = true;
      return;
    }
    const config = {
      ...timingConfig(reduced ? 0 : motionDuration(MOTION_MS.segmentSwitch)),
      easing: PILL_EASE,
    };
    pillX.set(withTiming(x, config));
    pillWidth.set(withTiming(width, config));
  }, [pillWidth, pillX, reduced, screen, target]);
  const pillStyle = useAnimatedStyle(() => ({
    width: pillWidth.get(),
    transform: [{ translateX: pillX.get() }],
  }));
  // The pill of a control that had nothing selected fades in where its first choice is.
  const pillArrives = useArrival("pill", selected !== null) && !reduced;
  const pillColor = useThemeColor(neutral ? "foreground" : "accent");
  return (
    // The group is as tall as the segments' targets, as Android delivers no touch outside a
    // parent's bounds; its negative margin keeps the row's layout at the drawn track's height.
    <View
      accessibilityRole={group}
      accessibilityLabel={label}
      className="flex-row items-center"
      style={{ height: TARGET, marginVertical: -slop, paddingHorizontal: inset }}
    >
      <View
        ref={track}
        collapsable={false}
        className={
          neutral === "card"
            ? "absolute left-0 right-0 bg-background"
            : "absolute left-0 right-0 bg-fill"
        }
        style={{
          top: slop,
          bottom: slop,
          borderRadius: radius,
        }}
      />
      {target !== undefined && (
        <Animated.View
          pointerEvents="none"
          className="absolute top-0 right-0 bottom-0 left-0"
          entering={pillArrives ? enterContent : undefined}
        >
          <Animated.View
            className="absolute"
            style={[
              {
                left: 0,
                top: slop + (screen ? 0 : INSET),
                height: screen ? HEIGHT : HEIGHT - INSET * 2,
                borderRadius: screen ? RADIUS : SEGMENT_RADIUS,
                backgroundColor: pillColor,
                opacity: neutral === "screen" ? 0.1 : neutral === "card" ? 0.2 : 1,
              },
              pillStyle,
            ]}
          />
        </Animated.View>
      )}
      {segments.map((segment, index) => {
        const on = segment.id === selected;
        const a11y = segmentAccessibility(role, on);
        return (
          <Press
            key={segment.id}
            accessibilityRole={a11y.segment}
            accessibilityLabel={segment.accessibilityLabel ?? segment.label}
            accessibilityHint={segment.hint}
            disabled={disabled}
            accessibilityState={disabled ? { ...a11y.state, disabled } : a11y.state}
            onPress={() => {
              if (segmentSelects({ pressed: segment.id, selected, repeat })) onSelect(segment.id);
            }}
            onLongPress={onLongPress}
            highlightAs={{ view: track, radius }}
            haptic="selection"
            depth={0.1}
            onLayout={({ nativeEvent }) => {
              const { x, width } = nativeEvent.layout;
              setBounds((previous) => measuredBounds(previous, index, x, width));
            }}
            className="justify-center"
            // Shared by the labels' widths, so the longest keeps its own ("12 meses" at font
            // scale 1.3 on the Xiaomi); they shrink only when the row can't hold them all.
            style={[
              { height: TARGET },
              fill && { flexGrow: 1, flexShrink: 1, flexBasis: screen ? 0 : "auto" },
            ]}
          >
            <View
              className="flex-row items-center justify-center"
              style={{
                height: screen ? HEIGHT : HEIGHT - INSET * 2,
                paddingHorizontal: iconsOnly ? CELL * 1.25 : fill ? CELL * 0.75 : CELL * 1.5,
                gap: CELL * 0.75,
              }}
            >
              <SegmentFace
                neutral={neutral}
                segment={segment}
                on={on}
                iconsOnly={iconsOnly}
                reduced={reduced}
              />
            </View>
          </Press>
        );
      })}
    </View>
  );
}

function SegmentFace<Id extends string>({
  segment: { label, icon: Icon },
  neutral,
  on,
  iconsOnly,
  reduced,
}: {
  segment: Segment<Id>;
  neutral: Props<Id>["neutral"];
  on: boolean;
  iconsOnly: boolean;
  reduced: boolean;
}) {
  const [offInk, onInk] = useThemeColor(["secondary", neutral ? "foreground" : "on-accent"]);
  const progress = useSharedValue(on ? 1 : 0);
  useEffect(() => {
    progress.set(
      withTiming(on ? 1 : 0, {
        ...timingConfig(reduced ? 0 : motionDuration(MOTION_MS.tabSwitch)),
        easing: PILL_EASE,
      }),
    );
  }, [on, progress, reduced]);
  const tint = useAnimatedStyle(() => ({
    color: interpolateColor(progress.get(), [0, 1], [offInk, onInk]),
  }));
  const activeIcon = useAnimatedStyle(() => ({ opacity: progress.get() }));
  const inactiveIcon = useAnimatedStyle(() => ({ opacity: 1 - progress.get() }));
  return (
    <>
      {Icon !== undefined && (
        <View style={{ width: GLYPH, height: GLYPH }}>
          <Animated.View pointerEvents="none" style={[{ position: "absolute" }, inactiveIcon]}>
            <Icon size={GLYPH} color={offInk} strokeWidth={1.75} />
          </Animated.View>
          <Animated.View pointerEvents="none" style={[{ position: "absolute" }, activeIcon]}>
            <Icon size={GLYPH} color={onInk} strokeWidth={1.75} />
          </Animated.View>
        </View>
      )}
      {!(iconsOnly && Icon !== undefined) && (
        // A row too narrow for every label sets them smaller rather than cutting one short.
        <Text
          variant={neutral ? "footnote" : "subheadline"}
          weight={500}
          tone="none"
          animated
          style={tint}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.8}
        >
          {label}
        </Text>
      )}
    </>
  );
}
