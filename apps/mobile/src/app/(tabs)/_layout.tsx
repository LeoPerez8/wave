import { PerfProfiler, useRenderCost } from "@/lib/renderCost";
import { TAB_PATH, tabOfPath, type TabBar as TabBarTabs, type TabBarTab } from "@wave/core";
import { usePathname } from "expo-router";
import { router } from "@/lib/timingRouter";
import { TabList, TabSlot, TabTrigger, Tabs } from "expo-router/ui";
import {
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import { View } from "react-native";

import { BACKDROP, ChromeProvider } from "@/chrome/chrome";
import { TabBar } from "@/chrome/TabBar";
import { useTabEntry } from "@/chrome/tabEntry";
import {
  nativeTabs,
  renderTabScreens,
  TAB_SCREENS,
  useAttachedOnUi,
  useAttachedTabs,
  useKeptTabs,
} from "@/chrome/tabScreens";
import { useTabSwitches } from "@/chrome/tabSwitches";
import { followTabForHomeTitleHint } from "@/home/homeTitleHint";
import { endFlightsHome } from "@/motion/flight";
import { openNowPlaying } from "@/nowPlaying/sheet";
import { useRenderCount } from "@/perf/perf";
import { MiniPlayer } from "@/playback/MiniPlayer";
import { SelectionLayer } from "@/selection/SelectionLayer";
import { useTabBar } from "@/settings/tabBar";
import { useThemeColor } from "@/theme/useThemeColor";
import { UpdatePill } from "@/updates/UpdatePill";

/** Every tab the bar can hold; the bar shows those the owner picked. */
const TABS = Object.entries(TAB_PATH) as [TabBarTab, (typeof TAB_PATH)[TabBarTab]][];

/**
 * The tabs the owner arranged (Home, then any of Library, the Library's
 * sections and Search) under the floating glass chrome. The screens sit in
 * the backdrop the glass shows through; the tab bar and mini player float
 * over it as siblings, so the glass never has to draw itself. A tapped tab
 * shows at once (`useTabEntry`); the chrome stays put. Rapid taps settle on the last tab tapped (`useTabSwitches`). Visited tabs
 * stay mounted while hidden, the latest ones on the bar (`useKeptTabs`), so
 * coming back finds their nested route and scroll position as they were.
 *
 * Memoized, and the route is followed by `FollowTab` below it: expo-router
 * renders a layout's route on every navigation, so a tab switch would render
 * the layout and everything it hands its children. The layout renders only
 * when the kept tabs or the bar change (#1486).
 */
export default memo(function TabsLayout() {
  useRenderCount("TabsLayout");
  useRenderCost("TabsLayout");
  const bar = useTabBar();
  const enter = useTabEntry();
  const switches = useTabSwitches(enter, TAB_SCREENS.uiSwitch, !!nativeTabs);
  const [kept, setKept] = useState<readonly TabBarTab[]>(NONE_KEPT);
  const [attached, setAttached] = useState<readonly TabBarTab[]>(NONE_KEPT);
  return (
    <>
      <FollowTab bar={bar} shown={switches.shown} onKept={setKept} onAttached={setAttached} />
      <TabsShown kept={kept} attached={attached} onTabTap={switches.tap} />
    </>
  );
});

const NONE_KEPT: readonly TabBarTab[] = [];

/**
 * Follows the route for the tabs layout and renders nothing, so a tab switch renders only it:
 * tells the tab switches which tab shows, hands the layout the kept tabs and those the UI thread
 * switches (`ui-switch`, #1601) when they change, and sends a tab taken off the bar to Home.
 */
function FollowTab({
  bar,
  shown,
  onKept,
  onAttached,
}: {
  bar: TabBarTabs;
  shown: (tab: TabBarTab | null) => void;
  onKept: (kept: readonly TabBarTab[]) => void;
  onAttached: (attached: readonly TabBarTab[]) => void;
}): null {
  const tab = tabOfPath(usePathname());
  const kept = useKeptTabs(tab, bar);
  const attached = useAttachedTabs(tab, kept);
  const last = useRef({ tab, bar });
  useLayoutEffect(() => {
    // A page over the tabs has none, and the list it closes onto is where its cover flies.
    if (tab !== null && last.current.tab !== null && last.current.tab !== tab) endFlightsHome();
    shown(tab);
    // Home shown first, or again after the background, is an open on Home (#1998).
    followTabForHomeTitleHint(tab);
  }, [tab, shown]);
  // Before the frame is drawn, so a tab kept for the first time is never shown unkept.
  useLayoutEffect(() => {
    onKept(kept);
  }, [kept, onKept]);
  useLayoutEffect(() => {
    onAttached(attached);
  }, [attached, onAttached]);
  // The tab showing was taken off the bar, now or while a page covered it: Home, which can't go,
  // takes over. One opened while it's off the bar (Search, from Wave's icon or a song not found)
  // stays.
  useEffect(() => {
    if (tab === null) return;
    const before = last.current;
    last.current = { tab, bar };
    if (before.tab === tab && before.bar.includes(tab) && !bar.includes(tab))
      router.navigate(TAB_PATH.index);
  }, [tab, bar]);
  return null;
}

/**
 * Declares every tab to the navigator, which reads the triggers from its children's elements, and
 * draws none: a trigger drawn follows the navigation, so all of them rendered on every push (#3358).
 */
const DeclaredTabs = (_: { children: ReactNode }): null => null;

type TabsShownProps = {
  /** The tabs kept mounted (`useKeptTabs`). */
  kept: readonly TabBarTab[];
  /** The kept tabs the UI thread switches (`useAttachedTabs`). */
  attached: readonly TabBarTab[];
  onTabTap: ComponentProps<typeof TabBar>["onTabTap"];
};

/**
 * The tab navigator and its chrome. Memoized: the layout renders again for the
 * bar or a newly kept tab, and those change nothing here unless the kept tabs
 * did (#1439). The navigator's route reads are remembered at the root
 * (`useRememberedPathReads`, #1486, #1606).
 */
const TabsShown = memo(function TabsShown({ kept, attached, onTabTap }: TabsShownProps) {
  useRenderCount("TabsShown");
  const background = useThemeColor("background");
  const renderTabs = useMemo(() => renderTabScreens(kept, TAB_SCREENS, attached), [kept, attached]);
  useAttachedOnUi(attached);
  return (
    <ChromeProvider tabBar>
      <Tabs style={{ flex: 1, backgroundColor: background }}>
        <View nativeID={BACKDROP.tabs} collapsable={false} className="flex-1">
          <TabSlot detachInactiveScreens={TAB_SCREENS.detach} renderFn={renderTabs} />
        </View>
        {/* The visible triggers, those on the bar, live in TabBar. */}
        <TabList asChild>
          <DeclaredTabs>
            {TABS.map(([name, href]) => (
              <TabTrigger key={name} name={name} href={href} />
            ))}
          </DeclaredTabs>
        </TabList>
        {/* A list selecting swaps the mini player and tab bar for its selection bar. */}
        <SelectionLayer backdropId={BACKDROP.tabs}>
          <UpdatePill />
          <PerfProfiler id="MiniPlayer">
            <MiniPlayer backdropId={BACKDROP.tabs} onOpen={openNowPlaying} />
          </PerfProfiler>
          <PerfProfiler id="TabBar">
            <TabBar onTabTap={onTabTap} />
          </PerfProfiler>
        </SelectionLayer>
      </Tabs>
    </ChromeProvider>
  );
});
