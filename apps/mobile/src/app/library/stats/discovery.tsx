import IconChartBar from "@tabler/icons-react-native/IconChartBar";
import { useLayoutEffect, useState } from "react";
import { View } from "react-native";

import { grid } from "@/catalog/grid";
import { TitledSection } from "@/catalog/TitledSection";
import { useChromeInset } from "@/chrome/chrome";
import { EmptyState } from "@/components/EmptyState";
import { ScreenHeader } from "@/components/ScreenHeader";
import { Text } from "@/components/Text";
import { UnderlinedTabs, sectionTabMargins } from "@/components/UnderlinedTabs";
import { useScreenContent } from "@/lib/screenTiming";
import { useListScroll } from "@/lib/useListScroll";
import { useLocalisation } from "@/localisation/localisation";
import { PageTopGradient } from "@/pageGradient/PageGradient";
import { SongList } from "@/songs/SongList";
import { useDiscovery } from "@/stats/discovery";
import { DiscoveredArtistRow, NewMusic, PlaySources } from "@/stats/DiscoveryViews";
import { useRankedSongRows } from "@/stats/StatsViews";

const PREVIEW = 5;
const context = { kind: "stats", id: "discovery" } as const;
type Ranking = "songs" | "artists";

/** Stats › Discovery: what was new in the last 30 days, and where the plays came from. */
export default function StatsDiscoveryScreen() {
  const { strings } = useLocalisation();
  const text = strings.statsDiscovery;
  const [expanded, setExpanded] = useState({ songs: false, artists: false });
  const [tab, setTab] = useState<Ranking>("songs");
  const shown = useDiscovery();
  useScreenContent(shown !== undefined);
  const { listProps } = useListScroll(0);
  const bottom = useChromeInset();
  const songs = shown?.songs ?? [];
  const artists = shown?.artists ?? [];
  const both = songs.length > 0 && artists.length > 0;
  const selected = both ? tab : artists.length ? "artists" : "songs";
  const all = expanded[selected];
  const songRows = useRankedSongRows(
    expanded.songs ? songs : songs.slice(0, PREVIEW),
    context,
    true,
    songs,
  );
  const endSelection = songRows.selection.end;
  useLayoutEffect(() => {
    if (selected === "artists") endSelection();
  }, [selected, endSelection]);

  const header = (
    <View>
      <Text variant="footnote" tone="secondary">
        {strings.stats.periods.month.label}
      </Text>
      {shown?.newMusic != null && (
        <TitledSection title={text.newMusic}>
          <NewMusic newMusic={shown.newMusic} />
        </TitledSection>
      )}
      {shown !== undefined && shown[selected].length > 0 && (
        <TitledSection
          title={text[selected]}
          {...(shown[selected].length > PREVIEW
            ? {
                action: {
                  label: all ? text.less : selected === "songs" ? text.all : text.allArtists,
                  onPress: () => setExpanded((prev) => ({ ...prev, [selected]: !prev[selected] })),
                },
              }
            : {})}
        >
          {both && (
            <View style={sectionTabMargins}>
              <UnderlinedTabs<Ranking>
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
          {/* Keep the section gap before the first virtual row, with or without tabs. */}
          <View />
        </TitledSection>
      )}
      {shown?.newMusic === null && !songs.length && !artists.length && !shown.sources.length && (
        <EmptyState
          icon={IconChartBar}
          title={text.notEnough}
          message={strings.stats.countedHint}
        />
      )}
    </View>
  );
  const common = {
    ...listProps,
    className: "flex-1",
    contentContainerStyle: { paddingHorizontal: grid.margin, paddingBottom: bottom },
    ListHeaderComponent: header,
    ListFooterComponent: shown?.sources.length ? (
      <TitledSection title={text.sources}>
        <PlaySources sources={shown.sources} />
      </TitledSection>
    ) : null,
  };
  return (
    <View className="flex-1 bg-background">
      <PageTopGradient />
      <ScreenHeader title={text.title} />
      {selected === "songs" ? (
        <SongList {...common} {...songRows} />
      ) : (
        <SongList
          {...common}
          data={all ? artists : artists.slice(0, PREVIEW)}
          keyExtractor={(entry) => "artist:" + entry.item.id}
          context={context}
          song={() => null}
          onPlay={() => {}}
          onMenu={() => {}}
          renderSlot={({ item, index }) => <DiscoveredArtistRow entry={item} index={index} />}
        />
      )}
    </View>
  );
}
