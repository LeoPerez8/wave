import { ICON, formatNumber, type LibrarySectionSlug } from "@wave/core";
import { useLocalisation } from "@/localisation/localisation";
import IconCheck from "@tabler/icons-react-native/IconCheck";
import { View } from "react-native";

import { Text } from "@/components/Text";
import { SUBHEADLINE_SIZE, TITLE3_SIZE } from "@/components/textVariants";
import { ChangedDot } from "./cards/CardParts";
import { MotionMark, usePresence } from "@/motion/MotionPresence";
import { MotionSwap } from "@/motion/MotionSwap";
import { leavesFrom } from "@/motion/flightPlace";
import { useRowPage } from "@/motion/rowPage";
import { Press } from "@/motion/Press";
import { useThemeColor } from "@/theme/useThemeColor";

import { EntryLine } from "./EntryLine";
import { CELL, grid } from "./grid";
import { Hairline } from "./Hairline";
import { LibraryEntryIcon } from "./LibraryEntryIcon";

type Props = {
  label: string;
  /** The Library category icon, when this row is a Library entry. */
  icon?: LibrarySectionSlug;
  /** Item count, when known; the column stays reserved either way. */
  count?: number | undefined;
  onPress: () => void;
  /** The page a tap opens (`pushPage`), titled as this row is: its name and count go there. */
  opens?: string | undefined;
  /** The hairline under the entry; the last entry in a card goes without. */
  divider?: boolean;
  /** Looks pressed: the entry a finger sliding across its menu would run. */
  highlighted?: boolean;
  /** The current choice among the card's entries (a sort): marked with a check. */
  selected?: boolean;
  /** Deletes something (a song's file): the label in the destructive colour. */
  destructive?: boolean;
  /**
   * A short line saying what the entry does, in secondary text under its
   * label while `lineShown`. Screen readers always read it, as the hint.
   */
  line?: string | undefined;
  /** Shows `line`: it fades in as the row opens room for it, and out as it closes. */
  lineShown?: boolean;
  /**
   * How screen readers get `line`: as the hint (what the entry does), or
   * with the label (where a choice already sits), so it's heard with the name.
   */
  lineRead?: "hint" | "label";
  /**
   * Something waits inside (an invite, under Playlists): the accent dot before the count, which
   * screen readers hear as this.
   */
  changed?: string | undefined;
};

/** A Library entry (Playlists, Artists, …): one quiet line of type, with an optional category icon. */
export function EntryRow({
  label,
  icon,
  count,
  onPress,
  opens,
  divider = true,
  highlighted = false,
  selected = false,
  destructive = false,
  line,
  lineShown = false,
  lineRead = "hint",
  changed,
}: Props) {
  const accent = useThemeColor("accent");
  const dot = usePresence(label, changed !== undefined);
  const { language } = useLocalisation();
  const counts = count === undefined ? "" : formatNumber(language, count);
  const counted = count === undefined ? label : `${label}, ${counts}`;
  const named = changed === undefined ? counted : `${counted}, ${changed}`;
  const page = useRowPage(opens, {
    name: { text: label, size: TITLE3_SIZE },
    count: counts === "" ? undefined : { text: counts, size: SUBHEADLINE_SIZE },
  });
  const lineInLabel = lineRead === "label" && line !== undefined;
  return (
    <Press
      accessibilityRole="button"
      accessibilityLabel={lineInLabel ? `${named}, ${line}` : named}
      accessibilityHint={lineInLabel ? undefined : line}
      onPress={() => {
        page.fly();
        onPress();
      }}
      accessibilityState={{ selected }}
      haptic="selection"
      highlighted={highlighted}
    >
      {/* At least a row tall, taller where large text or a wrapping label needs it. */}
      <View className="flex-row items-center" style={{ minHeight: grid.libraryEntry }}>
        {icon !== undefined && (
          <View style={{ marginRight: CELL * 1.5 }}>
            <LibraryEntryIcon section={icon} color={accent} />
          </View>
        )}
        <View className="flex-1" style={{ paddingVertical: CELL / 2 }}>
          {leavesFrom(
            opens === undefined ? undefined : page.title,
            page.nameAway,
            <Text variant="title3" tone={destructive ? "destructive" : "foreground"}>
              {label}
            </Text>,
          )}
          {line !== undefined && <EntryLine text={line} shown={lineShown} />}
        </View>
        {dot && (
          <MotionMark at={dot} space={CELL * 2}>
            <ChangedDot />
          </MotionMark>
        )}
        {selected ? (
          <IconCheck size={ICON.menu.size} color={accent} strokeWidth={ICON.menu.stroke} />
        ) : (
          leavesFrom(
            opens === undefined ? undefined : page.figure,
            page.countAway,
            <MotionSwap swapKey={counts} owner={label} align="end">
              <Text variant="subheadline" tone="secondary" tabular>
                {counts}
              </Text>
            </MotionSwap>,
          )
        )}
      </View>
      {divider && (
        <View pointerEvents="none" style={{ position: "absolute", left: 0, right: 0, bottom: 0 }}>
          <Hairline />
        </View>
      )}
    </Press>
  );
}
