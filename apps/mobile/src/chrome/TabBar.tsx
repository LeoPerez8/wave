import { useRenderCost } from "@/lib/renderCost";
import { drawnTextScale, fullRadius, ICON, tabNameScale, type TabBarTab } from "@wave/core";
import { useTabTrigger } from "expo-router/ui";
import {
  memo,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  type ReactNode,
  type RefObject,
} from "react";
import { StyleSheet, useWindowDimensions, View, type GestureResponderEvent } from "react-native";
import {
  GestureDetector,
  GestureStateManager,
  useManualGesture,
} from "react-native-gesture-handler";
import Animated, { LayoutAnimationConfig, useSharedValue } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";

import { ChangedDot } from "@/catalog/cards/CardParts";
import { CELL, grid } from "@/catalog/grid";
import { useInvitesWaiting } from "@/collaboration/invites";
import { Text } from "@/components/Text";
import { CAPTION_SIZE, heldText } from "@/components/textVariants";
import { useDrawnTextSizes } from "@/native/drawnTextSizes";
import { Glass } from "@/glass/Glass";
import { router } from "@/lib/timingRouter";
import { useLocalisation } from "@/localisation/localisation";
import { MotionPresence } from "@/motion/MotionPresence";
import { enterContent, leaveContent } from "@/motion/MotionSlot";
import { Press } from "@/motion/Press";
import { cellTransition } from "@/motion/rowTransition";
import { TabFaces } from "./TabFaces";
import { useRenderCount } from "@/perf/perf";
import { requestSearchFocus } from "@/search/focusRequest";
import { searchButtonGlyph } from "@/search/glyphFlight";
import { GlassTakenContext } from "@/selection/selectionTravel";
import { useLongPressDelayMs } from "@/settings/longPressDelay";
import { useTabBar } from "@/settings/tabBar";
import { useThemeColor } from "@/theme/useThemeColor";

import { BACKDROP, chrome } from "./chrome";
import { OnFloatingChrome } from "./onFloatingChrome";
import { TouchShield } from "./TouchShield";
import { openTabBarCard } from "./TabBarCard";
import { openTabBarEditor } from "./TabBarEditor";
import { nativeTabs, TAB_SCREENS } from "./tabScreens";
import { tabLook } from "./tabs";
import type { TabTap, TappedTrigger } from "./tabSwitches";
import {
  activateTab,
  type TabActivation,
  committedTab,
  firstReportOfTap,
  followUiTabSwitch,
  heardUiTap,
  seeTabOnUi,
  uiSwitching,
  uiSwitchingNow,
  uiTabDrawn,
  uiTapsAhead,
} from "./uiTabSwitch";

/** The bar's worklet switches kept tabs on the UI thread this session (`ui-switch`, #1601). */
const UI_SWITCH = TAB_SCREENS.uiSwitch;
const NativeTarget = nativeTabs?.NativeTabTarget;
const NATIVE = !!NativeTarget;

const action = (actionName: string) => {
  if (actionName === "versionHistory") router.push("/settings/version-history");
  if (actionName === "editTabBar") openTabBarEditor();
};

type TabProps = {
  name: TabBarTab;
  /** What the name under the icon scales by (Core's `tabNameScale`); null shows none (the Search pill). */
  nameScale: number | null;
  /**
   * Gets every tap on this tab; it decides whether to switch, or re-tap the
   * tab on screen (`useTabSwitches`).
   */
  onSwitch: TabTap;
  /** Runs on every tap, the current tab included. */
  onTap?: () => void;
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
function Tab({ name, nameScale, onSwitch, onTap }: TabProps) {
  const { triggerProps, switchTab } = useTabTrigger({ name });
  const trigger = useRef<TriggerNow>({ switchTab, onPress: triggerProps.onPress });
  useLayoutEffect(() => {
    trigger.current = { switchTab, onPress: triggerProps.onPress };
  });
  return (
    <TabFace
      name={name}
      nameScale={nameScale}
      focused={triggerProps.isFocused}
      onSwitch={onSwitch}
      onTap={onTap}
      trigger={trigger}
    />
  );
}

type TabFaceProps = TabProps & {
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
 * switches as before. The Android candidate exposes the presented tab to TalkBack.
 */
const TabFace = memo(function TabFace({
  name,
  nameScale,
  focused,
  onSwitch,
  onTap,
  trigger,
}: TabFaceProps) {
  const accent = useThemeColor("accent");
  const secondary = useThemeColor("secondary");
  const { strings } = useLocalisation();
  const { label, icon: Icon } = tabLook(name, strings);
  const color = focused ? accent : secondary;
  // The Library tab and the Playlists tab show the dot while an invite waits.
  const dotted = useInvitesWaiting(name === "library" || name === "playlists");
  const grown = drawnTextScale(useDrawnTextSizes(), CAPTION_SIZE);
  const held = nameScale === null ? undefined : heldText("caption", nameScale, grown);
  const face = (tint: string) => (
    <>
      <View
        ref={name === "search" ? searchButtonGlyph : undefined}
        collapsable={name === "search" ? false : undefined}
      >
        <Icon size={ICON.button.size} color={tint} strokeWidth={ICON.button.stroke} />
        <MotionPresence shown={dotted} style={faces.dot}>
          <ChangedDot />
        </MotionPresence>
      </View>
      {nameScale !== null && (
        <Text
          numberOfLines={1}
          variant="caption"
          tone="none"
          allowFontScaling={held?.allowFontScaling}
          style={[{ color: tint }, held?.style]}
        >
          {label}
        </Text>
      )}
    </>
  );
  const labelText = dotted ? `${label}, ${strings.collaboration.waiting}` : label;
  const actions = [
    { name: "versionHistory", label: strings.settings.pages.versionHistory },
    { name: "editTabBar", label: strings.tabBar.edit },
  ];

  const handOver = useCallback(
    (event: TabActivation) => {
      const now = trigger.current;
      onSwitch(
        name,
        {
          activated: onTap,
          switchTab: now.switchTab,
          press: () => now.onPress?.(undefined as never),
        },
        event,
      );
    },
    [name, onSwitch, onTap, trigger],
  );
  const activate = () => {
    "worklet";
    const event = activateTab(name);
    scheduleOnRN(handOver, event);
    if (event.attached && committedTab.get() !== name)
      requestAnimationFrame((frameAt: number) => scheduleOnRN(uiTabDrawn, name, frameAt));
  };
  const press = (
    <Press
      accessibilityRole="tab"
      accessibilityLabel={labelText}
      importantForAccessibility={NATIVE ? "no-hide-descendants" : "auto"}
      accessibilityHint={strings.tabBar.editHint}
      accessibilityState={{ selected: focused }}
      accessibilityActions={actions}
      onAccessibilityAction={({ nativeEvent }) => action(nativeEvent.actionName)}
      onPress={(event) => {
        if (NATIVE && event.nativeEvent.touches) return;
        onTap?.();
        // The bar's worklet may have handed this tap to JS already.
        if (UI_SWITCH && !NATIVE && !firstReportOfTap(name, "press")) return;
        const now = trigger.current;
        onSwitch(
          name,
          { switchTab: now.switchTab, press: () => now.onPress?.(event) },
          UI_SWITCH && uiSwitchingNow() && uiTapsAhead(),
        );
      }}
      onLongPress={openTabBarCard}
      menuRequestId={name === "index" ? "layout-tab-bar" : undefined}
      onMenuRequest={openTabBarEditor}
      haptic="selection"
      depth={0.1}
      className="flex-1 items-center justify-center"
      style={{ gap: 2 }}
    >
      {UI_SWITCH ? (
        <TabFaces name={name} native={NATIVE} lit={face(accent)} dim={face(secondary)} />
      ) : (
        face(color)
      )}
    </Press>
  );
  if (NativeTarget)
    return (
      <NativeTarget
        name={name}
        activate={activate}
        action={action}
        accessibilityRole="tab"
        accessibilityLabel={labelText}
        accessibilityHint={strings.tabBar.editHint}
        accessibilityActions={[{ name: "activate" }, ...actions]}
      >
        <UiTap name={name} onSwitch={onSwitch} trigger={trigger} activate={activate}>
          {press}
        </UiTap>
      </NativeTarget>
    );
  return UI_SWITCH ? (
    <UiTap name={name} onSwitch={onSwitch} trigger={trigger}>
      {press}
    </UiTap>
  ) : (
    press
  );
});

const faces = StyleSheet.create({
  face: { alignItems: "center", justifyContent: "center", gap: 2 },
  cell: { flex: 1, flexDirection: "row" },
  search: { width: chrome.tabBar, flexDirection: "row" },
  /** The invite dot, on the icon's top-right corner. */
  dot: { position: "absolute", top: -CELL / 4, right: -CELL / 2 },
});

/**
 * The bar's worklet for a tab (#1601): a tap (a lift inside the tab, before the long-press delay)
 * shows the tab on the UI thread (`seeTabOnUi`) and hands the tap to JS. It never activates, so
 * the tab's Pressable still presses (haptics, the long press, a screen reader's tap), and the two
 * reports are taken as one (`firstReportOfTap`). The Android candidate instead sends a single
 * ordered activation from this gesture or from the accessibility action.
 */
function UiTap({
  name,
  onSwitch,
  trigger,
  activate,
  children,
}: {
  name: TabBarTab;
  onSwitch: TabTap;
  trigger: RefObject<TriggerNow>;
  activate?: () => void;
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
      if (activate) return activate();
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

/** A pill's glass; hidden, but kept, while the selection bar's stands in its place. */
function PillGlass() {
  const taken = useContext(GlassTakenContext);
  return (
    <View pointerEvents="none" className="absolute inset-0" style={{ opacity: taken ? 0 : 1 }}>
      <Glass backdropId={BACKDROP.tabs} cornerRadius={CORNER} />
    </View>
  );
}

/**
 * The floating glass tab bar the owner arranges: Home and the tabs after it
 * share one pill, and Search, when it's on, sits beside it in a pill of its
 * own. Tapping Search brings the keyboard up; a long press on any tab opens
 * the bar's editor. Memoized: the tabs layout renders on navigation, and the
 * bar needn't (its tabs follow the focused one themselves; pass a stable `onTabTap`).
 * Every tap goes to `onTabTap`, which switches or re-taps (`useTabSwitches`).
 */
export const TabBar = memo(function TabBar({ onTabTap }: { onTabTap: TabTap }) {
  useRenderCount("TabBar");
  useRenderCost("TabBar");
  useEffect(() => followUiTabSwitch(UI_SWITCH, NATIVE), []);
  const insets = useSafeAreaInsets();
  const bar = useTabBar();
  const { strings } = useLocalisation();
  const { width } = useWindowDimensions();
  const grown = drawnTextScale(useDrawnTextSizes(), CAPTION_SIZE);
  const search = bar.includes("search");
  const named = bar.filter((tab) => tab !== "search");
  const pill = width - grid.margin * 2 - (search ? chrome.gap + chrome.tabBar : 0);
  // The names share one size, a cell apart at least where they grew with the font.
  const nameScale = tabNameScale(
    named.map((tab) => tabLook(tab, strings).label),
    { room: pill / named.length - CELL, fontScale: grown },
  );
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
        <View className="flex-1 flex-row">
          <PillGlass />
          <TouchShield />
          <LayoutAnimationConfig skipEntering skipExiting>
            {named.map((tab) => (
              <Animated.View
                key={tab}
                style={faces.cell}
                layout={cellTransition}
                entering={enterContent}
                exiting={leaveContent}
              >
                <Tab name={tab} nameScale={nameScale} onSwitch={onTabTap} />
              </Animated.View>
            ))}
          </LayoutAnimationConfig>
        </View>
        {/* The pills take their size at once: glass resized on each frame would blur again each time. */}
        <LayoutAnimationConfig skipEntering skipExiting>
          {search && (
            <Animated.View style={faces.search} entering={enterContent} exiting={leaveContent}>
              <PillGlass />
              <TouchShield />
              <Tab name="search" nameScale={null} onSwitch={onTabTap} onTap={requestSearchFocus} />
            </Animated.View>
          )}
        </LayoutAnimationConfig>
      </View>
    </OnFloatingChrome>
  );
});
