import { useRenderCost } from "@/lib/renderCost";
import { fullRadius, ICON, searchBar, type TabBarTab } from "@wave/core";
import { useTabTrigger } from "expo-router/ui";
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  type ReactNode,
  type RefObject,
} from "react";
import { StyleSheet, View, type GestureResponderEvent } from "react-native";
import {
  GestureDetector,
  GestureStateManager,
  useManualGesture,
} from "react-native-gesture-handler";
import Animated, { useAnimatedStyle, useSharedValue } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";

import { ChangedDot } from "@/catalog/cards/CardParts";
import { CELL, grid } from "@/catalog/grid";
import { useInvitesWaiting } from "@/collaboration/invites";
import { Text } from "@/components/Text";
import { Glass } from "@/glass/Glass";
import { router } from "@/lib/timingRouter";
import { useLocalisation } from "@/localisation/localisation";
import { Press } from "@/motion/Press";
import { useRenderCount } from "@/perf/perf";
import { requestSearchFocus } from "@/search/focusRequest";
import { SearchBarRow } from "@/search/SearchBarRow";
import { useLongPressDelayMs } from "@/settings/longPressDelay";
import { useTabBar } from "@/settings/tabBar";
import { useThemeColor } from "@/theme/useThemeColor";

import { BACKDROP, chrome, SEARCH_OVER_SELECTION } from "./chrome";
import { OnFloatingChrome } from "./onFloatingChrome";
import { useSearchShape } from "./searchShape";
import { useSearchShown } from "./searchShown";
import { openTabBarCard } from "./TabBarCard";
import { openTabBarEditor } from "./TabBarEditor";
import { TAB_SCREENS } from "./tabScreens";
import { tabLook } from "./tabs";
import type { TabTap, TappedTrigger } from "./tabSwitches";
import {
  committedTab,
  firstReportOfTap,
  followUiTabSwitch,
  heardUiTap,
  seenTab,
  seeTabOnUi,
  uiSwitching,
  uiSwitchingNow,
  uiTabDrawn,
  uiTapsAhead,
} from "./uiTabSwitch";

/** The bar's worklet switches kept tabs on the UI thread this session (`ui-switch`, #1601). */
const UI_SWITCH = TAB_SCREENS.uiSwitch;

type TabProps = {
  name: TabBarTab;
  /** Show the label under the icon (the Search pill is icon-only). */
  showLabel?: boolean;
  /**
   * Gets every tap on this tab; it decides whether to switch, or re-tap the
   * tab on screen (`useTabSwitches`).
   */
  onSwitch: TabTap;
  /** Runs on every tap, the current tab included. */
  onTap?: () => void;
  /** The round pill leading back from Search (#1936): a button read "Back to <tab>". */
  back?: boolean;
};

/** The trigger a tab taps with, as its latest render had it. */
type TriggerNow = {
  readonly switchTab: TappedTrigger["switchTab"];
  readonly onPress: ((event: GestureResponderEvent) => void) | undefined;
};

/**
 * One tab inside a pill. expo-router's trigger reads the navigation state, so
 * every tab renders on every navigation; it draws again (`TabFace`) only when
 * it gains or loses focus, and taps with its trigger as it is now (#1439).
 */
function Tab({ name, showLabel = true, onSwitch, onTap, back = false }: TabProps) {
  const { triggerProps, switchTab } = useTabTrigger({ name });
  const trigger = useRef<TriggerNow>({ switchTab, onPress: triggerProps.onPress });
  useLayoutEffect(() => {
    trigger.current = { switchTab, onPress: triggerProps.onPress };
  });
  return (
    <TabFace
      name={name}
      showLabel={showLabel}
      focused={triggerProps.isFocused}
      onSwitch={onSwitch}
      onTap={onTap}
      back={back}
      trigger={trigger}
    />
  );
}

type TabFaceProps = Required<Pick<TabProps, "showLabel" | "back">> &
  Omit<TabProps, "showLabel" | "back"> & {
    focused: boolean;
    trigger: RefObject<TriggerNow>;
  };

/**
 * A tab as drawn: teal when it's the current tab, graphite otherwise. A long
 * press opens the tab card (Settings, Version History, Edit tab bar; #1800); Settings › Layout's
 * request still opens the bar's editor here.
 *
 * Under `ui-switch` (#1601) both faces are drawn, stacked, and their opacity follows the tab the
 * UI thread shows (`seenTab`), so the highlight moves in the frame after the lift; a tap the
 * bar's worklet hears (`UiTap`) shows a kept tab from there too and is handed to JS, which
 * switches as before. Screen readers hear `selected` from JS's commit.
 */
const TabFace = memo(function TabFace({
  name,
  showLabel,
  focused,
  onSwitch,
  onTap,
  back,
  trigger,
}: TabFaceProps) {
  const accent = useThemeColor("accent");
  const secondary = useThemeColor("secondary");
  const { strings } = useLocalisation();
  const { label, icon: Icon } = tabLook(name, strings);
  const color = focused ? accent : secondary;
  // The Library tab and the Playlists tab show the dot while an invite waits.
  const dotted = useInvitesWaiting(name === "library" || name === "playlists");
  const face = (tint: string) => (
    <>
      <View>
        <Icon size={ICON.button.size} color={tint} strokeWidth={ICON.button.stroke} />
        {dotted && (
          <View pointerEvents="none" style={faces.dot}>
            <ChangedDot />
          </View>
        )}
      </View>
      {showLabel && (
        <Text numberOfLines={1} variant="caption" tone="none" style={{ color: tint }}>
          {label}
        </Text>
      )}
    </>
  );
  const press = (
    <Press
      accessibilityRole={back ? "button" : "tab"}
      accessibilityLabel={
        back
          ? strings.tabBar.backTo(label)
          : dotted
            ? `${label}, ${strings.collaboration.waiting}`
            : label
      }
      accessibilityHint={strings.tabBar.editHint}
      accessibilityState={back ? undefined : { selected: focused }}
      accessibilityActions={[
        { name: "versionHistory", label: strings.settings.pages.versionHistory },
        { name: "editTabBar", label: strings.tabBar.edit },
      ]}
      menuRequestId="layout-tab-bar"
      onMenuRequest={openTabBarEditor}
      onAccessibilityAction={({ nativeEvent: { actionName } }) => {
        if (actionName === "versionHistory") router.push("/settings/version-history");
        if (actionName === "editTabBar") openTabBarEditor();
      }}
      onPress={(event) => {
        onTap?.();
        // The bar's worklet may have handed this tap to JS already.
        if (UI_SWITCH && !firstReportOfTap(name, "press")) return;
        const now = trigger.current;
        onSwitch(
          name,
          { switchTab: now.switchTab, press: () => now.onPress?.(event) },
          UI_SWITCH && uiSwitchingNow() && uiTapsAhead(),
        );
      }}
      onLongPress={openTabBarCard}
      haptic="selection"
      depth={0.1}
      className="flex-1 items-center justify-center"
      style={{ gap: 2 }}
    >
      {UI_SWITCH ? <BothFaces name={name} lit={face(accent)} dim={face(secondary)} /> : face(color)}
    </Press>
  );
  return UI_SWITCH ? (
    <UiTap name={name} onSwitch={onSwitch} trigger={trigger}>
      {press}
    </UiTap>
  ) : (
    press
  );
});

/** A tab's accent and graphite faces, stacked; the one drawn follows the tab the UI thread shows. */
function BothFaces({ name, lit, dim }: { name: string; lit: ReactNode; dim: ReactNode }) {
  const litStyle = useAnimatedStyle(() => ({ opacity: seenTab.get() === name ? 1 : 0 }));
  const dimStyle = useAnimatedStyle(() => ({ opacity: seenTab.get() === name ? 0 : 1 }));
  return (
    <>
      <Animated.View style={[faces.face, litStyle]}>{lit}</Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill, faces.face, dimStyle]}>{dim}</Animated.View>
    </>
  );
}

const faces = StyleSheet.create({
  face: { alignItems: "center", justifyContent: "center", gap: 2 },
  /** The invite dot, on the icon's top-right corner. */
  dot: { position: "absolute", top: -CELL / 4, right: -CELL / 2 },
});

/**
 * The bar's worklet for a tab (#1601): a tap (a lift inside the tab, before the long-press delay)
 * shows the tab on the UI thread (`seeTabOnUi`) and hands the tap to JS. It never activates, so
 * the tab's Pressable still presses (haptics, the long press, a screen reader's tap), and the two
 * reports are taken as one (`firstReportOfTap`). With a screen reader on it does nothing.
 */
function UiTap({
  name,
  onSwitch,
  trigger,
  children,
}: {
  name: TabBarTab;
  onSwitch: TabTap;
  trigger: RefObject<TriggerNow>;
  children: ReactNode;
}) {
  const delay = useLongPressDelayMs();
  const downAt = useSharedValue(-1);
  const handOver = useCallback(() => {
    heardUiTap();
    if (!firstReportOfTap(name, "ui")) return;
    const now = trigger.current;
    // expo-router's trigger takes no event on a native platform.
    onSwitch(
      name,
      { switchTab: now.switchTab, press: () => now.onPress?.(undefined as never) },
      true,
    );
  }, [name, onSwitch, trigger]);
  const gesture = useManualGesture({
    shouldCancelWhenOutside: true,
    onTouchesDown: (event) => {
      "worklet";
      downAt.set(event.numberOfTouches === 1 ? Date.now() : -1);
    },
    onTouchesUp: (event) => {
      "worklet";
      GestureStateManager.fail(event.handlerTag);
      const at = downAt.get();
      downAt.set(-1);
      if (at < 0 || event.numberOfTouches > 0 || !uiSwitching.get()) return;
      if (Date.now() - at >= delay) return;
      const attached = seeTabOnUi(name);
      scheduleOnRN(handOver);
      // The frame that draws the switch: the step's first frame counts from it (#1600).
      if (attached && committedTab.get() !== name)
        requestAnimationFrame((frameAt: number) => scheduleOnRN(uiTabDrawn, name, frameAt));
    },
    onTouchesCancel: (event) => {
      "worklet";
      downAt.set(-1);
      GestureStateManager.fail(event.handlerTag);
    },
  });
  return <GestureDetector gesture={gesture}>{children}</GestureDetector>;
}

const CORNER = fullRadius(chrome.tabBar);

/**
 * The floating glass tab bar the owner arranges: Home and the tabs after it
 * share one pill, and Search, when it's on, sits beside it in a pill of its
 * own. Tapping Search brings the keyboard up; a long press on any tab opens
 * the bar's editor. While Search shows, the bar takes Search's shape
 * (`SearchBarRow`, #1936): a round pill leading back, then Search's field, the pills changing
 * width over 140 ms (`useSearchShape`, #1947). Memoized: the tabs layout renders on navigation, and the
 * bar needn't (its tabs follow the focused one themselves; pass a stable `onTabTap`).
 * Every tap goes to `onTabTap`, which switches or re-taps (`useTabSwitches`).
 * While a list is [selecting] the selection bar takes the row: the bar steps
 * aside, but on Search the field and filter pills stay, over the selection
 * bar, the same field throughout, so its text and keyboard stay too.
 */
export const TabBar = memo(function TabBar({
  onTabTap,
  selecting = false,
}: {
  onTabTap: TabTap;
  selecting?: boolean;
}) {
  useRenderCount("TabBar");
  useRenderCost("TabBar");
  useEffect(() => followUiTabSwitch(UI_SWITCH), []);
  const insets = useSafeAreaInsets();
  const bar = useTabBar();
  const search = useSearchShown();
  const withSearch = bar.includes("search");
  const onSearch = search.shown && withSearch;
  // The two pills' widths, changing over 140 ms over the screen already shown (#1947).
  const shape = useSearchShape(onSearch);
  // On Search, Search's pill has become its field, and the tabs pill a round one leading back.
  if (onSearch) {
    // Only the round pill's tab is read here; the mini player reads the rest (MiniPlayer).
    const { back } = searchBar({ bar, before: search.before, keyboard: false, loaded: false });
    return (
      <OnFloatingChrome value>
        <SearchBarRow
          backdropId={BACKDROP.tabs}
          corner={CORNER}
          backStyle={shape.tabs}
          fieldStyle={shape.search}
          back={
            selecting ? undefined : (
              <Tab key={back} name={back} showLabel={false} onSwitch={onTabTap} back />
            )
          }
          lift={selecting ? SEARCH_OVER_SELECTION : 0}
        />
      </OnFloatingChrome>
    );
  }
  if (selecting) return null;
  return (
    <OnFloatingChrome value>
      <View
        accessibilityRole="tablist"
        pointerEvents="box-none"
        className="absolute left-0 right-0 flex-row"
        style={{
          bottom: insets.bottom + chrome.gap,
          height: chrome.tabBar,
          gap: chrome.gap,
          paddingHorizontal: grid.margin,
        }}
      >
        <Animated.View
          className={withSearch ? "flex-row overflow-hidden" : "flex-1 flex-row"}
          style={withSearch ? shape.tabs : undefined}
        >
          <Glass backdropId={BACKDROP.tabs} cornerRadius={CORNER} />
          {bar.map((tab) =>
            tab === "search" ? null : <Tab key={tab} name={tab} onSwitch={onTabTap} />,
          )}
        </Animated.View>
        {withSearch && (
          <Animated.View className="flex-row overflow-hidden" style={shape.search}>
            <Glass backdropId={BACKDROP.tabs} cornerRadius={CORNER} />
            <Tab name="search" showLabel={false} onSwitch={onTabTap} onTap={requestSearchFocus} />
          </Animated.View>
        )}
      </View>
    </OnFloatingChrome>
  );
});
