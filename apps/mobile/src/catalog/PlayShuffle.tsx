import IconPlayerPlay from "@tabler/icons-react-native/IconPlayerPlay";
import {
  drawnTextScale,
  ICON,
  playShuffleScale,
  shuffleLabelForm,
  type PlayShuffleRoom,
} from "@wave/core";
import { useState, type ComponentType, type ReactNode } from "react";
import { useWindowDimensions, View, type LayoutChangeEvent } from "react-native";

import { Text } from "@/components/Text";
import { BODY_SIZE, heldText, textStyle } from "@/components/textVariants";
import { drawnTextSizes } from "@/native/drawnTextSizes";

import { IconButton } from "@/components/IconButton";
import { MotionSwap } from "@/motion/MotionSwap";
import { useShuffleControl } from "@/nowPlaying/ShuffleMenu";
import { useThemeColor } from "@/theme/useThemeColor";

import { TITLE_CONTROL } from "@/components/titleMenu";

import { CELL, grid, widthOf } from "./grid";
import { useLocalisation } from "@/localisation/localisation";

type IconProps = { size?: number; color?: string; strokeWidth?: number };

/** The space between Play and Shuffle. */
const GAP = CELL * 4;
const PILL_PADDING = CELL * 1.5;

/** How far a 48dp icon target reaches past a line of text above and below, so the line keeps its height. */
const TARGET_OVERHANG = -CELL * 1.5;

/**
 * The centred line's (an album's back cover): the target gives up all of its height in layout, so
 * the head stands level with and without a download icon. It reaches 24dp from the line's middle,
 * which only that head has the room under it for; elsewhere it would cover the row below.
 */
const CENTRED_TARGET_OVERHANG = -TITLE_CONTROL / 2;

/** How far a line's actions reach into the page margin, so the last glyph ends on it. */
const ACTIONS_OUTDENT = CELL * 1.5;

/** The width one action takes from its line's text (`LineWithActions`), the gap before it included. */
export const LINE_ACTION_ROOM = CELL + TITLE_CONTROL - ACTIONS_OUTDENT;

/** A list action's face: its teal line icon and its label. */
function ActionFace({ icon: Icon, label }: { icon: ComponentType<IconProps>; label: string }) {
  const accent = useThemeColor("accent");
  return (
    <>
      <Icon size={ICON.button.size} color={accent} strokeWidth={ICON.button.stroke} />
      <Text variant="body" weight={500} tone="accent" numberOfLines={1}>
        {label}
      </Text>
    </>
  );
}

/** One of a list's actions under its head: a teal line icon and its label, no container. */
function ListAction({
  icon,
  label,
  onPress,
  onLongPress,
  pill,
  held,
  accessibilityLabel = label,
  accessibilityHint,
}: {
  icon: ComponentType<IconProps>;
  label: string;
  onPress: () => void;
  onLongPress?: () => void;
  pill?: "play" | "shuffle" | undefined;
  /** The label's size when the pair can't grow with the font (`playShuffleScale`). */
  held: ReturnType<typeof heldText>;
  accessibilityLabel?: string;
  accessibilityHint?: string;
}) {
  const [foreground, background] = useThemeColor(["foreground", "background"]);
  return (
    <IconButton
      className={
        pill === "play"
          ? "rounded-full bg-foreground"
          : pill === "shuffle"
            ? "rounded-full bg-fill"
            : ""
      }
      ink={pill === "play" ? background : pill === "shuffle" ? foreground : undefined}
      icon={icon}
      label={accessibilityLabel}
      caption={label}
      layout="horizontal"
      accessibilityHint={accessibilityHint}
      onPress={onPress}
      onLongPress={onLongPress}
      haptic="impact"
      depth={0.04}
      // "auto", not undefined: react-native-web keeps the 48dp square under an undefined width.
      style={{
        width: "auto",
        height: "auto",
        minHeight: 48,
        gap: CELL,
        flexShrink: 1,
        paddingHorizontal: pill ? PILL_PADDING : 0,
        justifyContent: "flex-start",
      }}
      captionProps={{
        numberOfLines: 1,
        allowFontScaling: held?.allowFontScaling,
        className: textStyle("body", { weight: 500, tone: "none" }).className,
        style: [{ flexShrink: 1 }, held?.style],
      }}
    />
  );
}

/**
 * One of a list's other actions (Follow, a download, its states), drawn as
 * an icon at the end of the head's line, above Play and Shuffle.
 */
export interface HeadAction {
  readonly icon: ComponentType<IconProps>;
  /** Its short label ("Follow", "Download"), shown where it's drawn labelled. */
  readonly label: string;
  /** The full name ("Download Album", "Follow Adele"), heard on the icon. */
  readonly accessibilityLabel: string;
  readonly onPress: () => void;
}

/** A head action as its 48dp teal icon; null while there is none, so one that comes or goes fades. */
export function HeadActionButton({ action }: { action: HeadAction | null }) {
  return (
    <MotionSwap swapKey={action === null ? undefined : "action"}>
      {action !== null && (
        <IconButton
          icon={action.icon}
          label={action.accessibilityLabel}
          onPress={action.onPress}
          haptic="impact"
          style={{ width: 48, height: 48 }}
        />
      )}
    </MotionSwap>
  );
}

/**
 * A head's count or furniture line, or an album's title, with the list's other actions at its end
 * as 48dp icons (the last glyph on the right margin, as Back sits on the
 * left). The targets reach past the line rather than make it taller.
 */
export function LineWithActions({
  children,
  actions,
  centred = false,
}: {
  children: ReactNode;
  /** Head actions, the sort button, a playlist's ⋯: left out or null when there are none. */
  actions?: ReactNode;
  /**
   * The line is centred on the screen (an album's back cover): an empty cell as wide as the
   * actions mirrors them at the start, so the text stays on the screen's centre.
   */
  centred?: boolean;
}) {
  const [actionsWidth, setActionsWidth] = useState(0);
  if (actions == null || actions === false) return <>{children}</>;
  return (
    <View className="flex-row items-center" style={{ columnGap: CELL }}>
      {centred && <View style={{ width: Math.max(0, actionsWidth - CELL * 1.5) }} />}
      <View className="flex-1">{children}</View>
      <View
        className="flex-row items-center"
        style={{
          marginVertical: centred ? CENTRED_TARGET_OVERHANG : TARGET_OVERHANG,
          marginRight: -ACTIONS_OUTDENT,
        }}
        onLayout={
          centred
            ? (event) => {
                const width = widthOf(event);
                setActionsWidth((current) => (current === width ? current : width));
              }
            : undefined
        }
      >
        {actions}
      </View>
    </View>
  );
}

type Props = {
  onPlay: () => void;
  onShuffle: () => void;
  pills?: boolean;
  /** The pair centred on its line (an album's back cover) rather than at its start. */
  centred?: boolean;
};

type Measured = Omit<PlayShuffleRoom, "gap">;

const NOTHING_MEASURED: Measured = { line: undefined, play: undefined, shuffle: undefined };

/**
 * Play and Shuffle for a list: two teal line-icon actions, no containers,
 * alone on their line with their labels. Shuffle says the chosen shuffle's
 * name when it fits beside Play and plain Shuffle when it doesn't (Core's
 * `shuffleLabelForm`); either way the full name is what's heard. Where the
 * plain pair doesn't fit either, both labels grow less than the font.
 */
export function PlayShuffle({ onPlay, onShuffle, pills = false, centred = false }: Props) {
  const { strings } = useLocalisation();
  const shuffle = useShuffleControl();
  const plain = strings.playbackText.shuffle;
  const [measured, setMeasured] = useState<Measured>(NOTHING_MEASURED);
  // Each width is kept only when it changed, so layout settles.
  const measure = (key: keyof Measured) => (event: LayoutChangeEvent) => {
    const width = widthOf(event);
    setMeasured((current) => (current[key] === width ? current : { ...current, [key]: width }));
  };
  const gap = pills ? CELL + 4 * PILL_PADDING : GAP;
  const form = shuffle.label === plain ? "named" : shuffleLabelForm({ ...measured, gap });
  const { width, fontScale } = useWindowDimensions();
  const grown = drawnTextScale(drawnTextSizes(fontScale), BODY_SIZE);
  // Until the line is measured, Play shows alone, at the size a line between the margins gives it.
  const line = measured.line ?? width - grid.margin * 2;
  const scale =
    form === "named" && shuffle.label !== plain
      ? grown
      : playShuffleScale([strings.library.play, plain], {
          room: line - gap - 2 * (ICON.button.size + CELL),
          fontScale: grown,
        });
  const held = heldText("body", scale, grown);

  return (
    <View
      className="flex-row items-center"
      style={{
        columnGap: pills ? CELL : GAP,
        minHeight: 48,
        ...(pills || centred ? ({ alignSelf: "stretch", justifyContent: "center" } as const) : {}),
      }}
      onLayout={measure("line")}
    >
      <ListAction
        pill={pills ? "play" : undefined}
        icon={IconPlayerPlay}
        label={strings.library.play}
        held={held}
        onPress={onPlay}
      />
      {form !== null && (
        <ListAction
          {...shuffle}
          pill={pills ? "shuffle" : undefined}
          label={form === "named" ? shuffle.label : plain}
          accessibilityLabel={shuffle.label}
          held={held}
          onPress={onShuffle}
        />
      )}
      {/* Play and the named Shuffle measured with their labels, unseen, whatever the line shows. */}
      <View
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        className="absolute top-0 left-0 items-start opacity-0"
      >
        <Face icon={IconPlayerPlay} label={strings.library.play} onLayout={measure("play")} />
        <Face icon={shuffle.icon} label={shuffle.label} onLayout={measure("shuffle")} />
      </View>
    </View>
  );
}

/** A list action's face laid out as `ListAction` lays it out, to be measured. */
function Face({
  icon,
  label,
  onLayout,
}: {
  icon: ComponentType<IconProps>;
  label: string;
  onLayout: (event: LayoutChangeEvent) => void;
}) {
  return (
    <View
      className="flex-row items-center"
      style={{ minHeight: 48, gap: CELL }}
      onLayout={onLayout}
    >
      <ActionFace icon={icon} label={label} />
    </View>
  );
}
