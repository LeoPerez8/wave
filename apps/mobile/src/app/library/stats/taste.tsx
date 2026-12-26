import IconChartBar from "@tabler/icons-react-native/IconChartBar";
import { View } from "react-native";

import { grid } from "@/catalog/grid";
import { TitledSection } from "@/catalog/TitledSection";
import { useChromeInset } from "@/chrome/chrome";
import { EmptyState } from "@/components/EmptyState";
import { ScreenHeader } from "@/components/ScreenHeader";
import { StagedSections } from "@/components/StagedSections";
import { Text } from "@/components/Text";
import { useScreenContent } from "@/lib/screenTiming";
import { useListScroll } from "@/lib/useListScroll";
import { useLocalisation } from "@/localisation/localisation";
import { HeldAnimatedScrollView } from "@/motion/HeldScrollLock";
import { PageTopGradient } from "@/pageGradient/PageGradient";
import { useStatsTaste, type StatsTaste } from "@/stats/taste";
import {
  DecadesHeard,
  DevicesHeard,
  GenreMonths,
  LibraryHeard,
  MusicalAge,
} from "@/stats/TasteViews";

/** A section's height for mounting them across frames, erring short. */
const SECTION_ESTIMATE = grid.row * 3;

const isEmpty = ({ age, decades, genres, library, devices }: StatsTaste): boolean =>
  age === null && decades === null && genres === null && library === null && devices.length === 0;

/** Stats › Taste and Library: the listener's age, decades, genres, Library and devices. */
export default function StatsTasteScreen() {
  const { strings } = useLocalisation();
  const text = strings.statsTaste;
  const shown = useStatsTaste();
  useScreenContent(shown !== undefined);
  const bottomInset = useChromeInset();
  const { scrollRef } = useListScroll(0);
  return (
    <View className="flex-1 bg-background">
      <PageTopGradient />
      <ScreenHeader title={text.title} />
      <HeldAnimatedScrollView
        ref={scrollRef}
        scrollEventThrottle={16}
        contentContainerStyle={{ paddingHorizontal: grid.margin, paddingBottom: bottomInset }}
      >
        <Text variant="footnote" tone="secondary">
          {strings.stats.periods.all.label}
        </Text>
        {shown !== undefined && (
          <StagedSections name="TasteSections" estimate={SECTION_ESTIMATE}>
            {shown.age !== null && (
              <TitledSection title={text.age}>
                <MusicalAge age={shown.age} />
              </TitledSection>
            )}
            {shown.decades !== null && (
              <TitledSection title={text.decades}>
                <DecadesHeard decades={shown.decades} />
              </TitledSection>
            )}
            {shown.genres !== null && (
              <TitledSection title={text.genreMonths}>
                <GenreMonths genres={shown.genres} />
              </TitledSection>
            )}
            {shown.library !== null && (
              <TitledSection title={text.libraryHeard}>
                <LibraryHeard library={shown.library} />
              </TitledSection>
            )}
            {shown.devices.length > 0 && (
              <TitledSection title={text.devices}>
                <DevicesHeard devices={shown.devices} />
              </TitledSection>
            )}
            {isEmpty(shown) && (
              <EmptyState
                icon={IconChartBar}
                title={text.notEnough}
                message={strings.stats.countedHint}
              />
            )}
          </StagedSections>
        )}
      </HeldAnimatedScrollView>
    </View>
  );
}
