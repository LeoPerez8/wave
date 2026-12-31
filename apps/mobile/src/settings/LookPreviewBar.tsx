import IconDots from "@tabler/icons-react-native/IconDots";
import IconX from "@tabler/icons-react-native/IconX";
import { fullRadius, lookPreviewBar, MOTION_MS, type LookPreview } from "@wave/core";
import { router } from "expo-router";
import { useEffect } from "react";
import { AccessibilityInfo, View } from "react-native";
import Animated, { withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CELL, grid } from "@/catalog/grid";
import { BACKDROP, chrome, useFloatingChromeHeight } from "@/chrome/chrome";
import { previewBarUp } from "@/chrome/previewBarRoom";
import { IconButton } from "@/components/IconButton";
import { listPillsUp } from "@/components/listPills";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { Glass } from "@/glass/Glass";
import { useLocalisation } from "@/localisation/localisation";
import { Crossfade } from "@/motion/Crossfade";
import { ENTRY } from "@/motion/entry";
import { layoutDuration, timingConfig, useReducedMotion } from "@/motion/motionDuration";
import { MotionSwap } from "@/motion/MotionSwap";
import { Press } from "@/motion/Press";
import { pressedRect } from "@/motion/pressedRect";
import { leaveNowPlayingFor } from "@/nowPlaying/leaveNowPlaying";
import { showAlert } from "@/overlay/alert";

import { openLookMenu } from "./LookMenu";
import { LookScreen } from "./LookScreen";
import {
  applyLook,
  cancelLookPreview,
  currentLookPreview,
  LOOKS_PATH,
  onLookPreviewAnnounced,
  useLookPreview,
} from "./looks";
import { rememberThemeTouch } from "./themeReveal";

/** The bar's height: the mini player's, so the two read as one stack. */
const HEIGHT = chrome.previewBar;
const RADIUS = HEIGHT / 2;
/** The Look's mini screen in the bar (the mock's 32 dp thumbnail). */
const THUMB = CELL * 4;
/** The × button: a round 40 dp target on a fill. */
const CANCEL = CELL * 5;

/** How far below its place the bar starts and ends: under the window's edge, on a page with no chrome. */
const RISE = HEIGHT + chrome.gap + CELL * 6;

/** One short slide, whole all the way: the glass blurs again on every frame it moves. */
const slide = (from: number, to: number, ms: number) => {
  "worklet";
  const duration = layoutDuration(ms);
  if (!duration) return { initialValues: {}, animations: {} };
  return {
    initialValues: { transform: [{ translateY: from }] },
    animations: {
      transform: [
        { translateY: withTiming(to, { ...timingConfig(duration), easing: ENTRY.ease }) },
      ],
    },
  };
};
const rise = () => {
  "worklet";
  return slide(RISE, 0, MOTION_MS.skipIn);
};
const sink = () => {
  "worklet";
  return slide(0, RISE, MOTION_MS.tabSwitch);
};

/**
 * Mounted once at the root, over every screen (Now Playing included) and under cards and menus.
 * With no preview it renders nothing: one store subscription and a null check. TalkBack hears a
 * preview start or swap from here.
 */
export function LookPreviewHost() {
  const preview = useLookPreview();
  useEffect(
    () => onLookPreviewAnnounced((text) => AccessibilityInfo.announceForAccessibility(text)),
    [],
  );
  return preview === null ? null : <LookPreviewBar preview={preview} />;
}

/** Back to Appearance or Community Looks, closing Now Playing first when it covers the app. */
const returnTo = (preview: LookPreview): void =>
  leaveNowPlayingFor(() => router.navigate(LOOKS_PATH[preview.origin]));

/**
 * The floating glass bar while a Look is previewed (#1839): its mini screen, "Preview" (with the
 * author for a community Look) over its name, then × (Cancel), Apply and ••• (the Look's menu).
 * It floats above the mini player and tab bar, or at the bottom where there are none, and the
 * update pill waits while it shows.
 */
function LookPreviewBar({ preview }: { preview: LookPreview }) {
  const { strings } = useLocalisation();
  const reduced = useReducedMotion();
  const insets = useSafeAreaInsets();
  const chromeHeight = useFloatingChromeHeight({ previewBar: false });
  // The update pill waits while the bar shows, as it does for a list's pill, and lists, root
  // menus and the bottom bars of Now Playing and DJ make room for it.
  useEffect(() => {
    listPillsUp.update((up) => up + 1);
    previewBarUp.set(true);
    return () => {
      listPillsUp.update((up) => up - 1);
      previewBarUp.set(false);
    };
  }, []);
  const text = lookPreviewBar(preview, strings);
  return (
    <Animated.View
      entering={reduced ? undefined : rise}
      exiting={reduced ? undefined : sink}
      onTouchStart={rememberThemeTouch}
      pointerEvents="box-none"
      className="absolute"
      style={{
        left: grid.margin,
        right: grid.margin,
        bottom: insets.bottom + chrome.gap + chromeHeight,
        height: HEIGHT,
      }}
    >
      <Glass backdropId={BACKDROP.root} cornerRadius={RADIUS} />
      <View
        className="flex-1 flex-row items-center"
        style={{ paddingLeft: CELL, paddingRight: CELL / 2, gap: CELL }}
      >
        <Press
          accessibilityRole="button"
          accessibilityLabel={text.spoken}
          accessibilityHint={text.returnHint}
          onPress={() => returnTo(preview)}
          depth={0.015}
          className="flex-1 flex-row items-center self-stretch"
          style={{ gap: CELL * 1.25 }}
        >
          <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
            <Crossfade opaque swapKey={preview.look.id} duration={MOTION_MS.tabSwitch}>
              <LookScreen snapshot={preview.look.snapshot} width={THUMB} />
            </Crossfade>
          </View>
          <View className="flex-1">
            <MotionSwap swapKey={text.kicker} wraps>
              <Text variant="caption" tone="secondary" numberOfLines={1}>
                {text.kicker}
              </Text>
            </MotionSwap>
            <MotionSwap swapKey={text.name} wraps>
              <Text variant="body" weight={600} numberOfLines={1}>
                {text.name}
              </Text>
            </MotionSwap>
          </View>
        </Press>
        <IconButton
          icon={IconX}
          label={text.cancel}
          size={CANCEL}
          tone="primary"
          fillOpacity={0.1}
          style={{ borderRadius: fullRadius(CANCEL) }}
          onPress={cancelLookPreview}
        />
        <TextButton
          label={text.apply}
          variant="pill"
          selected
          labelVariant={{ variant: "subheadline", weight: 500 }}
          onPress={() => void applyLook(showAlert)}
        />
        <IconButton
          icon={IconDots}
          label={text.more}
          opensMenu
          onPress={() => {
            const shown = currentLookPreview();
            if (shown !== null) {
              openLookMenu(shown.look, { anchor: pressedRect(), author: shown.author });
            }
          }}
        />
      </View>
    </Animated.View>
  );
}
