import {
  describeTabScreens,
  keepTabs,
  overlaidTab,
  sameKeptTabs,
  stackTransition,
  switchedTabs,
  TAB_PATH,
  tabScreensEffects,
  tabScreensLine,
  tabScreensOf,
  warmTab,
  type TabBar,
  type TabBarTab,
  type TabScreens,
} from "@wave/core";
import { NavigationProvider } from "expo-router/build/react-navigation/core/NavigationProvider";
import type { TabSlot } from "expo-router/ui";
import {
  memo,
  useEffect,
  useInsertionEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentProps,
  type ComponentType,
  type ReactNode,
} from "react";
import { StyleSheet, View } from "react-native";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import { Screen } from "react-native-screens";

import { measuredVerdict, usePhoneEffects } from "@/glass/phoneEffects";
import { RenderCost } from "@/lib/renderCost";
import { ScreenKey } from "@/lib/screenKey";
import { appLog } from "@/log/appLog";
import { timingCommitting } from "@/lib/timing";
import { router } from "@/lib/timingRouter";
import { PageGradientScope } from "@/pageGradient/PageGradient";
import { PERF_ENABLED, perfMark, registerPerfMeta } from "@/perf/perf";
import { useThemeColor } from "@/theme/useThemeColor";

import { childStateOf, HeldRootState, sameOptions } from "./navigationState";
import { sameRouteParams } from "./routeParams";
import { attachedOnUi, coveredOnUi, shownOnUi } from "./uiTabSwitch";

/**
 * How hidden tabs are kept (#304), fixed for the session by the phone's measured frame-time verdict
 * (`measuredVerdict`, #1357), never by the owner's Full glass (#1538): a weak phone with Full glass
 * on still freezes them, and the tab slide (#1551) stays off there too (#1653). Either way a
 * hidden tab is taken out of the window and hidden with `display: none`; its stores pause
 * (`useSightedStore`) and catch up once when it shows, and `TabContent` keeps the navigator's
 * renders out of it (#1534).
 *
 * - Verdict full, or none measured yet: not frozen (#1535: on the emulator, showing a frozen tab
 *   again cost each switch's first frame).
 * - Verdict simple: frozen (#1557: on the Xiaomi, an unfrozen Home's return took one UI frame of
 *   about 430 to 530 ms, frozen 150 to 180 ms). A new verdict changes this from the next start.
 *
 * A bundle built with `EXPO_PUBLIC_WAVE_TABS` (e.g. `keep-layout`, `attach`, `freeze`, `overlay`,
 * `home-overlay`, `retain=3`) picks another way, for the comparisons in
 * docs/performance/1535-tabs-mode.md and 1557-weak-hidden-tabs.md; installed releases always keep
 * the default (#1893). `perf/memoryGuards.test.ts` keeps both defaults.
 */
export const TAB_SCREENS = tabScreensOf(
  process.env.EXPO_PUBLIC_WAVE_TABS,
  tabScreensEffects(measuredVerdict()),
);

export const nativeTabs =
  TAB_SCREENS.uiSwitch &&
  process.env.EXPO_PUBLIC_WAVE_PERF === "1" &&
  process.env.EXPO_PUBLIC_WAVE_NATIVE_TABS === "1" &&
  (require("react-native") as typeof import("react-native")).Platform.OS === "android"
    ? (require("./NativeTabSurface") as typeof import("./NativeTabSurface"))
    : null;

let logged = false;

/** Logs how this session keeps hidden tabs, and what picked it, once per start. */
export const logTabScreens = (): void => {
  if (logged) return;
  logged = true;
  appLog(
    "info",
    "WaveTabs",
    tabScreensLine(TAB_SCREENS, measuredVerdict(), process.env.EXPO_PUBLIC_WAVE_TABS),
  );
};

registerPerfMeta("tabs", () => ({ screens: describeTabScreens(TAB_SCREENS) }), true);

/**
 * Every stack's screen options: no header, the theme's background, and a
 * screen under a push frozen (#1423), so a list or Home under a pushed album renders nothing
 * until it shows again. Hidden tabs aren't frozen since #1535; screens under a push still are,
 * since pops weren't measured there. `thaw-stacks` bundles leave them live.
 * A push and a pop follow the effects in use (`stackTransition`, #1608): full effects keep the
 * platform's slide; simple effects show the screen at once, as a tab does (#1551), and the
 * owner's Full glass brings the slide back.
 * `perf/memoryGuards.test.ts` keeps every stack on these.
 */
export const useStackScreenOptions = () => {
  const background = useThemeColor("background");
  const transition = stackTransition(usePhoneEffects());
  return useMemo(
    () => ({
      headerShown: false,
      contentStyle: { backgroundColor: background },
      freezeOnBlur: TAB_SCREENS.freezeStacks,
      ...transition,
    }),
    [background, transition],
  );
};

type RenderTab = NonNullable<ComponentProps<typeof TabSlot>["renderFn"]>;

const TAB_NAMES: ReadonlySet<string> = new Set(Object.keys(TAB_PATH));
const isTab = (name: string): name is TabBarTab => TAB_NAMES.has(name);

let warmed: readonly TabBarTab[] = [];
const warmedListeners = new Set<() => void>();
const subscribeWarmed = (listener: () => void) => {
  warmedListeners.add(listener);
  return () => warmedListeners.delete(listener);
};
const readWarmed = () => warmed;

/** The tabs built ahead of their first visit so far (`warmTabScreen`). */
export const warmedTabs = (): readonly TabBarTab[] => warmed;

/**
 * Builds [tab] hidden before its first visit, when it's on the bar and the kept tabs have room,
 * so its first tap shows a kept tab (#1438). Started in idle time (`afterFirstSettled`).
 * expo-router's tab navigator holds only visited tabs' routes, so the tab's route is preloaded
 * too (`router.prefetch`, applied in a transition); `renderTabScreens` then builds it hidden.
 */
export const warmTabScreen = (tab: TabBarTab): void => {
  if (nativeTabs || warmed.includes(tab)) return;
  warmed = [...warmed, tab];
  for (const listener of warmedListeners) listener();
  router.prefetch(TAB_PATH[tab]);
};

/**
 * The tabs kept mounted while hidden: the latest ones on the [bar], as many as
 * `TAB_SCREENS.retain`, and those warmed before a visit (`warmTabScreen`). A tab past that is
 * unmounted and built again on its next visit. The list keeps its identity while it holds the
 * same tabs (`sameKeptTabs`), so a switch between kept tabs doesn't draw the navigator for it.
 */
export function useKeptTabs(
  tab: TabBarTab | null,
  bar: TabBar,
  lifecycle = nativeTabs?.followTabLifetime,
): readonly TabBarTab[] {
  const warm = useSyncExternalStore(subscribeWarmed, readWarmed);
  const [state, setState] = useState<{
    kept: readonly TabBarTab[];
    shown: readonly TabBarTab[];
    warm: readonly TabBarTab[];
  }>({ kept: [], shown: [], warm: [] });
  const visits = useRef(state.kept);
  useLayoutEffect(() => {
    visits.current = state.kept;
  }, [state.kept]);
  useLayoutEffect(() => {
    if (!lifecycle) return;
    return lifecycle((kind) => {
      // Withdraw the old surface before React unmounts it. A tap during that
      // commit must go through the router, just like a first visit.
      const [current, hidden] = visits.current;
      if (!current || !hidden) return;
      if ((kind === "plays" || kind === "streamed") && hidden !== "index") return;
      attachedOnUi.set([current]);
      visits.current = [current];
      setState((previous) => ({ ...previous, kept: [current] }));
    });
  }, [lifecycle]);
  const limit = lifecycle ? Math.min(2, TAB_SCREENS.retain) : TAB_SCREENS.retain;
  let kept = keepTabs(state.kept, tab, bar, limit);
  // A warm request counts once: a warmed tab that later leaves isn't brought back.
  if (!lifecycle && warm !== state.warm)
    for (const next of warm)
      if (!state.warm.includes(next)) kept = warmTab(kept, next, bar, TAB_SCREENS.retain);
  const shown = sameKeptTabs(state.shown, kept);
  // Adjusting state while rendering: React renders again before committing.
  if (kept !== state.kept || shown !== state.shown || warm !== state.warm)
    setState({ kept, shown, warm });
  return shown;
}

const NONE: readonly TabBarTab[] = [];

/**
 * The [kept] tabs the UI thread switches under `ui-switch` (#1601): Home and the two latest
 * others (`switchedTabs`), [tab] being the latest. None under any other way. The list keeps its
 * identity while it holds the same tabs, so a switch among them draws nothing for it; the UI
 * thread learns it before the frame is drawn (`attachedOnUi`).
 */
export function useAttachedTabs(
  tab: TabBarTab | null,
  kept: readonly TabBarTab[],
  screens: TabScreens = TAB_SCREENS,
): readonly TabBarTab[] {
  const [state, setState] = useState<{
    latest: readonly TabBarTab[];
    attached: readonly TabBarTab[];
  }>({ latest: NONE, attached: NONE });
  if (!screens.uiSwitch) return NONE;
  // The kept tabs, the latest shown first; one kept but never shown (warmed) comes last.
  const shownFirst = keepTabs(state.latest, tab, kept, kept.length);
  const latest = [...shownFirst, ...kept.filter((each) => !shownFirst.includes(each))];
  const same =
    latest.length === state.latest.length && latest.every((each, i) => each === state.latest[i]);
  const attached = sameKeptTabs(state.attached, switchedTabs(screens, latest));
  // Adjusting state while rendering: React renders again before committing.
  if (!same || attached !== state.attached)
    setState({ latest: same ? state.latest : latest, attached });
  return attached;
}

/** Tells the UI thread which tabs it switches, before the frame showing them is drawn. */
export function useAttachedOnUi(attached: readonly TabBarTab[]): void {
  useLayoutEffect(() => {
    if (TAB_SCREENS.uiSwitch) attachedOnUi.set(attached);
  }, [attached]);
}

/**
 * A kept tab under `ui-switch` (#1601), in the window. An [attached] one is laid out, and its
 * opacity and touches follow the tab the UI thread shows (`shownOnUi`), so a tap on the bar shows
 * it in the next frame with no commit. One kept but not attached is out of sight
 * (`display: none`) until JS's commit [focused]s it, and steps aside while the UI thread shows an
 * attached one (`coveredOnUi`). Screen readers follow JS's commit.
 */
const NativeSurface = nativeTabs?.NativeTabSurface;

function UiSwitchedTab(props: {
  name: string;
  focused: boolean;
  attached: boolean;
  children: ReactNode;
}) {
  if (!NativeSurface) return <ControlTab {...props} />;
  return (
    <NativeSurface
      name={props.name}
      style={[styles.laidOut, !props.attached && !props.focused && styles.outOfSight]}
    >
      {props.children}
    </NativeSurface>
  );
}

function ControlTab({
  name,
  focused,
  attached,
  children,
}: {
  name: string;
  focused: boolean;
  attached: boolean;
  children: ReactNode;
}) {
  // No z-order from the UI thread: Fabric reorders siblings by removing and adding them again,
  // the re-attach this avoids. A tab not shown draws nothing (opacity 0) and takes no touch.
  const seen = useAnimatedStyle(() => {
    const shows = attached ? shownOnUi(name) : !coveredOnUi(name);
    const front = attached ? shows : focused && shows;
    return {
      opacity: shows ? 1 : 0,
      pointerEvents: shows ? ("auto" as const) : ("none" as const),
      // Android otherwise draws a later attached sibling over the tab this value shows. Elevation
      // changes drawing order without Fabric removing and reattaching the tab views.
      elevation: front ? 1 : 0,
    };
  });
  return (
    <Animated.View
      collapsable={false}
      style={[styles.laidOut, !attached && !focused && styles.outOfSight, seen]}
      importantForAccessibility={focused ? "auto" : "no-hide-descendants"}
      accessibilityElementsHidden={!focused}
    >
      {children}
    </Animated.View>
  );
}

/**
 * Perf builds: marks `tab.commit` when React has committed the tab showing,
 * with whether it was built for it (`first`) or kept (`warm`).
 */
function TabCommitMark({
  name,
  focused,
  children,
}: {
  name: string;
  focused: boolean;
  children: ReactNode;
}) {
  const mounted = useRef(false);
  useLayoutEffect(() => {
    if (focused) perfMark("tab.commit", `${name} ${mounted.current ? "warm" : "first"}`);
    mounted.current = true;
  }, [focused, name]);
  return children;
}

/**
 * Stamps the commit that shows the tab: a tap's first frame on screen is the first the UI thread
 * begins after it (#1569), which can come before the route's commit.
 */
function TabShown({ focused, children }: { focused: boolean; children: ReactNode }) {
  useInsertionEffect(() => {
    if (focused) timingCommitting();
  }, [focused]);
  return children;
}

type TabDescriptor = Parameters<RenderTab>[0];

type TabContentProps = {
  name: string;
  descriptor: TabDescriptor;
  childState: unknown;
};

const changedOptions = (previous: object, next: object): string[] => {
  const changes: string[] = [];
  for (const key of Object.keys(previous))
    if (!Object.hasOwn(next, key) || !Object.is(previous[key as never], next[key as never]))
      changes.push(`options.${key}`);
  for (const key of Object.keys(next))
    if (!Object.hasOwn(previous, key)) changes.push(`options.${key}`);
  return changes;
};

const changedTabContent = (previous: TabContentProps, next: TabContentProps): string[] => {
  const changes: string[] = [];
  if (previous.name !== next.name) changes.push("name");
  if (previous.childState !== next.childState) changes.push("nested route state");
  if (previous.descriptor.route !== next.descriptor.route) {
    const before = previous.descriptor.route;
    const after = next.descriptor.route;
    if (before.key !== after.key) changes.push("route.key");
    if (before.name !== after.name) changes.push("route.name");
    if (!sameRouteParams(before.params, after.params)) changes.push("route.params");
  }
  if (previous.descriptor.navigation !== next.descriptor.navigation) changes.push("navigation");
  if (!sameOptions(previous.descriptor.options, next.descriptor.options))
    changes.push(...changedOptions(previous.descriptor.options, next.descriptor.options));
  return changes;
};

/**
 * A kept tab's content, rendered again only when its route, nested state, navigation or
 * options changed (#1534). expo-router's `TabSlot` renders on every navigation and each
 * tab's `descriptor.render()` returns new elements, so without this a switch rendered every
 * kept tab whole: the tab left once more before its freeze lands (react-native-screens'
 * `DelayedFreeze`) and the tab shown as it unfroze. The tab's own state and stores still
 * render what changed in it, and its navigators see a switch's root state only when it renders
 * (`HeldRootState`). Its screen reads its key from here (`ScreenKey`, #1658), not from the
 * navigator's route, whose objects around it are new on every navigation.
 */
const TabContent = memo(
  function TabContent({ name, descriptor, childState }: TabContentProps) {
    const previous = useRef<TabContentProps | null>(null);
    const props = { name, descriptor, childState };
    // oxlint-disable-next-line react/refs -- the previous props are the render cause's input.
    const previousProps = previous.current;
    // oxlint-disable-next-line react/refs -- compare only against the previous render's props.
    const changes = previousProps === null ? [] : changedTabContent(previousProps, props);
    // oxlint-disable-next-line react/purity, react/refs -- keep the last props seen by this component render.
    previous.current = props;
    const cause = changes.length === 0 ? undefined : `changed ${changes.join(", ")}`;
    return (
      <HeldRootState>
        <ScreenKey value={descriptor.route.key}>
          <PageGradientScope>
            <RenderCost name={`tab:${name}`} cause={cause}>
              {descriptor.render()}
            </RenderCost>
          </PageGradientScope>
        </ScreenKey>
      </HeldRootState>
    );
  },
  (previous, next) => {
    return changedTabContent(previous, next).length === 0;
  },
);

// Resolve on the first Library visit, never on Home's launch.
function NativeLibrary() {
  const { LibrarySurface } = require("./LibrarySurface") as typeof import("./LibrarySurface");
  return <LibrarySurface />;
}

// Library is a leaf. Provide the router's focus, blur and re-tap events without
// mounting its SceneView or keeping a descriptor and nested navigator alive.
type LiveRoute = ComponentProps<typeof NavigationProvider>["route"];
const isLiveLibrary = (route: TabDescriptor["route"]): route is LiveRoute =>
  route.name === "library" && route.key !== undefined;

const LibrarySlot = memo(function LibrarySlot({
  route,
  navigation,
  Surface,
}: Pick<TabDescriptor, "navigation"> & { route: LiveRoute; Surface: ComponentType }) {
  return (
    <NavigationProvider route={route} navigation={navigation}>
      <ScreenKey value={route.key}>
        <PageGradientScope>
          <RenderCost name="tab:library">
            <Surface />
          </RenderCost>
        </PageGradientScope>
      </ScreenKey>
    </NavigationProvider>
  );
});

/**
 * Screen's DelayedFreeze wraps the native screen itself. A quick visit can end
 * before its thaw timer runs, leaving it frozen with activityState 2 over the
 * next tab. Commit the inactive state once before allowing it to freeze again.
 */
function FreezableTabScreen(props: ComponentProps<typeof Screen>) {
  const inactive = props.activityState === 0;
  const [ready, setReady] = useState(inactive);
  // Clear this on the visit itself, even if another tab opens before the timers run.
  if (!inactive && ready) setReady(false);
  useEffect(() => {
    if (!inactive || ready) return;
    let left = true;
    queueMicrotask(() => {
      if (left) setReady(true);
    });
    return () => {
      left = false;
    };
  }, [inactive, ready]);
  return <Screen {...props} shouldFreeze={inactive && ready} />;
}

/**
 * Renders the tab screens for `TabSlot` as expo-router's default does, with [screens]' choices
 * (`TAB_SCREENS`): a tab not [kept] isn't rendered while hidden (a kept one is, even before its
 * first visit), a weak phone's hidden tab freezes, and a comparison bundle's can keep its layout. Each tab has its page-top gradient's scope
 * (`PageGradientScope`), and its content renders only when its route or options change
 * (`TabContent`), so a switch renders neither the tab left nor the tab shown. Perf builds
 * mark each tab's commit and layout (`tab.commit`, `tab.layout`).
 */
export const renderTabScreens =
  (
    kept: readonly string[],
    screens: TabScreens = TAB_SCREENS,
    attached: readonly string[] = NONE,
    library: ComponentType | null = nativeTabs ? NativeLibrary : null,
  ): RenderTab =>
  (descriptor, { isFocused, loaded }) => {
    const name = descriptor.route.name;
    const { lazy = true } = descriptor.options;
    // A kept tab renders hidden even before its first visit: a warmed one (`warmTabScreen`).
    if (!isFocused && (isTab(name) ? !kept.includes(name) : lazy && !loaded)) return null;
    if (screens.uiSwitch) {
      const content =
        library && isLiveLibrary(descriptor.route) ? (
          <LibrarySlot
            route={descriptor.route}
            navigation={descriptor.navigation}
            Surface={library}
          />
        ) : (
          <TabContent
            name={name}
            descriptor={descriptor}
            childState={childStateOf(descriptor.route)}
          />
        );
      return (
        <TabShown key={descriptor.route.key} focused={isFocused}>
          <UiSwitchedTab name={name} focused={isFocused} attached={attached.includes(name)}>
            {PERF_ENABLED ? (
              <TabCommitMark name={name} focused={isFocused}>
                {content}
              </TabCommitMark>
            ) : (
              content
            )}
          </UiSwitchedTab>
        </TabShown>
      );
    }
    // Attached and laid out (`overlay`, #1566; Home alone under `home-overlay`, #1572), a hidden
    // tab stays in the window under the shown one, at opacity 0 (which the RenderThread skips),
    // out of touches and screen readers.
    const inWindow = isTab(name)
      ? overlaidTab(screens, name)
      : screens.keepLayout && !screens.detach;
    const overlaid = inWindow && !isFocused;
    const look =
      screens.keepLayout || inWindow
        ? [styles.laidOut, isFocused ? styles.front : styles.back]
        : [styles.screen, isFocused ? styles.focused : styles.unfocused];
    const hiding = {
      pointerEvents: overlaid ? "none" : "auto",
      importantForAccessibility: overlaid ? "no-hide-descendants" : "auto",
      accessibilityElementsHidden: overlaid,
    } as const;
    const tabContent = (
      <TabContent name={name} descriptor={descriptor} childState={childStateOf(descriptor.route)} />
    );
    // In the native container (the other tabs detach), a screen can't take touches' choice: an
    // overlaid Home is hidden by a view inside it, there whether it shows or not.
    const covered = inWindow && screens.detach;
    const TabScreen = screens.freeze && !inWindow ? FreezableTabScreen : Screen;
    const content = covered ? (
      <View style={[styles.cover, overlaid && styles.unseen]} collapsable={false} {...hiding}>
        {tabContent}
      </View>
    ) : (
      tabContent
    );
    return (
      <TabShown key={descriptor.route.key} focused={isFocused}>
        <TabScreen
          enabled={screens.detach}
          // Without `detach`, react-native-screens hides an inactive screen with `display: none`;
          // an overlaid one stays active, hidden only by its opacity. In the native container an
          // overlaid Home stays attached below the tab on top (1), so that tab stays the top one.
          activityState={isFocused ? 2 : overlaid ? (screens.detach ? 1 : 2) : 0}
          freezeOnBlur={screens.freeze && !inWindow}
          style={covered ? look : [look, overlaid && styles.unseen]}
          {...(covered ? {} : hiding)}
          onLayout={
            PERF_ENABLED
              ? () => {
                  if (isFocused) perfMark("tab.layout", name);
                }
              : undefined
          }
        >
          {PERF_ENABLED ? (
            <TabCommitMark name={name} focused={isFocused}>
              {content}
            </TabCommitMark>
          ) : (
            content
          )}
        </TabScreen>
      </TabShown>
    );
  };

const styles = StyleSheet.create({
  // expo-router's own (TabSlot's defaultTabsSlotRender).
  screen: { flex: 1, position: "relative", height: "100%" },
  focused: { zIndex: 1, display: "flex", flexShrink: 0, flexGrow: 1 },
  unfocused: { zIndex: -1, display: "none", flexShrink: 1, flexGrow: 0 },
  // Kept layout: every tab fills the slot, shown or not, so a switch lays nothing out.
  laidOut: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0 },
  front: { zIndex: 1 },
  back: { zIndex: -1 },
  unseen: { opacity: 0 },
  cover: { flex: 1 },
  // Under `ui-switch` (#1601): a kept tab neither attached nor shown.
  outOfSight: { display: "none" },
});
