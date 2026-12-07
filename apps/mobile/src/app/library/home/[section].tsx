import { HOME_INDEX_SECTIONS, homeSectionTitle, type HomeSectionId } from "@wave/core";
import { useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback } from "react";
import { View } from "react-native";
import { HeldScrollView } from "@/motion/HeldScrollLock";

import { grid } from "@/catalog/grid";
import { useChromeInset } from "@/chrome/chrome";
import { ScreenHeader } from "@/components/ScreenHeader";
import { HomeSectionPage } from "@/home/HomeSection";
import { useHome } from "@/library/hooks";
import { useLocalisation } from "@/localisation/localisation";
import { PageTopGradient } from "@/pageGradient/PageGradient";
import { useHomeSelection } from "@/selection/useHomeSelection";

/**
 * The page a Home index row opens (#1697, #1698, #1699): the section's title,
 * then its whole content (In your orbit, From your library, Recently added, Most played).
 */
export default function HomeSectionScreen() {
  const { section } = useLocalSearchParams<{ section: string }>();
  const { strings } = useLocalisation();
  const home = useHome();
  const bottom = useChromeInset();
  const selection = useHomeSelection();
  const endSelection = selection.end;
  useFocusEffect(useCallback(() => () => endSelection(), [endSelection]));
  const id = HOME_INDEX_SECTIONS.find((known) => known === section) as HomeSectionId | undefined;
  return (
    <View className="flex-1 bg-background">
      <PageTopGradient />
      <ScreenHeader title={id === undefined ? "" : homeSectionTitle(id, strings)} />
      <HeldScrollView
        contentContainerStyle={{ paddingHorizontal: grid.margin, paddingBottom: bottom }}
      >
        {id !== undefined && home !== undefined && (
          <HomeSectionPage id={id} home={home} selection={selection} />
        )}
      </HeldScrollView>
    </View>
  );
}
