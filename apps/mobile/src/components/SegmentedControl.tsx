import { useRef, type ComponentRef, type ComponentType } from "react";
import { Text, View, type AccessibilityRole } from "react-native";

import { CELL } from "@/catalog/grid";
import { Press } from "@/motion/Press";
import { useThemeColor } from "@/theme/useThemeColor";

type IconProps = { size?: number; color?: string; strokeWidth?: number };

/** The drawn track's height. */
const HEIGHT = CELL * 4;
/** Each segment's target: 48dp tall, reaching past the drawn track above and below. */
const TARGET = CELL * 6;
const SLOP = (TARGET - HEIGHT) / 2;
/** The inset of the selected segment's pill inside the track. */
const INSET = 2;
const RADIUS = HEIGHT / 2;
const SEGMENT_RADIUS = RADIUS - INSET;
const GLYPH = 18;

export interface Segment<Id extends string> {
  readonly id: Id;
  /** What it shows; with [icon] and `iconsOnly`, what TalkBack reads. */
  readonly label: string;
  /** The full name, when the label is short ("7 days" for "Last 7 days"). */
  readonly accessibilityLabel?: string;
  readonly hint?: string;
  readonly icon?: ComponentType<IconProps>;
}

type Props<Id extends string> = {
  segments: readonly Segment<Id>[];
  selected: Id;
  onSelect: (id: Id) => void;
  /** The group's name for TalkBack. */
  label: string;
  /** Radio buttons (a choice of view) or tabs (a choice of page). */
  role?: "radio" | "tab";
  /** Icons alone where the row is tight; labels stay for screen readers. */
  iconsOnly?: boolean;
  /** Segments share the row's width, instead of each taking its own. */
  fill?: boolean;
  /** Pressed again, the selected segment still calls [onSelect]. */
  repeat?: boolean;
  onLongPress?: () => void;
};

/**
 * Prototype for #1682: Wave's one segmented control. Segments on a fill-tone
 * track; the selected one a teal pill with on-accent ink, the rest graphite.
 * Search's Library | Online and Stats' periods both draw with it.
 */
export function SegmentedControl<Id extends string>({
  segments,
  selected,
  onSelect,
  label,
  role = "radio",
  iconsOnly = false,
  fill = false,
  repeat = false,
  onLongPress,
}: Props<Id>) {
  // The drawn track: a long press highlights all of it, in its own shape.
  const track = useRef<ComponentRef<typeof View>>(null);
  const groupRole: AccessibilityRole = role === "tab" ? "tablist" : "radiogroup";
  return (
    // The group is as tall as the segments' targets, as Android delivers no touch outside a
    // parent's bounds; its negative margin keeps the row's layout at the drawn track's height.
    <View
      accessibilityRole={groupRole}
      accessibilityLabel={label}
      className={fill ? "flex-row items-center self-stretch" : "flex-row items-center"}
      style={{ height: TARGET, marginVertical: -SLOP, paddingHorizontal: INSET }}
    >
      <View
        ref={track}
        collapsable={false}
        className="absolute left-0 right-0 bg-fill"
        style={{ top: SLOP, bottom: SLOP, borderRadius: RADIUS }}
      />
      {segments.map((segment) => {
        const on = segment.id === selected;
        return (
          <Press
            key={segment.id}
            accessibilityRole={role}
            accessibilityLabel={segment.accessibilityLabel ?? segment.label}
            accessibilityHint={segment.hint}
            accessibilityState={{ checked: on, selected: on }}
            onPress={() => {
              if (!on || repeat) onSelect(segment.id);
            }}
            onLongPress={onLongPress}
            highlightAs={{ view: track, radius: RADIUS }}
            haptic="selection"
            depth={0.1}
            className={fill ? "flex-1 justify-center" : "justify-center"}
            style={{ height: TARGET }}
          >
            <View
              className="flex-row items-center justify-center"
              style={{
                height: HEIGHT - INSET * 2,
                paddingHorizontal: iconsOnly ? CELL * 1.25 : fill ? CELL * 0.5 : CELL * 1.5,
                gap: CELL * 0.75,
              }}
            >
              {/* The teal pill stays mounted and is only shown or hidden: a background a tap
                  added drew square on Android (see OnlineToggle's history). */}
              <View
                pointerEvents="none"
                className="absolute bottom-0 left-0 right-0 top-0 bg-accent"
                style={{ borderRadius: SEGMENT_RADIUS, opacity: on ? 1 : 0 }}
              />
              <SegmentFace segment={segment} on={on} iconsOnly={iconsOnly} />
            </View>
          </Press>
        );
      })}
    </View>
  );
}

function SegmentFace<Id extends string>({
  segment: { label, icon: Icon },
  on,
  iconsOnly,
}: {
  segment: Segment<Id>;
  on: boolean;
  iconsOnly: boolean;
}) {
  const ink = useThemeColor(on ? "on-accent" : "secondary");
  return (
    <>
      {Icon !== undefined && <Icon size={GLYPH} color={ink} strokeWidth={1.75} />}
      {!(iconsOnly && Icon !== undefined) && (
        <Text
          numberOfLines={1}
          className={`font-sans text-subheadline font-semibold ${
            on ? "text-on-accent" : "text-secondary"
          }`}
        >
          {label}
        </Text>
      )}
    </>
  );
}
