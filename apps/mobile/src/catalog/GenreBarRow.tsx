import IconChevronDown from "@tabler/icons-react-native/IconChevronDown";
import { familyBarParts, ICON, MOTION_MS } from "@wave/core";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";

import { Text } from "@/components/Text";
import { useLocalisation } from "@/localisation/localisation";
import { motionDuration, timingConfig } from "@/motion/motionDuration";
import { Press } from "@/motion/Press";
import type { SelectableRowProps } from "@/selection/selectableRow";
import { leavesFrom } from "@/motion/flightPlace";
import { useThemeColor } from "@/theme/useThemeColor";

import { CheckSpace, useRowCheck } from "./CheckCell";
import { useGenreSource } from "./genreFlight";
import { BAR, INDENT, PART_GAP, THIN } from "./genreBars";
import { CELL } from "./grid";

type Props = SelectableRowProps & {
  name: string;
  /** What is under the name: a genre's family, or a closed family's genres. */
  line: string | null;
  trackCount: number;
  /** The bar's length as a share of the row (Core's `genreBarShare`). */
  share: number;
  /** The genres that split the bar, a family's (Core's `familyBarParts`). */
  parts?: readonly { readonly trackCount: number }[] | undefined;
  /**
   * A family's: whether it is unfolded, its chevron pointing the way, or null when it has nothing
   * to unfold, its chevron's cell left empty so the counts line up.
   */
  open?: boolean | null | undefined;
  /** A genre under its open family: stepped in, its bar thin. */
  inFamily?: boolean;
  /** The genre whose page a tap opens: its name, count and bar fly there. */
  opens?: number | undefined;
  /** Its bar is on its way from the family's (`FamilySplit`). */
  barAway?: boolean;
  height: number;
};

/**
 * Library › Genres' row: the name and its song count on one baseline, what is under the name, and
 * a bar in the primary colour as long as the genre or the family is relative to the largest. A
 * family's bar is split by genre in shades of that colour. TalkBack reads the count with its unit,
 * and whether a family is open.
 */
export function GenreBarRow({
  name,
  line,
  trackCount,
  share,
  parts,
  open,
  inFamily = false,
  barAway = false,
  opens,
  height,
  checked,
  onPress,
  onLongPress,
  onIntent,
}: Props) {
  const { strings } = useLocalisation();
  const accent = useThemeColor("accent");
  const selecting = checked !== undefined;
  // The bar and its count stay: a bar as long as before can still be told from its neighbours'.
  const { check, beside } = useRowCheck(checked, name);
  const count = strings.library.songCount(trackCount);
  const bar = inFamily ? THIN : BAR;
  const songs = strings.library.figure(trackCount);
  const {
    title,
    figure,
    bar: ownBar,
    nameAway,
    countAway,
    barAway: barFlown,
    fly,
  } = useGenreSource(selecting ? undefined : opens, name, songs);
  const shades = parts === undefined ? [{ songs: 1, shade: 1 }] : familyBarParts(parts);
  return (
    <Press
      accessibilityRole={selecting ? "checkbox" : "button"}
      accessibilityLabel={line === null ? `${name}, ${count}` : `${name}, ${count}, ${line}`}
      accessibilityState={
        selecting ? { checked } : typeof open === "boolean" ? { expanded: open } : undefined
      }
      onPress={() => {
        fly();
        onPress();
      }}
      onLongPress={onLongPress}
      onIntent={onIntent}
      haptic="selection"
      depth={0.015}
    >
      <View className="flex-row" style={{ height, paddingLeft: inFamily ? INDENT : 0 }}>
        <View className="flex-1 justify-end" style={{ paddingBottom: bar.bottom }}>
          <View className="flex-row items-center" style={{ gap: CELL * 1.5 }}>
            <View className="flex-1 flex-row items-baseline" style={{ gap: CELL * 1.5 }}>
              <Animated.View className="flex-1 items-start" style={beside}>
                {check && <CheckSpace check={check} />}
                {leavesFrom(
                  title,
                  nameAway,
                  <Text variant="subheadline" weight={500} numberOfLines={1}>
                    {name}
                  </Text>,
                )}
              </Animated.View>
              {leavesFrom(
                figure,
                countAway,
                <Text variant="footnote" tone="secondary" tabular numberOfLines={1}>
                  {songs}
                </Text>,
              )}
            </View>
            {open !== undefined && (
              <View style={{ width: ICON.small.size }}>
                {open !== null && (
                  <Turned owner={name} open={open}>
                    <IconChevronDown
                      size={ICON.small.size}
                      color={accent}
                      strokeWidth={ICON.small.stroke}
                    />
                  </Turned>
                )}
              </View>
            )}
          </View>
          {line !== null && (
            <Animated.View style={beside}>
              <Text variant="footnote" tone="secondary" numberOfLines={1}>
                {line}
              </Text>
            </Animated.View>
          )}
          <View className="bg-separator" style={{ height: bar.height, marginTop: bar.gap }}>
            <View
              ref={ownBar}
              collapsable={false}
              className="flex-row"
              style={{
                height: bar.height,
                gap: PART_GAP,
                width: `${(share * 100).toFixed(2)}%`,
                opacity: barAway || barFlown ? 0 : 1,
              }}
            >
              {shades.map(({ songs, shade }, index) => (
                <View
                  key={index}
                  className="bg-accent"
                  style={{ flexGrow: songs, flexBasis: 0, minWidth: 1, opacity: shade }}
                />
              ))}
            </View>
          </View>
        </View>
      </View>
    </Press>
  );
}

/** A family's chevron, turning as it opens. A recycled row's shows the next family's way at once. */
function Turned({ owner, open, children }: { owner: string; open: boolean; children: ReactNode }) {
  const turn = useSharedValue(open ? 1 : 0);
  const shown = useRef({ owner, open });
  useLayoutEffect(() => {
    const before = shown.current;
    shown.current = { owner, open };
    if (before.open === open) return;
    const to = open ? 1 : 0;
    turn.set(
      before.owner === owner
        ? withTiming(to, timingConfig(motionDuration(MOTION_MS.tabSwitch)))
        : to,
    );
  }, [owner, open, turn]);
  const style = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.get() * 180}deg` }] }));
  return <Animated.View style={style}>{children}</Animated.View>;
}
