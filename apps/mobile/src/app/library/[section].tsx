import { SongSortButton } from "@/library/SongSortButton";
import { useLocalSearchParams } from "expo-router";
import { View } from "react-native";

import { findSection } from "@/catalog/sections";
import { ScreenHeader } from "@/components/ScreenHeader";
import { useLocalisation } from "@/localisation/localisation";
import { SectionList } from "@/library/SectionList";
import { sectionTitleLongPress } from "@/library/sectionTitleLongPress";
import { PageTopGradient } from "@/pageGradient/PageGradient";

/** A Library list: Playlists, Artists, Albums, Songs, Genres or Favorites. */
export default function LibrarySectionScreen() {
  const { section: slug } = useLocalSearchParams<{ section: string }>();
  const { strings } = useLocalisation();
  const section = findSection(slug);
  return (
    <View className="flex-1 bg-background">
      <PageTopGradient />
      <ScreenHeader
        actions={
          (section?.slug === "songs" || section?.slug === "favorites") && (
            <SongSortButton kind={section.slug} />
          )
        }
        title={section === undefined ? strings.tabs.library : strings.tabs[section.slug]}
        titleLongPress={sectionTitleLongPress(section)}
      />
      <SectionList pushed section={section} />
    </View>
  );
}
