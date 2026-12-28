import { useRef, type ComponentRef, type ComponentType } from "react";
import { View } from "react-native";

import { fullRadius } from "@wave/core";
import { CELL } from "@/catalog/grid";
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
  /** A compact, neutral switch on a themed surface, as on Home's DJ card. */
  neutral?: boolean;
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
  neutral = false,
  underline = false,
  disabled = false,
  repeat = false,
  onLongPress,
}: Props<Id>) {
  // The drawn track: a long press on any segment highlights all of it, in its own shape,
  // and anchors the card to it (the control is one control).
  const track = useRef<ComponentRef<typeof View>>(null);
  const { group } = segmentAccessibility(role, false);
  return (
    // The group is as tall as the segments' targets, as Android delivers no touch outside a
    // parent's bounds; its negative margin keeps the row's layout at the drawn track's height.
    <View
      accessibilityRole={group}
      accessibilityLabel={label}
      className="flex-row items-center"
      style={{ height: TARGET, marginVertical: -SLOP, paddingHorizontal: INSET }}
    >
      <View
        ref={track}
        collapsable={false}
        className={
          underline
            ? "absolute left-0 right-0 bg-transparent"
            : neutral
              ? "absolute left-0 right-0 bg-background"
              : "absolute left-0 right-0 bg-fill"
        }
        style={{
          top: SLOP,
          bottom: SLOP,
          borderRadius: RADIUS,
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
            highlightAs={{ view: track, radius: RADIUS }}
            haptic="selection"
            depth={0.1}
            className="justify-center"
            // Shared by the labels' widths, so the longest keeps its own ("12 meses" at font
            // scale 1.3 on the Xiaomi); they shrink only when the row can't hold them all.
            style={[{ height: TARGET }, fill && { flexGrow: 1, flexShrink: 1, flexBasis: "auto" }]}
          >
            <View
              className="flex-row items-center justify-center"
              style={{
                height: HEIGHT - INSET * 2,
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
                  underline
                    ? "absolute bottom-0 left-0 right-0 top-0 bg-transparent"
                    : neutral
                      ? "absolute bottom-0 left-0 right-0 top-0 bg-foreground"
                      : "absolute bottom-0 left-0 right-0 top-0 bg-accent"
                }
                style={{
                  borderRadius: SEGMENT_RADIUS,
                  opacity: underline ? 0 : segmentLook(on, neutral).pill,
                }}
              />
              <SegmentFace
                neutral={neutral || underline}
                segment={segment}
                on={on}
                iconsOnly={iconsOnly}
              />
              {underline && on && (
                <View
                  pointerEvents="none"
                  className="absolute bottom-0 left-0 right-0 bg-accent"
                  style={{ height: 3, borderRadius: fullRadius(3) }}
                />
              )}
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
  neutral: boolean;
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
