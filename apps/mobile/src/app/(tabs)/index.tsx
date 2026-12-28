import { recordHomeHeight } from "@/home/homeHeights";
import { useRenderCost } from "@/lib/renderCost";
import { HomeFollowProvider } from "@/home/useHomeFollow";
import { useLocalisation } from "@/localisation/localisation";
import { useScreenContent } from "@/lib/screenTiming";
import IconMusic from "@tabler/icons-react-native/IconMusic";
import IconSettings from "@tabler/icons-react-native/IconSettings";
import { homeItems, type HomeSectionId, type RecapPeriod } from "@wave/core";
import { Link, useFocusEffect } from "expo-router";
import { createContext, memo, use, useCallback, useState, type ReactNode } from "react";
import { Pressable, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { MotionSlot } from "@/motion/MotionSlot";
import { CELL, grid } from "@/catalog/grid";
import { EmptyState } from "@/components/EmptyState";
import { IconButton } from "@/components/IconButton";
import { LargeTitleScreen } from "@/components/LargeTitleScreen";
import { StagedSections } from "@/components/StagedSections";
import { Text } from "@/components/Text";
import { useHomeArrangement, homeTitleLongPress } from "@/home/homeArrangement";
import { useHomeTitleFlow } from "@/home/homeTitleHint";
import { HomeDiscoverRowsProvider, HomeSection } from "@/home/HomeSection";
import { MagicQueueContext } from "@/home/homeDiscoverRowsContext";
import { HomeRefreshControl } from "@/home/HomeRefreshControl";
import { useHomeScreenContent } from "@/home/homeContent";
import {
  homeItemEstimate,
  homeOpeningState,
  homeSectionsViewport,
  QUEUE_OVERLAP,
  SECTION_GAP,
} from "@/home/homeOpening";
import { useHomeContentDrawn } from "@/home/homeContentDrawn";
import { useYtMusicEnabled } from "@/settings/ytMusic";
import { useNothingToShow } from "@/library/nothingToShow";
import { startSavingHomeSnapshot, usePersonalPlaylistCount } from "@/home/homeSnapshot";
import { useHomeWorkSight } from "@/home/useHomeWorkSight";

import { type HomeSelection, useHomeSelection } from "@/selection/useHomeSelection";
import { useRenderCount } from "@/perf/perf";
import { useRecapToAnnounce } from "@/stats/hooks";
import { RecapCard } from "@/stats/RecapEntry";
import { openArmedAnchoredMenu } from "@/motion/menuRequest";
import { router } from "@/lib/timingRouter";

/** The first section sits a cell under the large title, not a section's gap. */
const FIRST_SECTION = { marginTop: CELL - SECTION_GAP } as const;

/** A new Recap's card sits a cell under the large title, a section's gap above the sections. */
const RECAP_CARD = { marginTop: CELL, paddingHorizontal: grid.margin } as const;

/** The debug-only link to the glass spike: a dev screen's, so it stays in English. */
const DEV_GLASS_LABEL = "Developer: glass spike";

function HomeRecap({ period }: { period: RecapPeriod | null }) {
  return period === null ? null : (
    <View style={RECAP_CARD}>
      <RecapCard period={period} />
    </View>
  );
}

/** A quiet line in Home's flow (no sections, nothing played yet). */
function HomeLine({ children, top }: { children: string; top: number }) {
  return (
    <Text
      variant="subheadline"
      tone="secondary"
      style={{ marginTop: top, paddingHorizontal: grid.margin }}
    >
      {children}
    </Text>
  );
}

/**
 * Home's empty state ([nothing]) when there is nothing to show (#2452): no
 * song, playlist, play, favourite or followed artist, with YT Music off.
 * Someone who only streams gets Home's sections ([children]). Its own
 * component, so the counts it follows re-render only it.
 */
function HomeOpening({ nothing, children }: { nothing: ReactNode; children: ReactNode }) {
  return useNothingToShow() ? nothing : children;
}

/** From Home's first render on, the app leaving saves what Home shows for the next cold start. */
startSavingHomeSnapshot();

export default function HomeScreen() {
  const { strings } = useLocalisation();
  const ytMusic = useYtMusicEnabled();
  useFocusEffect(
    useCallback(() => {
      openArmedAnchoredMenu("layout-home");
      openArmedAnchoredMenu("layout-tab-bar");
    }, []),
  );
  useRenderCount("HomeScreen");
  useRenderCost("HomeScreen");
  // Home's mixes and sections build only while Home is in sight (#1351).
  useHomeWorkSight();
  const [drawn, setDrawn] = useState(false);
  const newRecap = useRecapToAnnounce(drawn);
  // The waves flow on the first three opens on Home, to show the title opens something (#1998).
  const wavesFlow = useHomeTitleFlow();
  // The first frame draws Home's sections from memory or the cold-start snapshot (#1353);
  // the follow cards' and Recap's reads, Home's mixes and its lower sections wait until
  // its first content is drawn (#1487).
  return (
    <HomeFollowProvider reading={drawn}>
      <LargeTitleScreen
        anchorSections
        title={strings.home.title}
        waves
        wavesFlow={wavesFlow}
        // A tap opens Adjust recommendations, a long press Edit Home; its line holds the
        // Settings gear (#1932).
        titleLongPress={homeTitleLongPress(strings, ytMusic)}
        action={
          <IconButton
            icon={IconSettings}
            label={strings.settings.settings}
            onPress={() => router.push("/settings")}
          />
        }
        // Pulled down, it refreshes the Magic Queue and the mixes Home shows.
        refreshControl={<HomeRefreshControl />}
      >
        <HomeContent newRecap={newRecap} drawn={drawn} onDrawn={setDrawn} />
      </LargeTitleScreen>
    </HomeFollowProvider>
  );
}

function HomeContent({
  newRecap,
  drawn,
  onDrawn,
}: {
  newRecap: RecapPeriod | null;
  drawn: boolean;
  onDrawn: (drawn: true) => void;
}) {
  const { strings } = useLocalisation();
  useRenderCost("HomeContent");
  const home = useHomeScreenContent();
  const selection = useHomeSelection();
  const endSelection = selection.end;
  useFocusEffect(useCallback(() => () => endSelection(), [endSelection]));
  const { nothingPlayed, rankedFavorites, ready } = homeOpeningState(home);
  useScreenContent(ready);
  useHomeContentDrawn(ready, onDrawn);
  const arrangement = useHomeArrangement();
  return (
    <HomeDiscoverRowsProvider home={home}>
      <HomeOpening
        nothing={
          <View style={{ paddingHorizontal: grid.margin }}>
            <EmptyState
              icon={IconMusic}
              title={strings.home.emptyTitle}
              message={strings.home.emptyMessage}
            />
            {/* Discover's Artist mixes grow from YouTube Music's chart while the Library is empty. */}
            {homeItems(arrangement, {
              nothingPlayed,
              rankedFavorites,
              empty: true,
              mobile: true,
            }).map((item) =>
              typeof item === "string" ? null : HomeNativeSection &&
                item.section === "upcoming-shows" ? (
                <HomeNativeSection key={item.section} id={item.section} />
              ) : (
                <HomeSection
                  key={item.section}
                  id={item.section}
                  home={home}
                  selection={selection}
                />
              ),
            )}
          </View>
        }
      >
        <HomeRecap period={newRecap} />
        {/* Sections with nothing to show draw nothing, so whichever shows first is pulled up. */}
        {newRecap === null && <View style={FIRST_SECTION} />}
        <Added.Provider value={home.recentlyAdded}>
          <Recent.Provider value={home.recentlyPlayed}>
            <Most.Provider value={home.mostPlayed}>
              <Favorites.Provider value={home.favorites}>
                <HomeRows
                  arrangement={arrangement}
                  nothingPlayed={nothingPlayed}
                  rankedFavorites={nothingPlayed && rankedFavorites}
                  drawn={drawn}
                  selection={selection}
                />
              </Favorites.Provider>
            </Most.Provider>
          </Recent.Provider>
        </Added.Provider>
        {/* Temporary entry to the glass spike (#4), kept until its numbers confirm the technique. */}
        {__DEV__ && (
          <Link href="/dev/glass" asChild>
            <Pressable className="mt-12 self-center py-2">
              <Text variant="footnote" tone="secondary">
                {DEV_GLASS_LABEL}
              </Text>
            </Pressable>
          </Link>
        )}
      </HomeOpening>
    </HomeDiscoverRowsProvider>
  );
}

// Each list can arrive separately after a cold start. Its context reaches just that shelf,
// through the memoized staging pass. Other sections read their own queries.
type Lists = ReturnType<typeof useHomeScreenContent>;
const Added = createContext<Lists["recentlyAdded"]>(undefined);
const Recent = createContext<Lists["recentlyPlayed"]>(undefined);
const Most = createContext<Lists["mostPlayed"]>(undefined);
const Favorites = createContext<Lists["favorites"]>(undefined);
const NONE: Lists = {};

const HomeNativeSection =
  process.env.EXPO_PUBLIC_WAVE_PERF === "1" && process.env.EXPO_PUBLIC_WAVE_NATIVE_HOME === "1"
    ? (require("@/home/HomeNativeSection") as typeof import("@/home/HomeNativeSection"))
        .HomeNativeSection
    : null;

function StagedShelf({
  id,
  selection,
  followed,
}: {
  id: HomeSectionId;
  selection: HomeSelection;
  followed: boolean;
}) {
  let home = NONE;
  let overlap = 0;
  switch (id) {
    case "magic-queue": {
      const queue = use(MagicQueueContext);
      if (followed && queue && queue.shown.kind !== "hidden") overlap = QUEUE_OVERLAP;
      break;
    }
    case "recently-added": {
      const recentlyAdded = use(Added);
      if (recentlyAdded !== undefined) home = { recentlyAdded };
      break;
    }
    case "recently-played": {
      const recentlyPlayed = use(Recent);
      if (recentlyPlayed !== undefined) home = { recentlyPlayed };
      break;
    }
    case "most-played": {
      const mostPlayed = use(Most);
      const favorites = use(Favorites);
      home = { ...(mostPlayed && { mostPlayed }), ...(favorites && { favorites }) };
      break;
    }
    case "favorites": {
      const favorites = use(Favorites);
      if (favorites !== undefined) home = { favorites };
      break;
    }
  }
  // Share the next shelf's empty lead-in outside the measured box, so the
  // entire footer stays inside its parent's touch bounds. Keep the shelf a native
  // child so Android can anchor it as earlier shelves open and close.
  return (
    <View
      collapsable={false}
      pointerEvents="box-none"
      style={{ marginBottom: -overlap, paddingHorizontal: grid.margin }}
      onLayout={(event) => recordHomeHeight(id, event.nativeEvent.layout.height - overlap)}
    >
      {HomeNativeSection && id === "upcoming-shows" ? (
        <HomeNativeSection id={id} />
      ) : (
        <HomeSection id={id} home={home} selection={selection} />
      )}
    </View>
  );
}

const HomeRows = memo(function HomeRows({
  arrangement,
  nothingPlayed,
  rankedFavorites,
  drawn,
  selection,
}: {
  arrangement: ReturnType<typeof useHomeArrangement>;
  nothingPlayed: boolean;
  rankedFavorites: boolean;
  drawn: boolean;
  selection: HomeSelection;
}) {
  const { strings } = useLocalisation();
  const { fontScale, width, height } = useWindowDimensions();
  const statusBar = useSafeAreaInsets().top;
  const ytMusic = useYtMusicEnabled();
  const playlists = usePersonalPlaylistCount();
  // The first frame mounts the sections that start on screen; once they're drawn, each one
  // below takes a frame of its own, into room kept for it (#1380, #1487).
  // Keep the hint's slot in the staging plan when the first play arrives.
  const shown = homeItems(arrangement, { nothingPlayed: true, rankedFavorites });

  return (
    <StagedSections
      name="HomeSections"
      estimate={(index) => homeItemEstimate(shown[index]!, fontScale, width, ytMusic, playlists)}
      viewport={homeSectionsViewport(height, statusBar)}
      topDown
      waitFor={drawn}
    >
      {shown.map((item, index) =>
        item === "no-sections" ? (
          <HomeLine key={item} top={SECTION_GAP}>
            {strings.home.noSections}
          </HomeLine>
        ) : item === "play-hint" ? (
          <MotionSlot key={item}>
            {nothingPlayed && (
              <HomeLine top={index === 0 ? SECTION_GAP : CELL * 3}>
                {strings.home.playHint}
              </HomeLine>
            )}
          </MotionSlot>
        ) : (
          <StagedShelf
            key={item.section}
            id={item.section}
            selection={selection}
            followed={index + 1 < shown.length}
          />
        ),
      )}
    </StagedSections>
  );
});
