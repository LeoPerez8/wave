import IconChevronDown from "@tabler/icons-react-native/IconChevronDown";
import { artistAwardsShown, ICON, MOTION_MS, type ArtistAwardList } from "@wave/core";
import { useEffect, useMemo, useState } from "react";
import { View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";

import { CELL } from "@/catalog/grid";
import { TitleHead } from "@/catalog/TitleHead";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { useLocalisation } from "@/localisation/localisation";
import { motionDuration, timingConfig } from "@/motion/motionDuration";
import { MotionSlot } from "@/motion/MotionSlot";
import { Press } from "@/motion/Press";
import { useThemeColor } from "@/theme/useThemeColor";

/**
 * About's Awards (docs/spec.md › Artist page): the heading with the count of wins, then each
 * award as a row, its name over "3 wins · 2023, 2020", in Core's order (`wikidataAwards`). A tap
 * opens the award's wins (year, category, the work when there is one), another closes them; a row
 * whose wins say nothing more than its line has no chevron and no tap. Past
 * four awards, Show more opens the rest. Core decides what shows and says it
 * (`artistAwardsShown`); this draws it. "Source: Wikipedia" or "Source: Wikidata", as the awards
 * came, closes the section. No awards, no
 * section: Core leaves the item out (`artistTabItems`).
 */
export function ArtistAwards({ awards }: { awards: ArtistAwardList }) {
  const { strings } = useLocalisation();
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const secondary = useThemeColor("secondary");
  const shown = useMemo(() => artistAwardsShown(awards, all, strings), [awards, all, strings]);
  const folded = useMemo(
    () => artistAwardsShown(awards, false, strings).rows.length,
    [awards, strings],
  );
  const row = (award: (typeof shown.rows)[number]) => {
    const opens = award.wins.length > 0;
    const expanded = opens && open === award.id;
    return (
      <View key={award.id}>
        <Press
          accessibilityRole={opens ? "button" : undefined}
          accessibilityState={opens ? { expanded } : undefined}
          disabled={!opens}
          onPress={() => setOpen(expanded ? null : award.id)}
        >
          <View className="flex-row items-center" style={{ minHeight: CELL * 7, gap: CELL * 2 }}>
            <View className="flex-1">
              <Text variant="body" weight={500} numberOfLines={1}>
                {award.award}
              </Text>
              <Text variant="body" tone="secondary" numberOfLines={1}>
                {award.line}
              </Text>
            </View>
            {opens && <TurningChevron open={expanded} color={secondary} />}
          </View>
        </Press>
        <MotionSlot>
          {expanded && (
            <View style={{ gap: CELL, paddingBottom: CELL * 2, paddingTop: CELL / 2 }}>
              {award.wins.map((win, index) => (
                <View key={index} className="flex-row" style={{ gap: CELL * 2 }}>
                  <Text variant="subheadline" tone="secondary" style={{ width: CELL * 5 }}>
                    {win.year}
                  </Text>
                  <Text variant="subheadline" className="flex-1">
                    {win.text}
                  </Text>
                </View>
              ))}
            </View>
          )}
        </MotionSlot>
      </View>
    );
  };
  return (
    <View>
      <TitleHead label={shown.heading} />
      {shown.rows.slice(0, folded).map(row)}
      <MotionSlot>{shown.rows.length > folded && shown.rows.slice(folded).map(row)}</MotionSlot>
      {shown.toggle !== null && (
        <TextButton
          label={shown.toggle}
          accessibilityState={{ expanded: all }}
          onPress={() => setAll((was) => !was)}
          style={{ alignSelf: "flex-start" }}
        />
      )}
      <Text variant="footnote" tone="secondary" style={{ marginTop: CELL, marginBottom: CELL * 2 }}>
        {shown.source}
      </Text>
    </View>
  );
}

/** The row's chevron, turning over as its wins open. */
function TurningChevron({ open, color }: { open: boolean; color: string }) {
  const turn = useSharedValue(open ? 1 : 0);
  useEffect(() => {
    turn.set(withTiming(open ? 1 : 0, timingConfig(motionDuration(MOTION_MS.tabSwitch))));
  }, [open, turn]);
  const style = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.get() * 180}deg` }] }));
  return (
    <Animated.View style={style}>
      <IconChevronDown size={ICON.small.size} color={color} strokeWidth={ICON.small.stroke} />
    </Animated.View>
  );
}
