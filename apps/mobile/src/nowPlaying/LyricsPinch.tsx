import { lyricsScale } from "@wave/core";
import * as Haptics from "expo-haptics";
import { useEffect, useMemo, type ReactNode } from "react";
import { View } from "react-native";
import { GestureDetector, useNativeGesture, usePinchGesture } from "react-native-gesture-handler";
import Animated, {
  makeMutable,
  scrollTo,
  useAnimatedStyle,
  useScrollOffset,
  useSharedValue,
  type AnimatedRef,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN, scheduleOnUI } from "react-native-worklets";

import { CELL } from "@/catalog/grid";
import { setLyricsScale, useLyricsScale } from "@/settings/lyricsScale";

/** Title2 and Body (global.css): a lyric line's size and its translation's, before the pinch. */
const LINE_FONT = { fontSize: 22, lineHeight: 28 } as const;
const TRANSLATION_FONT = { fontSize: 16, lineHeight: 22 } as const;

/**
 * Whether a pinch is held on the lyrics: the fingers own the size until they
 * leave. One for the app, as only one pinch can be held at a time; set as a
 * pinch starts and ends, never per frame.
 */
const pinchHeld = makeMutable(false);

/** Shows the kept size [kept] in [scale], unless a pinch is held. */
const keep = (scale: SharedValue<number>, kept: number): void => {
  "worklet";
  if (!pinchHeld.get()) scale.set(kept);
};

/**
 * The lyrics' size while they show (docs/spec.md, "Lyrics size"): the kept
 * size, followed on the UI thread while a pinch is on. A size another phone
 * sends arrives here too, except mid-pinch: the pinch's own size is kept
 * when the fingers leave.
 */
export function useLyricsScaleValue(): SharedValue<number> {
  const kept = useLyricsScale();
  const scale = useSharedValue(kept);
  useEffect(() => {
    scheduleOnUI(keep, scale, kept);
  }, [kept, scale]);
  return scale;
}

/**
 * The sizes a pinch changes, as animated styles each shared by every line,
 * so a pinch frame updates five styles rather than one per line: the words,
 * their translation, the room between the two, around a synced line, and
 * between stanzas.
 */
export function useLyricsScaleStyles(scale: SharedValue<number>) {
  const words = useAnimatedStyle(() => ({
    fontSize: LINE_FONT.fontSize * scale.get(),
    lineHeight: LINE_FONT.lineHeight * scale.get(),
  }));
  const translation = useAnimatedStyle(() => ({
    fontSize: TRANSLATION_FONT.fontSize * scale.get(),
    lineHeight: TRANSLATION_FONT.lineHeight * scale.get(),
  }));
  const translationGap = useAnimatedStyle(() => ({ paddingTop: (CELL / 2) * scale.get() }));
  const syncedLine = useAnimatedStyle(() => ({
    paddingVertical: CELL * scale.get(),
    minHeight: CELL * 6 * scale.get(),
  }));
  const stanzaGap = useAnimatedStyle(() => ({ height: CELL * 2 * scale.get() }));
  return useMemo(
    () => ({ words, translation, translationGap, syncedLine, stanzaGap }),
    [words, translation, translationGap, syncedLine, stanzaGap],
  );
}

export type LyricsScaleStyles = ReturnType<typeof useLyricsScaleStyles>;

/** What holds still through a pinch: a point of the lyrics, and where on screen it stays. */
interface Anchor {
  readonly contentY: number;
  readonly screenY: number;
  /** The scale the pinch started at. */
  readonly from: number;
  /** The sung line is what holds still. */
  readonly sung: boolean;
}

const light = (): void => {
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
};

/**
 * Lyrics that a pinch resizes: [children] in a scroll view whose sizes follow
 * [scale]. The sung line holds still while it's on screen ([sungTop], its
 * place in the lyrics, -1 for none), otherwise the point between the
 * fingers. Everything from [linesTop] down grows with the scale, and what's
 * above it (Genius's About card, the notes) doesn't, so the point's new place
 * is worked out on the UI thread each frame, and the lyrics scroll to keep it
 * put. Core's `lyricsScale` keeps the scale on its range and says when a
 * haptic fires. [onPinchStart] and [onPinchEnd] get whether the sung line
 * holds still (a Karaoke follow keeps going then); the size is kept when the
 * fingers leave.
 *
 * The scroll view's drag is an RNGH native gesture that yields to the pinch.
 * A plain scroll view takes the touch for itself once a finger moves up or
 * down past the touch slop, which cancels the pinch (#1659); as a native
 * gesture, a pinch that starts takes the touch from it instead, so the
 * lyrics resize whichever way the fingers move and don't scroll meanwhile.
 */
export function PinchableLyrics({
  scale,
  scroll,
  sungTop,
  linesTop,
  onPinchStart,
  onPinchEnd,
  children,
  ...scrollProps
}: {
  scale: SharedValue<number>;
  scroll: AnimatedRef<Animated.ScrollView>;
  sungTop: SharedValue<number> | null;
  linesTop: SharedValue<number>;
  onPinchStart?: (sung: boolean) => void;
  onPinchEnd?: (sung: boolean) => void;
  children: ReactNode;
} & Omit<React.ComponentProps<typeof Animated.ScrollView>, "ref" | "children">) {
  const offset = useScrollOffset(scroll);
  const viewHeight = useSharedValue(0);
  const anchor = useSharedValue<Anchor | null>(null);

  // Taps don't stop a scroll; a pinch, a continuous gesture, does.
  const drag = useNativeGesture({
    disallowInterruption: true,
    yieldsToContinuousGestures: true,
    shouldCancelWhenOutside: false,
    disableReanimated: true,
  });

  const pinch = usePinchGesture({
    onUpdate: (event) => {
      "worklet";
      let held = anchor.get();
      if (held === null) {
        const top = offset.get();
        const sung = sungTop?.get() ?? -1;
        const sungShows = sung >= 0 && sung >= top && sung < top + viewHeight.get();
        held = sungShows
          ? { contentY: sung, screenY: sung - top, from: scale.get(), sung: true }
          : { contentY: top + event.focalY, screenY: event.focalY, from: scale.get(), sung: false };
        anchor.set(held);
        pinchHeld.set(true);
        if (onPinchStart !== undefined) scheduleOnRN(onPinchStart, held.sung);
      }
      const step = lyricsScale(scale.get(), held.from * event.scale);
      if (step.scale !== scale.get()) scale.set(step.scale);
      if (step.haptic) scheduleOnRN(light);
      const start = linesTop.get();
      const y =
        held.contentY <= start
          ? held.contentY
          : start + ((held.contentY - start) * step.scale) / held.from;
      scrollTo(scroll, 0, Math.max(0, y - held.screenY), false);
    },
    onFinalize: () => {
      "worklet";
      const held = anchor.get();
      if (held === null) return;
      anchor.set(null);
      pinchHeld.set(false);
      scheduleOnRN(setLyricsScale, scale.get());
      if (onPinchEnd !== undefined) scheduleOnRN(onPinchEnd, held.sung);
    },
  });

  return (
    <GestureDetector gesture={pinch}>
      <View
        className="flex-1"
        onLayout={(event) => viewHeight.set(event.nativeEvent.layout.height)}
      >
        <GestureDetector gesture={drag}>
          <Animated.ScrollView ref={scroll} {...scrollProps}>
            {children}
          </Animated.ScrollView>
        </GestureDetector>
      </View>
    </GestureDetector>
  );
}
