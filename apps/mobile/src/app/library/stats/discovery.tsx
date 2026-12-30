import IconChartBar from "@tabler/icons-react-native/IconChartBar";

import { useState } from "react";
import { RankedSongs } from "@/stats/StatsViews";
import { grid } from "@/catalog/grid";
import { TitledSection } from "@/catalog/TitledSection";
import { EmptyState } from "@/components/EmptyState";
import { StagedSections } from "@/components/StagedSections";
import { Text } from "@/components/Text";
import { useLocalisation } from "@/localisation/localisation";
import { useDiscovery } from "@/stats/discovery";
import { DiscoveredArtists, NewMusic, PlaySources } from "@/stats/DiscoveryViews";
import { StatsPage } from "@/stats/StatsPage";

/** A section's height for mounting them across frames, erring short. */
const SECTION_ESTIMATE = grid.row * 3;

/** Stats › Discovery: what was new in the last 30 days, and where the plays came from. */
export default function StatsDiscoveryScreen() {
  const { strings } = useLocalisation();
  const text = strings.statsDiscovery;
  const [all, setAll] = useState(false);
  const shown = useDiscovery();
  return (
    <StatsPage title={text.title} ready={shown !== undefined}>
      <Text variant="footnote" tone="secondary">
        {strings.stats.periods.month.label}
      </Text>
      {shown !== undefined && (
        <StagedSections name="DiscoverySections" estimate={SECTION_ESTIMATE}>
          {shown.newMusic !== null && (
            <TitledSection title={text.newMusic}>
              <NewMusic newMusic={shown.newMusic} />
            </TitledSection>
          )}
          {shown.songs.length > 0 && (
            <TitledSection
              title={text.songs}
              {...(shown.songs.length > 5
                ? {
                    action: { label: all ? text.less : text.all, onPress: () => setAll(!all) },
                  }
                : {})}
            >
              <RankedSongs
                ranking={all ? shown.songs : shown.songs.slice(0, 5)}
                queued={shown.songs}
                context={{ kind: "stats", id: "discovery" }}
              />
            </TitledSection>
          )}
          {shown.artists.length > 0 && (
            <TitledSection title={text.artists}>
              <DiscoveredArtists artists={shown.artists} />
            </TitledSection>
          )}
          {shown.sources.length > 0 && (
            <TitledSection title={text.sources}>
              <PlaySources sources={shown.sources} />
            </TitledSection>
          )}
          {shown.newMusic === null &&
            shown.songs.length === 0 &&
            shown.artists.length === 0 &&
            shown.sources.length === 0 && (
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
