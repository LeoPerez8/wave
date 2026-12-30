import IconChartBar from "@tabler/icons-react-native/IconChartBar";

import { useState } from "react";
import { RankedSongs } from "@/stats/StatsViews";
import { View } from "react-native";
import { UnderlinedTabs, sectionTabMargins } from "@/components/UnderlinedTabs";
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
const PREVIEW = 5;

/** Stats › Discovery: what was new in the last 30 days, and where the plays came from. */
export default function StatsDiscoveryScreen() {
  const { strings } = useLocalisation();
  const text = strings.statsDiscovery;
  const [expanded, setExpanded] = useState({ songs: false, artists: false });
  const [tab, setTab] = useState<"songs" | "artists">("songs");
  const shown = useDiscovery();
  const hasSongs = !!shown?.songs.length;
  const hasArtists = !!shown?.artists.length;
  const songsSelected = hasSongs && (!hasArtists || tab === "songs");
  const selected = songsSelected ? "songs" : "artists";
  const all = expanded[selected];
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
          {(hasSongs || hasArtists) && (
            <TitledSection
              title={songsSelected ? text.songs : text.artists}
              {...(shown[selected].length > PREVIEW
                ? {
                    action: {
                      label: all ? text.less : songsSelected ? text.all : text.allArtists,
                      onPress: () =>
                        setExpanded((prev) => ({ ...prev, [selected]: !prev[selected] })),
                    },
                  }
                : {})}
            >
              {hasSongs && hasArtists && (
                <View style={sectionTabMargins}>
                  <UnderlinedTabs<"songs" | "artists">
                    label={text.title}
                    selected={selected}
                    onSelect={setTab}
                    segments={[
                      { id: "songs", label: strings.stats.facts.songs },
                      { id: "artists", label: strings.stats.facts.artists },
                    ]}
                  />
                </View>
              )}
              {songsSelected ? (
                <RankedSongs
                  ranking={all ? shown.songs : shown.songs.slice(0, PREVIEW)}
                  queued={shown.songs}
                  context={{ kind: "stats", id: "discovery" }}
                />
              ) : (
                <DiscoveredArtists
                  artists={all ? shown.artists : shown.artists.slice(0, PREVIEW)}
                />
              )}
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
