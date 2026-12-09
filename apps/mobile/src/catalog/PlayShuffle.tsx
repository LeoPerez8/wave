import IconPlayerPlay from "@tabler/icons-react-native/IconPlayerPlay";
import { ICON, shuffleLabelForm, type PlayShuffleRoom } from "@wave/core";
import { useState, type ComponentType, type ReactNode } from "react";
import { View, type LayoutChangeEvent } from "react-native";

import { Text } from "@/components/Text";
import { textStyle } from "@/components/textVariants";

import { IconButton } from "@/components/IconButton";
import { useShuffleControl } from "@/nowPlaying/ShuffleMenu";
import { useThemeColor } from "@/theme/useThemeColor";

import { CELL, widthOf } from "./grid";
import { useLocalisation } from "@/localisation/localisation";

type IconProps = { size?: number; color?: string; strokeWidth?: number };

/** The space between Play and Shuffle. */
const GAP = CELL * 4;

/** How far a 48dp icon target reaches past a line of text above and below, so the line keeps its height. */
const TARGET_OVERHANG = -CELL * 1.5;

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
export function ListAction({
  icon,
  label,
  onPress,
  onLongPress,
  accessibilityLabel = label,
  accessibilityHint,
}: {
  icon: ComponentType<IconProps>;
  label: string;
  onPress: () => void;
  onLongPress?: () => void;
  accessibilityLabel?: string;
  accessibilityHint?: string;
}) {
  return (
    <IconButton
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
        justifyContent: "flex-start",
      }}
      captionProps={{
        numberOfLines: 1,
        className: textStyle("body", { weight: 500, tone: "none" }).className,
        style: { flexShrink: 1 },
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

/** A head action as its 48dp teal icon. */
export function HeadActionButton({ action }: { action: HeadAction }) {
  return (
    <IconButton
      icon={action.icon}
      label={action.accessibilityLabel}
      onPress={action.onPress}
      haptic="impact"
      style={{ width: 48, height: 48 }}
    />
  );
}

/**
 * A head's count or furniture line with the list's other actions at its end
 * as 48dp icons (the last glyph on the right margin, as Back sits on the
 * left). The targets reach past the line rather than make it taller.
 */
export function LineWithActions({
  children,
  actions,
}: {
  children: ReactNode;
  /** Head actions, the sort button, a playlist's ⋯: left out or null when there are none. */
  actions?: ReactNode;
}) {
  if (actions == null || actions === false) return <>{children}</>;
  return (
    <View className="flex-row items-center" style={{ columnGap: CELL }}>
      <View className="flex-1">{children}</View>
      <View className="flex-row items-center -mr-3" style={{ marginVertical: TARGET_OVERHANG }}>
        {actions}
      </View>
    </View>
  );
}

type Props = {
  onPlay: () => void;
  onShuffle: () => void;
};

type Measured = Omit<PlayShuffleRoom, "gap">;

const NOTHING_MEASURED: Measured = { line: undefined, play: undefined, shuffle: undefined };

/**
 * Play and Shuffle for a list: two teal line-icon actions, no containers,
 * alone on their line with their labels. Shuffle says the chosen shuffle's
 * name when it fits beside Play and plain Shuffle when it doesn't (Core's
 * `shuffleLabelForm`); either way the full name is what's heard.
 */
export function PlayShuffle({ onPlay, onShuffle }: Props) {
  const { strings } = useLocalisation();
  const shuffle = useShuffleControl();
  const plain = strings.playbackText.shuffle;
  const [measured, setMeasured] = useState<Measured>(NOTHING_MEASURED);
  // Each width is kept only when it changed, so layout settles.
  const measure = (key: keyof Measured) => (event: LayoutChangeEvent) => {
    const width = widthOf(event);
    setMeasured((current) => (current[key] === width ? current : { ...current, [key]: width }));
  };
  const form = shuffle.label === plain ? "named" : shuffleLabelForm({ ...measured, gap: GAP });

  return (
    <View
      className="flex-row items-center"
      style={{ columnGap: GAP, minHeight: 48 }}
      onLayout={measure("line")}
    >
      <ListAction icon={IconPlayerPlay} label={strings.library.play} onPress={onPlay} />
      {form !== null && (
        <ListAction
          {...shuffle}
          label={form === "named" ? shuffle.label : plain}
          accessibilityLabel={shuffle.label}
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
