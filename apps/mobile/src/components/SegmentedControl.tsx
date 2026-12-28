import { useCallback, useEffect, useRef, type ComponentRef, type ComponentType } from "react";
import { type ScrollViewInstance, View } from "react-native";

import { CELL } from "@/catalog/grid";
import { TextButton } from "@/components/TextButton";
import { HeldScrollView } from "@/motion/HeldScrollLock";
import { Press } from "@/motion/Press";
import { useThemeColor } from "@/theme/useThemeColor";

import {
  segmentAccessibility,
  segmentLook,
  segmentSelects,
  type SegmentRole,
} from "./segmentRules";
import { Text } from "./Text";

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
  /** Text tabs with a thin accent underline instead of a filled track and pill. */
  underline?: boolean;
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
  underline = false,
  disabled = false,
  repeat = false,
  onLongPress,
}: Props<Id>) {
  // The drawn track: a long press on any segment highlights all of it, in its own shape,
  // and anchors the card to it (the control is one control).
  const track = useRef<ComponentRef<typeof View>>(null);
  const { group } = segmentAccessibility(role, false);
  if (underline)
    return (
      <UnderlinedTabs
        segments={segments}
        selected={selected}
        onSelect={onSelect}
        label={label}
        fill={fill}
        disabled={disabled}
        repeat={repeat}
      />
    );
  const screen = neutral === "screen";
  const inset = screen ? 3 : INSET;
  const slop = screen ? (TARGET - HEIGHT - inset * 2) / 2 : SLOP;
  const radius = screen ? HEIGHT / 2 + inset : RADIUS;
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
      {segments.map((segment) => {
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
              {/* The teal pill stays mounted with its colour and radius from the first frame and
                  is only shown or hidden. A background class a tap added drew square on Android:
                  the segment was flattened away while it had no background, and the view made for
                  it on the tap lost the radius. */}
              <View
                pointerEvents="none"
                className={
                  neutral
                    ? "absolute bottom-0 left-0 right-0 top-0 bg-foreground"
                    : "absolute bottom-0 left-0 right-0 top-0 bg-accent"
                }
                style={{
                  borderRadius: screen ? RADIUS : SEGMENT_RADIUS,
                  opacity: segmentLook(on, neutral).pill,
                }}
              />
              <SegmentFace neutral={neutral} segment={segment} on={on} iconsOnly={iconsOnly} />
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
}: {
  segment: Segment<Id>;
  neutral: Props<Id>["neutral"];
  on: boolean;
  iconsOnly: boolean;
}) {
  const look = segmentLook(on, neutral);
  const ink = useThemeColor(look.ink);
  return (
    <>
      {Icon !== undefined && <Icon size={GLYPH} color={ink} strokeWidth={1.75} />}
      {!(iconsOnly && Icon !== undefined) && (
        // A row too narrow for every label sets them smaller rather than cutting one short.
        <Text
          variant={neutral ? "footnote" : "subheadline"}
          weight={500}
          tone={look.tone}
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

/** Tab labels keep their natural widths. Only spare space goes to the touch targets.
 * A swipe on the page or a remembered choice can select a tab beyond the viewport. */
function UnderlinedTabs<Id extends string>({
  segments,
  selected,
  onSelect,
  label,
  fill,
  disabled,
  repeat = false,
}: Props<Id>) {
  const strip = useRef<ScrollViewInstance>(null);
  const bounds = useRef(new Map<Id, { x: number; width: number }>());
  const viewport = useRef(0);
  const content = useRef(0);
  const reveal = useCallback(() => {
    const tab = selected === null ? undefined : bounds.current.get(selected);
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
      style={{ flexGrow: 0 }}
      contentContainerStyle={{ flexGrow: 1, gap: fill ? CELL * 0.75 : CELL * 1.25 }}
      onContentSizeChange={(width) => {
        content.current = width;
        reveal();
      }}
      onLayout={({ nativeEvent }) => {
        viewport.current = nativeEvent.layout.width;
        reveal();
      }}
    >
      {segments.map(({ id, label: name, accessibilityLabel, hint }) => {
        const on = selected === id;
        return (
          <TextButton
            key={id}
            label={name}
            accessibilityRole="tab"
            accessibilityLabel={accessibilityLabel ?? name}
            accessibilityHint={hint}
            accessibilityState={{ selected: on }}
            disabled={disabled}
            onLayout={({ nativeEvent }) => {
              bounds.current.set(id, nativeEvent.layout);
              if (on) reveal();
            }}
            onPress={() => {
              if (segmentSelects({ pressed: id, selected, repeat })) onSelect(id);
            }}
            style={{ minHeight: TARGET, minWidth: TARGET, flexGrow: fill ? 1 : 0 }}
          >
            <View
              className={
                on
                  ? "justify-center border-b-2 border-accent"
                  : "justify-center border-b-2 border-transparent"
              }
              style={{ alignSelf: "center", minHeight: CELL * 5 }}
            >
              <Text
                variant="footnote"
                weight={500}
                tone={on ? "foreground" : "secondary"}
                numberOfLines={1}
              >
                {name}
              </Text>
            </View>
          </TextButton>
        );
      })}
    </HeldScrollView>
  );
}
