import IconChartBar from "@tabler/icons-react-native/IconChartBar";
import { FadeIn, FadeOut, LinearTransition, ReduceMotion } from "react-native-reanimated";
import { MOTION_MS } from "@wave/core";
import { useCallback, useLayoutEffect, useMemo, useState } from "react";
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
import { MotionSlot } from "@/motion/MotionSlot";
import { PageTopGradient } from "@/pageGradient/PageGradient";
import { SongList } from "@/songs/SongList";
import { useDiscovery } from "@/stats/discovery";
import { DiscoveredArtistRow, NewMusic, PlaySources } from "@/stats/DiscoveryViews";
import { useRankedSongRows } from "@/stats/StatsViews";

const PREVIEW = 5;
const context = { kind: "stats", id: "discovery" } as const;
const rankLayout = LinearTransition.duration(MOTION_MS.tabSwitch).reduceMotion(ReduceMotion.System);
const rankEnter = FadeIn.duration(MOTION_MS.tabSwitch).reduceMotion(ReduceMotion.System);
const rankExit = FadeOut.duration(MOTION_MS.tabSwitch).reduceMotion(ReduceMotion.System);
type Ranking = "songs" | "artists";
type Page = NonNullable<ReturnType<typeof useDiscovery>>;
type ArtistRow = Page["artists"][number];
type Row = Page["songs"][number] | ArtistRow;

const isArtist = (row: Row): row is ArtistRow => "stayed" in row;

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
  // One list draws both tabs, keeping its head and scroll. While its data changes it can ask the
  // old tab's functions about the new tab's rows, so each of them takes either kind (#3212).
  const { keyExtractor: songKey, song: songEntry, selection: songSelection } = songRows;
  const keyExtractor = useCallback(
    (row: Row) => (isArtist(row) ? "artist:" + row.item.id : songKey(row)),
    [songKey],
  );
  const song = useCallback((row: Row) => (isArtist(row) ? null : songEntry(row)), [songEntry]);
  // Kept apart from the selection: a new one draws every mounted row again on each check.
  const { checkable: songCheckable } = songSelection;
  const checkable = useCallback(
    (row: Row) => !isArtist(row) && songCheckable(row),
    [songCheckable],
  );
  const selection = useMemo(
    () => ({
      selecting: songSelection.selecting,
      isChecked: (row: Row) => !isArtist(row) && songSelection.isChecked(row),
      toggle: (row: Row) => {
        if (!isArtist(row)) songSelection.toggle(row);
      },
      start: (row: Row) => {
        if (!isArtist(row)) songSelection.start(row);
      },
      checkable,
    }),
    [songSelection, checkable],
  );
  const endSelection = songSelection.end;
  useLayoutEffect(() => {
    if (selected === "artists") endSelection();
  }, [selected, endSelection]);

  const header = (
    <View>
      <Text variant="footnote" tone="secondary">
        {strings.stats.periods.month.label}
      </Text>
      <MotionSlot swapKey={shown?.newMusic == null ? "no-new-music" : "new-music"}>
        {shown?.newMusic != null && (
          <TitledSection title={text.newMusic}>
            <NewMusic newMusic={shown.newMusic} />
          </TitledSection>
        )}
      </MotionSlot>
      <MotionSlot
        swapKey={`${selected}:${all ? "all" : "preview"}:${shown?.[selected].length ?? 0}`}
      >
        {shown !== undefined && shown[selected].length > 0 && (
          <TitledSection
            title={text[selected]}
            {...(shown[selected].length > PREVIEW
              ? {
                  action: {
                    label: all ? text.less : selected === "songs" ? text.all : text.allArtists,
                    onPress: () =>
                      setExpanded((prev) => ({ ...prev, [selected]: !prev[selected] })),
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
      </MotionSlot>
      {shown?.newMusic === null && !songs.length && !artists.length && !shown.sources.length && (
        <EmptyState
          icon={IconChartBar}
          title={text.notEnough}
          message={strings.stats.countedHint}
        />
      )}
    </View>
  );
  return (
    <View className="flex-1 bg-background">
      <PageTopGradient />
      <ScreenHeader title={text.title} />
      <SongList<Row>
        {...listProps}
        animated
        itemLayoutAnimation={rankLayout}
        itemEntering={rankEnter}
        itemExiting={rankExit}
        className="flex-1"
        contentContainerStyle={{ paddingHorizontal: grid.margin, paddingBottom: bottom }}
        ListHeaderComponent={header}
        ListFooterComponent={
          shown?.sources.length ? (
            <TitledSection title={text.sources}>
              <PlaySources sources={shown.sources} />
            </TitledSection>
          ) : null
        }
        data={selected === "songs" ? songRows.data : all ? artists : artists.slice(0, PREVIEW)}
        keyExtractor={keyExtractor}
        context={context}
        song={song}
        selection={selection}
        onPlay={(row) => {
          if (!isArtist(row)) songRows.onPlay(row);
        }}
        onMenu={(row, options) => {
          if (!isArtist(row)) songRows.onMenu(row, options);
        }}
        onSongSwipe={(row, action) => {
          if (!isArtist(row)) songRows.onSongSwipe(row, action);
        }}
        renderSlot={({ item, index }) =>
          isArtist(item) ? <DiscoveredArtistRow entry={item} index={index} /> : null
        }
      />
    </View>
  );
}
