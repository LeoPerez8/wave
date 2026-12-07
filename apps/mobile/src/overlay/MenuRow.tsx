import IconCheck from "@tabler/icons-react-native/IconCheck";
import IconPoint from "@tabler/icons-react-native/IconPoint";
import * as Haptics from "expo-haptics";
import { Pressable, Text, View } from "react-native";

import { CELL, grid } from "@/catalog/grid";
import { Hairline } from "@/catalog/Hairline";
import { useThemeColor } from "@/theme/useThemeColor";
import { ACTION_ICONS, type ActionIcon, type MenuAction } from "@/playback/actionIcons";

/** A menu row's icon: a Tabler line icon a little taller than the Body label beside it. */
const ICON_SIZE = 22;
const ICON_STROKE = 1.75;

/** How far a touched row dims: as far as a `Press` does. */
const PRESSED_OPACITY = 0.65;

export type MenuRowProps = {
  /** What the row does: it picks the row's icon (`ACTION_ICONS`), the same in every menu. */
  action?: MenuAction | undefined;
  /** Draws another icon than the action's (Shuffle's follows the shuffle kind chosen). */
  icon?: ActionIcon | undefined;
  label: string;
  onPress: () => void;
  /** The hairline under the row; the one at the card's edge goes without (Core `entryDivider`). */
  divider?: boolean;
  /** Deletes something for good: the icon and label in the destructive colour. */
  destructive?: boolean;
  /** What screen readers add after the label (a sample menu's "only closes the menu"). */
  accessibilityHint?: string | undefined;
  /** Prototype for #1708: a choice card's checked entry, a check at the row's end. */
  selected?: boolean | undefined;
  /** Prototype for #1708: a choice's caption under its label. */
  line?: string | undefined;
};

/**
 * One row of a long-press menu's list: the action's icon, then its label in
 * the list text size (Body, as a song row's title), both in the row's text
 * colour. At least a list row tall, taller where large text or a wrapping
 * label needs it.
 *
 * A light row (#1646): a plain pressable that dims while touched, with no
 * animation, shared value or subscription of its own. The entry a sliding
 * finger is over is shown by the list's one highlight (`useLightSlideToChoose`),
 * so a slide renders no row.
 */
export function MenuRow({
  action,
  icon,
  label,
  onPress,
  divider = true,
  destructive = false,
  accessibilityHint,
  selected,
  line,
}: MenuRowProps) {
  const Icon = icon ?? (action === undefined ? IconPoint : ACTION_ICONS[action]);
  const accent = useThemeColor("accent");
  const tone = useThemeColor(destructive ? "destructive" : "foreground");
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={selected === undefined ? undefined : { selected }}
      accessibilityHint={accessibilityHint}
      onPress={() => {
        void Haptics.selectionAsync();
        onPress();
      }}
      style={({ pressed }) => ({
        minHeight: 48,
        justifyContent: "center",
        opacity: pressed ? PRESSED_OPACITY : 1,
      })}
    >
      <View className="flex-row items-center" style={{ minHeight: grid.row, gap: CELL * 1.5 }}>
        <Icon size={ICON_SIZE} color={tone} strokeWidth={ICON_STROKE} />
        <View className="flex-1" style={{ paddingVertical: CELL / 2 }}>
          <Text
            className={`font-sans text-body ${destructive ? "text-destructive" : "text-foreground"}`}
          >
            {label}
          </Text>
          {line !== undefined && (
            <Text className="font-sans text-footnote text-secondary">{line}</Text>
          )}
        </View>
        {selected === true && <IconCheck size={20} color={accent} strokeWidth={ICON_STROKE} />}
      </View>
      {divider && <Hairline />}
    </Pressable>
  );
}
