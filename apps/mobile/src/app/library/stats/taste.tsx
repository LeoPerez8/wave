import IconChartBar from "@tabler/icons-react-native/IconChartBar";
import { useWindowDimensions, View } from "react-native";

import { BODY_LINE, CELL, grid, SUBHEADLINE_LINE } from "@/catalog/grid";
import { SkeletonLine } from "@/catalog/SkeletonLine";
import { SkeletonGroup } from "@/catalog/Skeletons";
import { TitledSection } from "@/catalog/TitledSection";
import { EmptyState } from "@/components/EmptyState";
import { StagedSections } from "@/components/StagedSections";
import { Text } from "@/components/Text";
import { useLocalisation } from "@/localisation/localisation";
import { StatsPage } from "@/stats/StatsPage";
import { useStatsTaste, type StatsTaste } from "@/stats/taste";
import { DecadesHeard, DevicesHeard, LibraryHeard, MusicalAge } from "@/stats/TasteViews";

/** A section's height for mounting them across frames, erring short. */
const SECTION_ESTIMATE = grid.row * 3;

const isEmpty = ({ age, decades, library, devices }: StatsTaste): boolean =>
  age === null && decades === null && library === null && devices.length === 0;

/** Still placeholders in the shape of the page's sections while it is first read. */
function TasteSkeleton() {
  const text = useLocalisation().strings.statsTaste;
  const { fontScale } = useWindowDimensions();
  const scale = Math.max(1, fontScale);
  return (
    <SkeletonGroup label={text.loading}>
      <View style={{ gap: CELL * 3 }}>
        {[0, 1, 2].map((section) => (
          <View key={section} style={{ gap: CELL }}>
            <SkeletonLine lineHeight={SUBHEADLINE_LINE * scale} width="40%" />
            <SkeletonLine lineHeight={BODY_LINE * scale} width={section === 0 ? "35%" : "75%"} />
            {section > 0 && <SkeletonLine lineHeight={CELL * 2 * scale} width="100%" />}
          </View>
        ))}
      </View>
    </SkeletonGroup>
  );
}

/** Stats › Taste and Library: the listener's age, decades, Library and devices. */
export default function StatsTasteScreen() {
  const { strings } = useLocalisation();
  const text = strings.statsTaste;
  const shown = useStatsTaste();
  return (
    <StatsPage title={text.title} ready={shown !== undefined}>
      <Text variant="footnote" tone="secondary">
        {strings.stats.periods.all.label}
      </Text>
      {shown === undefined ? (
        <TasteSkeleton />
      ) : (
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
    </StatsPage>
  );
}
