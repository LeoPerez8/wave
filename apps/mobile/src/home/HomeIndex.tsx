import { homeIndexEntries, homeSectionTitle, type HomeSectionId } from "@wave/core";
import { memo } from "react";
import { View } from "react-native";

import { EntryRow } from "@/catalog/EntryRow";
import { Hairline } from "@/catalog/Hairline";
import { useLibraryCounts } from "@/library/hooks";
import { RenderCost } from "@/lib/renderCost";
import { useLocalisation } from "@/localisation/localisation";

import { SECTION_GAP } from "./homeOpening";
import { HOME_INDEX_PAGES } from "./homeIndexPages";
import { useMostPlayedOfAllTime } from "./mostPlayedOfAllTime";
import type { HomeContent } from "./homeOpening";

/**
 * Sections of Home that sit next to each other in the owner's order, drawn as
 * one index of entry rows, as the Library's are (#1697): a hairline over the
 * first, one under each, each row's count on its right where Core gives one,
 * each opening its section's full page. Rows whose section holds nothing are
 * left out (Core's `homeIndexEntries`); with none left, the index draws nothing.
 * Both reads are kept ready from startup (`homeReady.ts`, the Library's counts).
 */
export const HomeIndex = memo(function HomeIndex({
  ids,
  home,
}: {
  ids: readonly HomeSectionId[];
  home: HomeContent;
}) {
  const { strings } = useLocalisation();
  const ranking = useMostPlayedOfAllTime();
  const counts = useLibraryCounts();
  const entries = homeIndexEntries(ids, {
    ...(home.recentlyAdded === undefined
      ? {}
      : { "recently-added": home.recentlyAdded.length }),
    ...(home.mostPlayed === undefined ? {} : { "most-played": home.mostPlayed.length }),
    ...(ranking === undefined
      ? {}
      : {
          "most-played-albums": ranking.albums.length,
          "most-played-artists": ranking.artists.length,
        }),
    ...(counts === undefined ? {} : { favorites: counts.favorites }),
  });
  if (entries.length === 0) return null;
  return (
    <RenderCost name="HomeIndex">
      <View style={{ marginTop: SECTION_GAP }}>
        <Hairline />
        {entries.map(({ id, count }) => (
          <EntryRow
            key={id}
            label={homeSectionTitle(id, strings)}
            count={count}
            onPress={() => HOME_INDEX_PAGES[id]?.()}
          />
        ))}
      </View>
    </RenderCost>
  );
});
