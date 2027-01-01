import { restingStill, type TouchPoint } from "@wave/core";
import { useRef, type ComponentProps, type ReactNode } from "react";
import {
  useWindowDimensions,
  View,
  type GestureResponderEvent,
  type PressableProps,
} from "react-native";
import Animated from "react-native-reanimated";

import { Text } from "@/components/Text";

import { FadesUnderNext } from "@/motion/Crossfade";
import { MotionSwap } from "@/motion/MotionSwap";
import { Press } from "@/motion/Press";
import { leavesFrom, type FlightPlaceRef } from "@/motion/flightPlace";
import { pointOf, type RestIntent } from "@/motion/restIntent";

import { CheckSpace, useRowCheck } from "../CheckCell";
import { CELL, grid, twoLineRowHeight } from "../grid";

/** Space between a card's cover and its caption. */
export const CAPTION_TOP = CELL * 1.5;

/** global.css's line heights for body and footnote, in dp. */
const BODY_LINE = 22;
const FOOTNOTE_LINE = 18;

/** A line's height at [fontScale]: its text grows with the font, so the line does too. */
const scaled = (line: number, fontScale: number): number => line * Math.max(1, fontScale);

/** Height of a card's title line at [fontScale]. */
export const titleLineHeight = (fontScale: number): number => scaled(BODY_LINE, fontScale);

/**
 * Height of a card's caption at [fontScale]: the space above it, then its title
 * and its detail line (both one line, so fixed-height lists can lay out by index).
 */
export const captionHeight = (fontScale: number): number =>
  CAPTION_TOP + scaled(BODY_LINE, fontScale) + scaled(FOOTNOTE_LINE, fontScale);

const CENTRED = { textAlign: "center" } as const;

/**
 * A card's title: one line, medium, foreground. [middle] cuts it in the middle, keeping
 * its end, where a name says what sets it apart from its neighbours ("Throwbacks · 1 year ago").
 */
export function CardTitle({
  children,
  centred = false,
  middle = false,
  verbatim,
}: {
  children: string;
  centred?: boolean;
  middle?: boolean;
  /** A song's own title, or a playlist's name, drawn exactly as given. */
  verbatim?: boolean | undefined;
}) {
  return (
    <Text
      verbatim={verbatim}
      variant="body"
      weight={500}
      numberOfLines={1}
      ellipsizeMode={middle ? "middle" : "tail"}
      style={centred ? CENTRED : undefined}
    >
      {children}
    </Text>
  );
}

const SHRINKS = { flexShrink: 1 } as const;
const SHORTCUT_WORDS = { flex: 1 } as const;
const RECENT_WORDS = { flex: 1, gap: 3 } as const;

/**
 * A card's second line: one line of secondary text in footnote,
 * after its [lead] glyph when it has one (a collaborative playlist's people).
 */
export function CardDetail({
  children,
  lead,
  owner,
  swapKey,
}: {
  children: string;
  lead?: ReactNode;
  /** Whose line it is, for [swapKey] in a recycled card. */
  owner?: string | undefined;
  /** What the line says, when it can come to say another thing: that one fades in. */
  swapKey?: string | undefined;
}) {
  const text = (
    <Text variant="footnote" tone="secondary" tabular numberOfLines={1} style={SHRINKS}>
      {children}
    </Text>
  );
  const line =
    swapKey === undefined ? (
      text
    ) : (
      <MotionSwap swapKey={swapKey} owner={owner} style={SHRINKS}>
        {text}
      </MotionSwap>
    );
  if (lead === undefined) return line;
  return (
    <View className="flex-row items-center" style={{ gap: CELL / 2 }}>
      {lead}
      {line}
    </View>
  );
}

/** The mark of a card something changed on another device: a dot in the accent. */
export function ChangedDot() {
  return (
    <View
      accessible={false}
      className="bg-accent"
      style={{ width: CELL, height: CELL, borderRadius: CELL / 2 }}
    />
  );
}

/**
 * A card in a list: its lead (a cover, a circle) and a title over a detail
 * line, at the list's row height (`twoLineRowHeight`, 56dp at font scale 1, so long lists lay out by
 * index). Taps and long presses run [onPress] and [onLongPress]. In selection
 * mode ([checked] given) it leads with a check cell and reads as a checkbox.
 */
export function CardRow({
  lead,
  title,
  titleRef,
  titleAway = false,
  detail,
  detailState,
  spokenDetail = detail,
  onPress,
  onLongPress,
  onIntent,
  checked,
  accessibilityActions,
  onAccessibilityAction,
  detailLead,
  trail,
  extraLabel,
  verbatim,
}: {
  lead: ReactNode;
  title: string;
  /** Where a flight finds the title, and whether its copy is on its way (`motion/flight.ts`). */
  titleRef?: FlightPlaceRef | undefined;
  titleAway?: boolean | undefined;
  /** The title and what is said are as given: a playlist's name. */
  verbatim?: boolean | undefined;
  /** The second line; none leaves the title alone, centred at the same height. */
  detail?: string | undefined;
  /** What [detail] says (`CardDetail`'s `swapKey`). */
  detailState?: string | undefined;
  spokenDetail?: string | undefined;
  /** A glyph before the detail line's text. */
  detailLead?: ReactNode;
  /** What sits at the row's end (a changed dot). */
  trail?: ReactNode;
  /** Said after the title and detail to screen readers (what [trail] marks). */
  extraLabel?: string | undefined;
  onPress: () => void;
  onLongPress?: (() => void) | undefined;
  /** What the finger resting on it starts (`Press`'s `onIntent`). */
  onIntent?: RestIntent | undefined;
  checked?: boolean | undefined;
  /** Actions for screen readers beyond a tap and a long press (Move up, Move down). */
  accessibilityActions?: PressableProps["accessibilityActions"];
  onAccessibilityAction?: PressableProps["onAccessibilityAction"];
}) {
  const { fontScale } = useWindowDimensions();
  const selecting = checked !== undefined;
  const { check, beside } = useRowCheck(checked, title);
  return (
    <Press
      verbatim={verbatim}
      onIntent={selecting ? undefined : onIntent}
      accessibilityRole={selecting ? "checkbox" : "button"}
      accessibilityLabel={[title, spokenDetail, extraLabel]
        .filter((part) => part !== undefined)
        .join(", ")}
      accessibilityState={selecting ? { checked } : undefined}
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityActions={accessibilityActions}
      onAccessibilityAction={onAccessibilityAction}
      haptic="selection"
      depth={0.015}
      // The row's line itself: a view fewer in every row.
      className="flex-row items-center"
      style={{ height: twoLineRowHeight(fontScale), gap: CELL * 1.5 }}
    >
      <Animated.View className="flex-1 flex-row items-center" style={[{ gap: CELL * 1.5 }, beside]}>
        {check && <CheckSpace check={check} />}
        {lead}
        <View className="flex-1 justify-center">
          {leavesFrom(
            titleRef,
            titleAway,
            <Text verbatim={verbatim} variant="subheadline" weight={500} numberOfLines={1}>
              {title}
            </Text>,
          )}
          {detail !== undefined && (
            <CardDetail lead={detailLead} owner={title} swapKey={detailState}>
              {detail}
            </CardDetail>
          )}
        </View>
      </Animated.View>
      {trail}
    </Press>
  );
}

/** A drag shorter than the pager's activation distance can still end inside the tile. */
function StillPress({ onPress, ...props }: ComponentProps<typeof Press>) {
  const down = useRef<TouchPoint | undefined>(undefined);
  const slid = useRef(false);
  const follow = (event: GestureResponderEvent) => {
    if (!down.current || slid.current) return;
    const at = pointOf(event);
    if (at && !restingStill(down.current, at)) slid.current = true;
  };
  const clear = () => {
    down.current = undefined;
    slid.current = false;
  };
  return (
    <Press
      {...props}
      onTouchStart={(event) => {
        down.current = pointOf(event);
        slid.current = false;
      }}
      onTouchMove={follow}
      onTouchEnd={clear}
      onTouchCancel={clear}
      onPress={(event) => {
        // The press precedes touch-end. A quick swipe may send only the lift.
        follow(event);
        if (!slid.current) onPress?.(event);
      }}
    />
  );
}

/**
 * A card on a shelf or in a grid: its content at [width], pressable as a whole.
 * In selection mode ([checked] given) it reads as a checkbox; the card draws
 * its own check over the cover.
 */
export function CardTile({
  shortcut,
  cancelOnDrag,
  width,
  label,
  onPress,
  onLongPress,
  onIntent,
  checked,
  unavailable = false,
  accessibilityActions,
  onAccessibilityAction,
  verbatim,
  children,
}: {
  /** Home shortcuts show a name alone. Recently played pairs it with a second line when available. */
  shortcut?: string | { title: string; detail?: string } | undefined;
  cancelOnDrag?: boolean | undefined;
  width: number;
  label: string;
  /** [label] is said as given: it has a playlist's name. */
  verbatim?: boolean | undefined;
  onPress: () => void;
  onLongPress?: (() => void) | undefined;
  /** What the finger resting on it starts (`Press`'s `onIntent`). */
  onIntent?: RestIntent | undefined;
  checked?: boolean | undefined;
  /** Dimmed and read as disabled, as an unavailable row is: its song can't play now. */
  unavailable?: boolean | undefined;
  /** Actions for screen readers beyond a tap and a long press (Move up, Move down). */
  accessibilityActions?: PressableProps["accessibilityActions"];
  onAccessibilityAction?: PressableProps["onAccessibilityAction"];
  children: ReactNode;
}) {
  const recent = typeof shortcut === "object" ? shortcut : undefined;
  const TilePress = cancelOnDrag ? StillPress : Press;
  const selecting = checked !== undefined;
  return (
    <TilePress
      verbatim={verbatim}
      onIntent={selecting || unavailable ? undefined : onIntent}
      accessibilityRole={selecting ? "checkbox" : "button"}
      accessibilityLabel={label}
      accessibilityState={selecting ? { checked } : unavailable ? { disabled: true } : undefined}
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityActions={accessibilityActions}
      onAccessibilityAction={onAccessibilityAction}
      depth={0.02}
      opacity={unavailable ? 0.4 : 1}
      style={{ width: shortcut === undefined ? width : "100%" }}
    >
      {shortcut === undefined ? (
        children
      ) : (
        <View
          className="flex-row items-center"
          style={
            recent
              ? { gap: CELL * 1.5, minHeight: 54, paddingVertical: 5 }
              : { gap: CELL, minHeight: grid.rowCover }
          }
        >
          <View>{children}</View>
          <FadesUnderNext style={recent ? RECENT_WORDS : SHORTCUT_WORDS}>
            <Text
              variant={recent ? "subheadline" : "footnote"}
              weight={500}
              numberOfLines={2}
              verbatim={verbatim}
            >
              {typeof shortcut === "string" ? shortcut : shortcut.title}
            </Text>
            {recent?.detail ? (
              <Text variant="caption" weight={500} tone="secondary" numberOfLines={1}>
                {recent.detail}
              </Text>
            ) : null}
          </FadesUnderNext>
        </View>
      )}
    </TilePress>
  );
}
