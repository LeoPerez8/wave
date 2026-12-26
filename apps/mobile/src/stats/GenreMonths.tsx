import { chartShade, genreFamilyName, RADIUS, type StatsGenreMonths } from "@wave/core";
import { useWindowDimensions, View } from "react-native";

import { CELL, grid } from "@/catalog/grid";
import { useLocalisation } from "@/localisation/localisation";
import { useThemeColor } from "@/theme/useThemeColor";

import { ChartAxis, LegendItem } from "./ChartParts";

const MONTHS_HEIGHT = 150;
/** How far each family's shade stands from the background, the largest first and the others last. */
const SHADES = [1, 0.62, 0.38];
const OTHER_SHADE = 0.18;

/** The largest genre families in each month, stacked to a whole: one summary to a screen reader. */
export function GenreMonths({ genres }: { genres: StatsGenreMonths }) {
  const { strings } = useLocalisation();
  const text = strings.stats.genre;
  const width = useWindowDimensions().width - 2 * grid.margin;
  const [accent, background] = useThemeColor(["accent", "background"]);
  const parts = [
    ...genres.families.map(({ family, share }, index) => ({
      name: genreFamilyName(family.name, strings),
      share,
      colour: chartShade(accent, background, SHADES[index]!),
    })),
    {
      name: text.other,
      share: genres.other,
      colour: chartShade(accent, background, OTHER_SHADE),
    },
  ];
  const shown = parts.filter(({ share }) => share > 0);
  const shares = shown.map(({ name, share }) => text.monthsShare(name, Math.round(share * 100)));
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={text.monthsSummary(genres.from, genres.to, shares.join(", "))}
      style={{ gap: CELL * 1.5 }}
    >
      <View>
        <View className="flex-row" style={{ height: MONTHS_HEIGHT, gap: 2 }}>
          {genres.months.map((month, index) => (
            <View key={index} className="flex-1 flex-col-reverse" style={{ gap: 2 }}>
              {month?.map((share, part) =>
                share === 0 ? null : (
                  <View
                    key={parts[part]!.name}
                    style={{
                      flex: share,
                      borderRadius: RADIUS.badge,
                      backgroundColor: parts[part]!.colour,
                    }}
                  />
                ),
              )}
            </View>
          ))}
        </View>
        <ChartAxis labels={genres.axis} bars={genres.months.length} width={width} />
      </View>
      <View className="flex-row flex-wrap" style={{ columnGap: CELL * 2, rowGap: CELL / 2 }}>
        {shown.map(({ name, colour }) => (
          <LegendItem key={name} label={name} colour={colour} />
        ))}
      </View>
    </View>
  );
}
