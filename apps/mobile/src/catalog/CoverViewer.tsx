/**
 * An album's cover at the screen's full width (docs/spec.md, story 15a), over black in either
 * theme. A tap on the Album page's cover opens it in the overlay host, so Back closes it before
 * the page; nothing of it is mounted or read before that. Pinched it grows, zoomed in a drag
 * moves it, at rest a drag down closes it (Core's `coverViewer`, run on the UI thread).
 */
import IconX from "@tabler/icons-react-native/IconX";
import {
  adjustFraming,
  COVER_AT_REST,
  COVER_SHAPE,
  coverDropCloses,
  dragCover,
  framingView,
  fullRadius,
  MOTION_MS,
  pinchCover,
  RADIUS,
  type CoverTouch,
} from "@wave/core";
import { StatusBar } from "expo-status-bar";
import { useContext, useEffect, useRef, useState, type ComponentRef } from "react";
import { AccessibilityInfo, StyleSheet, useWindowDimensions, View } from "react-native";
import {
  GestureDetector,
  usePanGesture,
  usePinchGesture,
  useSimultaneousGestures,
  useTapGesture,
} from "react-native-gesture-handler";
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";

import { easeOutExpo } from "@/motion/easeOutExpo";
import { Artwork } from "@/catalog/Artwork";
import { CELL, grid } from "@/catalog/grid";
import { IconButton } from "@/components/IconButton";
import { useScreenReader } from "@/lib/screenReader";
import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
import { openOverlay } from "@/overlay/overlay";
import { OverlayFillEntered } from "@/overlay/OverlayFill";

/** The viewer's ground and its ink, the same in every theme: a picture on black. */
const GROUND = "#000000";
const INK = "#ffffff";
/** Under ×, unseen on the ground: it keeps × clear of a light cover zoomed under it. */
const CLOSE_GROUND = "#00000080";

/** ×'s touch target, and how far its empty edge goes up under the status bar. */
const CLOSE = CELL * 6;
const CLOSE_RISE = CELL * 1.5;

/** The sharper cover is laid out this many times larger than it shows, for the zoom to use. */
const SHARPER = 2;

interface ViewedCover {
  /** A tap on a menu preview returns to the menu. */
  readonly tapToClose?: boolean;
  readonly title: string;
  /** The page's cover, and the side it draws it at. */
  readonly uri: string;
  readonly pageSide: number;
  /** The page's button, which a screen reader goes back to. */
  readonly from: Parameters<typeof AccessibilityInfo.sendAccessibilityEvent>[0] | null;
}

/** Opens the viewer on [cover]. */
export const openCoverViewer = (cover: ViewedCover): void => {
  openOverlay({
    label: currentLocalisation().strings.library.coverOf(cover.title),
    fills: true,
    render: (close) => <CoverViewer cover={cover} close={close} />,
  });
};

function CoverViewer({ cover, close }: { cover: ViewedCover; close: () => void }) {
  const { library, settings } = useLocalisation().strings;
  const window = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const side = Math.min(window.width, window.height);
  const [stage, setStage] = useState({ width: window.width, height: window.height });
  const left = (stage.width - side) / 2;
  const top = (stage.height - side) / 2;
  const picture = useRef<ComponentRef<typeof View>>(null);

  // A screen reader moves onto the cover once it shows, and back to the page's as it goes.
  const screenReader = useScreenReader();
  const entered = useContext(OverlayFillEntered);
  const { from } = cover;
  useEffect(() => {
    if (screenReader && entered && picture.current !== null)
      AccessibilityInfo.sendAccessibilityEvent(picture.current, "focus");
  }, [screenReader, entered]);
  useEffect(() => {
    if (!screenReader || from === null) return undefined;
    return () => AccessibilityInfo.sendAccessibilityEvent(from, "focus");
  }, [screenReader, from]);

  const touch = useSharedValue<CoverTouch>(COVER_AT_REST);
  // What shows of the drop: it follows the finger, and eases back when let go.
  const drop = useSharedValue(0);
  const settle = (dropped: CoverTouch, velocityY: number, canceled: boolean): void => {
    if (!canceled && coverDropCloses(side, dropped, velocityY)) close();
    else drop.set(withTiming(0, { duration: MOTION_MS.tap, easing: easeOutExpo }));
  };
  const pan = usePanGesture({
    onUpdate: (event) => {
      "worklet";
      const next = dragCover(
        side,
        { ...touch.get(), drop: drop.get() },
        event.changeX,
        event.changeY,
      );
      touch.set(next);
      drop.set(next.drop);
    },
    onDeactivate: (event) => {
      "worklet";
      scheduleOnRN(settle, touch.get(), event.velocityY, event.canceled);
    },
    // The last finger left.
    onFinalize: () => {
      "worklet";
      touch.set({ ...touch.get(), drop: 0, pinched: false });
    },
  });
  const pinch = usePinchGesture({
    onUpdate: (event) => {
      "worklet";
      touch.set(
        pinchCover(side, touch.get(), event.scaleChange, event.focalX - left, event.focalY - top),
      );
      drop.set(0);
    },
  });
  const tap = useTapGesture({
    enabled: cover.tapToClose === true,
    onActivate: () => {
      "worklet";
      scheduleOnRN(close);
    },
  });
  const gestures = useSimultaneousGestures(pan, pinch, tap);
  const zoom = (action: "zoomIn" | "zoomOut"): void =>
    touch.set({
      ...COVER_AT_REST,
      framing: adjustFraming(COVER_SHAPE, touch.get().framing, action),
    });

  const groundStyle = useAnimatedStyle(() => ({
    opacity: 1 - Math.min(0.6, drop.get() / stage.height),
  }));
  const coverStyle = useAnimatedStyle(() => {
    const view = framingView(COVER_SHAPE, side, touch.get().framing);
    return {
      transform: [
        { translateX: view.translateX },
        { translateY: view.translateY + drop.get() },
        { scale: view.scale / side },
      ],
    };
  });

  return (
    <View
      style={StyleSheet.absoluteFill}
      onLayout={({ nativeEvent: { layout } }) =>
        setStage({ width: layout.width, height: layout.height })
      }
    >
      <StatusBar style="light" />
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: GROUND }, groundStyle]} />
      <GestureDetector gesture={gestures}>
        <View style={{ flex: 1, overflow: "hidden" }} collapsable={false}>
          <Animated.View
            ref={picture}
            accessible
            accessibilityRole="image"
            accessibilityLabel={library.coverOf(cover.title)}
            accessibilityActions={[
              { name: "zoomIn", label: library.zoomIn },
              { name: "zoomOut", label: library.zoomOut },
            ]}
            onAccessibilityAction={({ nativeEvent: { actionName } }) => {
              if (actionName === "zoomIn" || actionName === "zoomOut") zoom(actionName);
            }}
            style={[
              {
                position: "absolute",
                left,
                top,
                width: side,
                height: side,
                transformOrigin: "top left",
              },
              coverStyle,
            ]}
          >
            <SharpeningCover uri={cover.uri} pageSide={cover.pageSide} side={side} />
          </Animated.View>
        </View>
      </GestureDetector>
      <View
        style={{
          position: "absolute",
          top: Math.max(0, insets.top - CLOSE_RISE),
          right: insets.right + grid.margin / 2,
          borderRadius: fullRadius(CLOSE, CLOSE),
          backgroundColor: CLOSE_GROUND,
        }}
      >
        <IconButton
          icon={IconX}
          ink={INK}
          label={settings.close}
          hitSlop={{ bottom: CLOSE_RISE }}
          onPress={close}
        />
      </View>
    </View>
  );
}

/**
 * The page's cover, then the largest one the app can ask for over it once that has loaded. The
 * first is the page's own picture, asked for at the size the page drew it, so it is still in
 * memory; it stays under the other, which never shows when it can't be read.
 */
function SharpeningCover({ uri, pageSide, side }: { uri: string; pageSide: number; side: number }) {
  const [sharp, setSharp] = useState(false);
  const large = side * SHARPER;
  return (
    <>
      <View style={scaledTo(side, pageSide)}>
        <Artwork uri={uri} size={pageSide} radius={RADIUS.none} />
      </View>
      <View style={[scaledTo(side, large), { opacity: sharp ? 1 : 0 }]}>
        <Artwork
          uri={uri}
          size={large}
          radius={RADIUS.none}
          sharp
          // A kept file may take the address's place later: what it drew stays meanwhile.
          onReady={(ready) => {
            if (ready !== undefined) setSharp(true);
          }}
        />
      </View>
    </>
  );
}

/** A square laid out [from] dp wide, drawn [to] dp wide from the same corner. */
const scaledTo = (to: number, from: number) =>
  ({
    position: "absolute",
    left: 0,
    top: 0,
    width: from,
    height: from,
    transformOrigin: "top left",
    transform: [{ scale: to / from }],
  }) as const;
