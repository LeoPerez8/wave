import { useRenderCost } from "@/lib/renderCost";
import { HomeFollowProvider } from "@/home/useHomeFollow";
import { useLocalisation } from "@/localisation/localisation";
import { useScreenContent } from "@/lib/screenTiming";
import IconMusic from "@tabler/icons-react-native/IconMusic";
import IconDots from "@tabler/icons-react-native/IconDots";
import { homeItems, type RecapPeriod } from "@wave/core";
import { Link, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, View, useWindowDimensions } from "react-native";

import { CELL } from "@/catalog/grid";
import { EmptyState } from "@/components/EmptyState";
import { IconButton } from "@/components/IconButton";
import { LargeTitleScreen } from "@/components/LargeTitleScreen";
import { StagedSections } from "@/components/StagedSections";
import { Text } from "@/components/Text";
import { useHomeArrangement, homeTitleLongPress, openHomeMenu } from "@/home/homeArrangement";
import { HomeIndex } from "@/home/HomeIndex";
import { HomeSection } from "@/home/HomeSection";
import { useHomeScreenContent } from "@/home/homeContent";
import { homeItemEstimate, homeOpeningState, SECTION_GAP } from "@/home/homeOpening";
import { useHomeContentDrawn } from "@/home/homeContentDrawn";
import { useYtMusicEnabled } from "@/settings/ytMusic";
import { startSavingHomeSnapshot } from "@/home/homeSnapshot";
import { useHomeWorkSight } from "@/home/useHomeWorkSight";
import { useHomeSelection } from "@/selection/useHomeSelection";
import { useRenderCount } from "@/perf/perf";
import { useRecapToAnnounce } from "@/stats/hooks";
import { RecapCard } from "@/stats/StatsViews";
import { openArmedAnchoredMenu } from "@/motion/menuRequest";

/** The first section sits a cell under the large title, not a section's gap. */
const FIRST_SECTION = { marginTop: CELL - SECTION_GAP } as const;

/** A new Recap's card sits a cell under the large title, a section's gap above the sections. */
const RECAP_CARD = { marginTop: CELL } as const;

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
    <Text variant="subheadline" tone="secondary" style={{ marginTop: top }}>
      {children}
    </Text>
  );
}

/** From Home's first render on, the app leaving saves what Home shows for the next cold start. */
startSavingHomeSnapshot();

export default function HomeScreen() {
  const { strings } = useLocalisation();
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
  // The first frame draws Home's sections from memory or the cold-start snapshot (#1353);
  // the follow cards' and Recap's reads, Home's mixes and its lower sections wait until
  // its first content is drawn (#1487).
  return (
    <HomeFollowProvider reading={drawn}>
      <LargeTitleScreen
        title={strings.home.title}
        waves
        titleLongPress={homeTitleLongPress(strings)}
        action={
          // Home's menu, the same one the title's long press opens, anchored on the ⋯ (#1696).
          <IconButton
            icon={IconDots}
            label={strings.home.options}
            opensMenu
            onPress={() => openHomeMenu(strings)}
          />
        }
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
  const { empty, nothingPlayed, ready } = homeOpeningState(home);
  useScreenContent(ready);
  useHomeContentDrawn(ready, onDrawn);
  const arrangement = useHomeArrangement();
  const { fontScale, width } = useWindowDimensions();
  const ytMusic = useYtMusicEnabled();
  // The first frame mounts the sections that start on screen; once they're drawn, each one
  // below takes a frame of its own, into room kept for it (#1380, #1487).
  const shown = homeItems(arrangement, { nothingPlayed });

  return (
    <>
      {empty && (
        <>
          <EmptyState
            icon={IconMusic}
            title={strings.home.emptyTitle}
            message={strings.home.emptyMessage}
          />
          {/* Discover's Artist mixes grow from YouTube Music's chart while the Library is empty. */}
          {homeItems(arrangement, { nothingPlayed, empty }).map((item) =>
            typeof item === "string" ? null : "index" in item ? (
              <HomeIndex key={item.index.join()} ids={item.index} home={home} />
            ) : (
              <HomeSection key={item.section} id={item.section} home={home} selection={selection} />
            ),
          )}
        </>
      )}
      {!empty && (
        <>
          <HomeRecap period={newRecap} />
          {/* Sections with nothing to show draw nothing, so whichever shows first is pulled up. */}
          <View style={newRecap === null ? FIRST_SECTION : undefined}>
            <StagedSections
              name="HomeSections"
              estimate={(index) => homeItemEstimate(shown[index]!, fontScale, width, ytMusic)}
              topDown
              waitFor={drawn}
            >
              {shown.map((item, index) =>
                item === "no-sections" ? (
                  <HomeLine key={item} top={SECTION_GAP}>
                    {strings.home.noSections}
                  </HomeLine>
                ) : item === "play-hint" ? (
                  <HomeLine key={item} top={index === 0 ? SECTION_GAP : CELL * 3}>
                    {strings.home.playHint}
                  </HomeLine>
                ) : "index" in item ? (
                  <HomeIndex key={item.index.join()} ids={item.index} home={home} />
                ) : (
                  <HomeSection
                    key={item.section}
                    id={item.section}
                    home={home}
                    selection={selection}
                  />
                ),
              )}
            </StagedSections>
          </View>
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
        </>
      )}
    </>
  );
}
