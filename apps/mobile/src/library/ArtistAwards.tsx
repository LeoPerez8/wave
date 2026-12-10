import IconChevronDown from "@tabler/icons-react-native/IconChevronDown";
import { ICON, type ArtistAward } from "@wave/core";
import { useState } from "react";
import { View } from "react-native";

import { CELL } from "@/catalog/grid";
import { TitleHead } from "@/catalog/TitleHead";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { useLocalisation } from "@/localisation/localisation";
import { Press } from "@/motion/Press";
import { useThemeColor } from "@/theme/useThemeColor";

/** How many awards show before Show more. */
const AWARDS_SHOWN = 4;

/**
 * About's Awards (docs/spec.md › Artist page): the heading with the count of wins, then each
 * award as a row, its name over "3 wins · 2023, 2020", in Core's order (`wikidataAwards`). A tap
 * opens the award's wins (year, category, the work when there is one), another closes them. Past
 * four awards, Show more opens the rest. "Source: Wikidata" closes the section. No awards, no
 * section: Core leaves the item out (`artistTabItems`).
 */
export function ArtistAwards({ awards }: { awards: readonly ArtistAward[] }) {
  const { strings } = useLocalisation();
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const secondary = useThemeColor("secondary");
  const shown = all ? awards : awards.slice(0, AWARDS_SHOWN);
  const total = awards.reduce((sum, award) => sum + award.wins.length, 0);
  return (
    <View>
      <TitleHead label={strings.library.countedHeading(strings.library.awards, total)} />
      {shown.map((award) => {
        const expanded = open === award.id;
        const line = [
          strings.library.awardWins(award.wins.length),
          ...(award.years.length > 0 ? [award.years.join(", ")] : []),
        ].join(" · ");
        return (
          <View key={award.id}>
            <Press
              accessibilityRole="button"
              accessibilityState={{ expanded }}
              onPress={() => setOpen(expanded ? null : award.id)}
            >
              <View
                className="flex-row items-center"
                style={{ minHeight: CELL * 7, gap: CELL * 2 }}
              >
                <View className="flex-1">
                  <Text variant="body" weight={500} numberOfLines={1}>
                    {award.award}
                  </Text>
                  <Text variant="body" tone="secondary" numberOfLines={1}>
                    {line}
                  </Text>
                </View>
                <View style={{ transform: [{ rotate: expanded ? "180deg" : "0deg" }] }}>
                  <IconChevronDown
                    size={ICON.small.size}
                    color={secondary}
                    strokeWidth={ICON.small.stroke}
                  />
                </View>
              </View>
            </Press>
            {expanded && (
              <View style={{ gap: CELL, paddingBottom: CELL * 2, paddingTop: CELL / 2 }}>
                {award.wins.map((win, index) => (
                  <View key={index} className="flex-row" style={{ gap: CELL * 2 }}>
                    <Text variant="subheadline" tone="secondary" style={{ width: CELL * 5 }}>
                      {win.year === null ? "" : String(win.year)}
                    </Text>
                    <Text variant="subheadline" className="flex-1">
                      {[win.category, win.work].filter((part) => part !== null).join(" · ")}
                    </Text>
                  </View>
                ))}
              </View>
            )}
          </View>
        );
      })}
      {awards.length > AWARDS_SHOWN && (
        <TextButton
          label={all ? strings.library.showLess : strings.library.showMore}
          accessibilityState={{ expanded: all }}
          onPress={() => setAll((was) => !was)}
          style={{ alignSelf: "flex-start" }}
        />
      )}
      <Text variant="footnote" tone="secondary" style={{ marginTop: CELL, marginBottom: CELL * 2 }}>
        {strings.library.awardsSource}
      </Text>
    </View>
  );
}
