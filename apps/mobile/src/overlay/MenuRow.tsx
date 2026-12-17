import IconCheck from "@tabler/icons-react-native/IconCheck";
import { ICON, RADIUS, type GoToDestination } from "@wave/core";
import * as Haptics from "expo-haptics";
import type { ReactNode } from "react";
import { Pressable, View } from "react-native";

import { ArtistImage, type ArtistImageSource } from "@/catalog/ArtistImage";
import { EntryLine } from "@/catalog/EntryLine";
import { CELL, grid } from "@/catalog/grid";
import { Hairline } from "@/catalog/Hairline";
import { Mosaic } from "@/catalog/Mosaic";
import { Text } from "@/components/Text";
import { useThemeColor } from "@/theme/useThemeColor";
import { ACTION_ICONS, type ActionIcon, type MenuAction } from "@/playback/actionIcons";

/** A Go to entry's thumbnail: an album's cover file, or the artist `ArtistImage` draws. */
export type MenuThumbImage = string | ArtistImageSource;

/** Where a song menu's Go to entry leads: its second line and thumbnail (Core's `goToDestination`). */
export type MenuDestination = GoToDestination<MenuThumbImage>;

/** A destination's thumbnail: as tall as a song row's cover. */
const THUMB = CELL * 5;

/** How far a touched row dims: as far as a `Press` does. */
const PRESSED_OPACITY = 0.65;

export type MenuRowProps = {
  label: string;
  onPress: () => void;
  /** The hairline under the row; the one at the card's edge goes without (Core `entryDivider`). */
  divider?: boolean;
  /** Deletes something for good: the icon and label in the destructive colour. */
  destructive?: boolean;
  /** A short word on the row's right, in Footnote graphite, read after the label. */
  detail?: string | undefined;
  /** What screen readers add after the label (a sample menu's "only closes the menu"). */
  accessibilityHint?: string | undefined;
  /**
   * Looks pressed: the choice a finger sliding across a card would run, on a card whose rows
   * render as the finger moves (Shuffle's, whose line follows it). A long-press menu's list
   * shows it with its one highlight instead.
   */
  highlighted?: boolean | undefined;
  /** The current choice, marked with an accent check and announced as selected. */
  selected?: boolean | undefined;
  /**
   * A short line under the label in Footnote while [lineShown], easing open and closed as
   * an entry's does (`EntryLine`). Screen readers always read it, shown or not.
   */
  line?: string | undefined;
  lineShown?: boolean;
  /** How screen readers get [line]: as the hint (what a choice does), or with the label (where a choice already sits). */
  lineRead?: "hint" | "label";
  /**
   * Where a song's Go to Album or Go to Artist leads (#2377): the label steps back to a
   * secondary first line over the destination, and its cover or portrait takes the icon's
   * place when memory has one. Screen readers read it after the label.
   */
  destination?: MenuDestination | undefined;
  /**
   * Sits on the row's right edge, outside the row's own press, with its own touch and label
   * (the tab card's update check on Version History, #1801).
   */
  trailing?: ReactNode;
} & (
  | {
      /** What the row does: it picks the row's icon (`ACTION_ICONS`), the same in every menu. */
      action: MenuAction;
      /** Draws another icon than the action's (Shuffle's follows the shuffle kind chosen). */
      icon?: ActionIcon | undefined;
    }
  | {
      action?: undefined;
      /** A card's choice that is no menu action (a sleep timer's duration, a slot's None). */
      icon: ActionIcon;
    }
);

/**
 * One row of a long-press menu's list: the action's icon, then its label in
 * the list text size (Body, as a song row's title), both in the row's text
 * colour. At least a list row tall, taller where large text or a wrapping
 * label needs it. The Sleep timer, Shuffle and Change button cards draw their
 * choices with it too (#1708): the chosen one checked, a line under the label
 * where one says what a choice does or where it already sits.
 *
 * A light row (#1646): a plain pressable that dims while touched, with no
 * animation, shared value or subscription of its own. A card that keeps slide
 * to choose (Shuffle's) marks the entry under the finger with [highlighted].
 */
export function MenuRow({
  action,
  icon,
  label,
  onPress,
  divider = true,
  destructive = false,
  detail,
  accessibilityHint,
  highlighted = false,
  selected,
  line,
  lineShown = true,
  lineRead = "hint",
  destination,
  trailing,
}: MenuRowProps) {
  const Icon = icon ?? ACTION_ICONS[action!];
  const [tone, accent] = useThemeColor([destructive ? "destructive" : "foreground", "accent"]);
  const lineInLabel = lineRead === "label" && line !== undefined;
  const where = destination?.line ?? null;
  const thumb = destination?.thumb ?? null;
  const named = where === null ? label : `${label}, ${where}`;
  const spoken = detail === undefined ? named : `${named}, ${detail}`;
  const row = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={lineInLabel ? `${spoken}, ${line}` : spoken}
      accessibilityHint={lineInLabel ? accessibilityHint : (accessibilityHint ?? line)}
      accessibilityState={selected === undefined ? undefined : { selected }}
      onPress={() => {
        void Haptics.selectionAsync();
        onPress();
      }}
      style={({ pressed }) => ({
        flex: trailing === undefined ? undefined : 1,
        minHeight: 48,
        justifyContent: "center",
        opacity: pressed || highlighted ? PRESSED_OPACITY : 1,
      })}
    >
      <View
        className="flex-row items-center"
        style={{ minHeight: where === null ? grid.row : grid.row + CELL, gap: CELL * 1.5 }}
      >
        {thumb === null ? (
          <Icon size={ICON.menu.size} color={tone} strokeWidth={ICON.menu.stroke} />
        ) : typeof thumb.image === "string" ? (
          <Mosaic paths={[thumb.image]} size={THUMB} radius={RADIUS.badge} />
        ) : (
          <ArtistImage artist={thumb.image} size={THUMB} />
        )}
        <View className="flex-1" style={{ paddingVertical: CELL / 2 }}>
          {where === null ? (
            <Text variant="body" tone={destructive ? "destructive" : "foreground"}>
              {label}
            </Text>
          ) : (
            <>
              <Text variant="body" tone="secondary">
                {label}
              </Text>
              <Text variant="body" weight={500} tone="foreground" numberOfLines={2}>
                {where}
              </Text>
            </>
          )}
          {line !== undefined && <EntryLine text={line} shown={lineShown} size="footnote" />}
        </View>
        {detail !== undefined && (
          <Text variant="footnote" tone="secondary" numberOfLines={1}>
            {detail}
          </Text>
        )}
        {selected === true && (
          <IconCheck size={ICON.settings.size} color={accent} strokeWidth={ICON.menu.stroke} />
        )}
      </View>
      {trailing === undefined && divider && <Hairline />}
    </Pressable>
  );
  if (trailing === undefined) return row;
  return (
    <View>
      <View className="flex-row items-center" style={{ gap: CELL }}>
        {row}
        {trailing}
      </View>
      {divider && <Hairline />}
    </View>
  );
}
