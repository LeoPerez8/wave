import { useStackScreenOptions } from "@/chrome/tabScreens";
import { timingStackListeners } from "@/lib/timing";
import { pageScreenLayout } from "@/pageGradient/PageGradient";
import { Stack, useFocusEffect } from "expo-router";
import { useCallback } from "react";
import { View } from "react-native";

import { findSection } from "@/catalog/sections";
import { BackButton } from "@/components/BackButton";
import { LargeTitle, useLargeTitleTop } from "@/components/LargeTitleScreen";
import { useLocalisation } from "@/localisation/localisation";

import { SectionList } from "./SectionList";
import { sectionTitleLongPress } from "./sectionTitleLongPress";
import { openArmedAnchoredMenu } from "@/motion/menuRequest";
import { PageBody } from "@/motion/rowPage";
import { PageTopGradient } from "@/pageGradient/PageGradient";

/**
 * A section tab's own stack (each section tab's `_layout`): what its list
 * opens (an artist, an album…) is pushed inside the tab, under the tab bar,
 * and stays open while you're on another tab.
 */
export function SectionTabStack() {
  const screenOptions = useStackScreenOptions();
  return (
    <Stack
      screenListeners={timingStackListeners}
      screenLayout={pageScreenLayout}
      screenOptions={screenOptions}
    />
  );
}

/**
 * A Library section's screen: as a tab of its own (a section tab's first screen), or with
 * [back] when Library opens it. The two differ by Back alone (#2384). As a tab, what it opens
 * stays inside the tab (Core's `detailPath`), and the tab keeps your place while you're on
 * another one. A [slug] that names no section shows Library's title over "nothing here".
 */
export function SectionTabScreen({
  slug,
  back = false,
}: {
  slug: string | undefined;
  back?: boolean;
}) {
  useFocusEffect(
    useCallback(() => {
      if (slug === "playlists") openArmedAnchoredMenu("layout-playlists");
    }, [slug]),
  );
  const top = useLargeTitleTop();
  const { strings } = useLocalisation();
  const section = findSection(slug ?? "");
  return (
    <View className="flex-1 bg-background" style={{ paddingTop: top }}>
      <PageTopGradient />
      <LargeTitle
        leading={back ? <BackButton /> : undefined}
        title={section === undefined ? strings.tabs.library : strings.tabs[section.slug]}
        titleLongPress={sectionTitleLongPress(section)}
      />
      {back ? (
        <PageBody>
          <SectionList section={section} />
        </PageBody>
      ) : (
        <SectionList section={section} />
      )}
    </View>
  );
}
