import { useRenderCost } from "@/lib/renderCost";
import { HomeFollowProvider, useOpeningTickets } from "@/home/useHomeFollow";
import { fingerDown } from "@/lib/backgroundWork";
import { createStageHold, type StageHold } from "@/lib/stageHold";
import { useLocalisation } from "@/localisation/localisation";
import { useScreenContent } from "@/lib/screenTiming";
import IconMusic from "@tabler/icons-react-native/IconMusic";
import IconSettings from "@tabler/icons-react-native/IconSettings";
import { homeItems, type HomeSectionId, type RecapPeriod } from "@wave/core";
import { Link, useFocusEffect } from "expo-router";
import { createContext, memo, use, useCallback, useState, type ReactNode } from "react";
import { Pressable, View, useWindowDimensions } from "react-native";
import Animated from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { enterContent, leaveContent, MotionSlot } from "@/motion/MotionSlot";
import { useReducedMotion } from "@/motion/motionDuration";
import { useArrival } from "@/motion/useArrival";
import { CELL, grid } from "@/catalog/grid";
import { EmptyState } from "@/components/EmptyState";
import { IconButton } from "@/components/IconButton";
import { LargeTitleScreen } from "@/components/LargeTitleScreen";
import { homeTitleSlop } from "@/components/titleMenu";
import { StagedSections } from "@/components/StagedSections";
import { Text } from "@/components/Text";
import { useHomeArrangement, homeTitleLongPress } from "@/home/homeArrangement";
import { useHomeTitleFlow } from "@/home/homeTitleHint";
import { HomeDiscoverRowsProvider, HomeSection } from "@/home/HomeSection";
import { HomeRefreshControl } from "@/home/HomeRefreshControl";
import { useHomeScreenContent } from "@/home/homeContent";
import {
  homeItemEstimate,
  homeOpeningState,
  homeSectionsViewport,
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
import { HomeRecap } from "@/home/HomeRecap";
import { openArmedAnchoredMenu } from "@/motion/menuRequest";
import { router } from "@/lib/timingRouter";

/** The debug-only link to the glass spike: a dev screen's, so it stays in English. */
const DEV_GLASS_LABEL = "Developer: glass spike";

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
 * Someone who only streams gets Home's sections ([children]). It fades over the sections that take
 * its place: they keep their own native views, which Android holds the scroll by. Its own
 * component, so the counts it follows re-render only it.
 */
function HomeOpening({ nothing, children }: { nothing: ReactNode; children: ReactNode }) {
  const empty = useNothingToShow();
  const arrived = useArrival("empty", empty);
  const reduced = useReducedMotion();
  return (
    <>
      {empty && (
        <Animated.View
          entering={arrived && !reduced ? enterContent : undefined}
          exiting={reduced ? undefined : leaveContent}
        >
          {nothing}
        </Animated.View>
      )}
      {!empty && children}
    </>
  );
}

/** From Home's first render on, the app leaving saves what Home shows for the next cold start. */
startSavingHomeSnapshot();

/** Home's lower sections give way to a finger on Wave and to Home's own scroll (#3443). */
const homeStageHold = () =>
  createStageHold({
    finger: fingerDown,
    now: () => performance.now(),
    schedule: (ms, run) => setTimeout(run, ms),
  });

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
  const [hold] = useState(homeStageHold);
  const newRecap = useRecapToAnnounce();
  // The waves flow on the first three opens on Home, to show the title opens something (#1998).
  const wavesFlow = useHomeTitleFlow();
  // The first frame draws Home's sections from memory or the cold-start snapshot (#1353);
  // the follow cards' reads, Home's mixes and its lower sections wait until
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
            hitSlop={homeTitleSlop(grid.margin).gear}
            onPress={() => router.push("/settings")}
          />
        }
        // Pulled down, it refreshes the Magic Queue and the mixes Home shows.
        refreshControl={<HomeRefreshControl />}
        onScroll={hold.onScroll}
      >
        <HomeContent newRecap={newRecap} drawn={drawn} onDrawn={setDrawn} hold={hold} />
      </LargeTitleScreen>
    </HomeFollowProvider>
  );
}

function HomeContent({
  newRecap,
  drawn,
  onDrawn,
  hold,
}: {
  newRecap: RecapPeriod | null;
  drawn: boolean;
  onDrawn: (drawn: true) => void;
  hold: StageHold;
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
              typeof item === "string" ? null : (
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
        <Added.Provider value={home.recentlyAdded}>
          <Recent.Provider value={home.recentlyPlayed}>
            <Most.Provider value={home.mostPlayed}>
              <Favorites.Provider value={home.favorites}>
                <HomeRows
                  arrangement={arrangement}
                  nothingPlayed={nothingPlayed}
                  rankedFavorites={nothingPlayed && rankedFavorites}
                  drawn={drawn}
                  hold={hold}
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

function StagedShelf({ id, selection }: { id: HomeSectionId; selection: HomeSelection }) {
  let home = NONE;
  switch (id) {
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
  // Keep the shelf a native child so Android can anchor it as earlier shelves open and close.
  return (
    <View collapsable={false} pointerEvents="box-none" style={{ paddingHorizontal: grid.margin }}>
      <HomeSection id={id} home={home} selection={selection} />
    </View>
  );
}

const HomeRows = memo(function HomeRows({
  arrangement,
  nothingPlayed,
  rankedFavorites,
  drawn,
  hold,
  selection,
}: {
  arrangement: ReturnType<typeof useHomeArrangement>;
  nothingPlayed: boolean;
  rankedFavorites: boolean;
  drawn: boolean;
  hold: StageHold;
  selection: HomeSelection;
}) {
  const { strings } = useLocalisation();
  const { fontScale, width, height } = useWindowDimensions();
  const statusBar = useSafeAreaInsets().top;
  const ytMusic = useYtMusicEnabled();
  const playlists = usePersonalPlaylistCount();
  const tickets = useOpeningTickets();
  // The first frame mounts the sections that start on screen; once they're drawn, each one
  // below takes a frame of its own, into room kept for it (#1380, #1487).
  // Keep the hint's slot in the staging plan when the first play arrives.
  const shown = homeItems(arrangement, { nothingPlayed: true, rankedFavorites });

  return (
    <StagedSections
      name="HomeSections"
      estimate={(index) =>
        homeItemEstimate(shown[index]!, fontScale, width, ytMusic, playlists, tickets)
      }
      viewport={homeSectionsViewport(height, statusBar)}
      topDown
      waitFor={drawn}
      hold={hold}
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
          <StagedShelf key={item.section} id={item.section} selection={selection} />
        ),
      )}
    </StagedSections>
  );
});
