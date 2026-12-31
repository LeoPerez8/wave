import {
  drawnTextSize,
  keptLineHeight,
  lyricsPinchScroll,
  lyricsScale,
  lyricsScalePercent,
  type LyricsPinchHold,
} from "@wave/core";
import * as Haptics from "expo-haptics";
import { useEffect, useMemo, type ReactNode } from "react";
import { View } from "react-native";
import { GestureDetector, useNativeGesture, usePinchGesture } from "react-native-gesture-handler";
import Animated, {
  makeMutable,
  useAnimatedProps,
  measure,
  scrollTo,
  useAnimatedRef,
  useAnimatedStyle,
  useScrollOffset,
  useSharedValue,
  type AnimatedRef,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN, scheduleOnUI } from "react-native-worklets";

import { CELL } from "@/catalog/grid";
import { BACKDROP } from "@/chrome/chrome";
import { countInteraction } from "@/lib/interactionCounts";
import { useDrawnTextSizes } from "@/native/drawnTextSizes";
import { setLyricsScale, useLyricsScale } from "@/settings/lyricsScale";

import { lyricsEdges } from "./lyricsEdges";
import { LyricsSizePill, type LyricsSizePillState } from "./LyricsSizePill";

/** Title2 and Body (global.css): a lyric line's size and its translation's, before the pinch. */
export const LINE_FONT = { fontSize: 22, lineHeight: 28 } as const;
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
 * so a pinch frame updates six styles rather than one per line: the words,
 * their translation and its placeholder, the room between the two, around a synced line, and
 * between stanzas.
 */
export function useLyricsScaleStyles(scale: SharedValue<number>) {
  const sizes = useDrawnTextSizes();
  const words = useAnimatedStyle(() => {
    const fontSize = LINE_FONT.fontSize * scale.get();
    const lineHeight = LINE_FONT.lineHeight * scale.get();
    // As a title's: large text keeps room for its letters' feet.
    return { fontSize, lineHeight: keptLineHeight(sizes, { fontSize, lineHeight }) };
  });
  const translation = useAnimatedStyle(() => ({
    fontSize: TRANSLATION_FONT.fontSize * scale.get(),
    lineHeight: TRANSLATION_FONT.lineHeight * scale.get(),
  }));
  const placeholder = useAnimatedStyle(() => ({
    height: drawnTextSize(sizes, TRANSLATION_FONT.lineHeight * scale.get()),
  }));
  const translationGap = useAnimatedStyle(() => ({ paddingTop: (CELL / 2) * scale.get() }));
  const syncedLine = useAnimatedStyle(() => ({
    paddingVertical: CELL * scale.get(),
    minHeight: CELL * 6 * scale.get(),
  }));
  const stanzaGap = useAnimatedStyle(() => ({ height: CELL * 2 * scale.get() }));
  return useMemo(
    () => ({ words, translation, placeholder, translationGap, syncedLine, stanzaGap }),
    [words, translation, placeholder, translationGap, syncedLine, stanzaGap],
  );
}

export type LyricsScaleStyles = ReturnType<typeof useLyricsScaleStyles>;

/** What holds still through a pinch, where the lyrics last scrolled to, and the scale it started at. */
interface Anchor {
  readonly hold: LyricsPinchHold;
  readonly from: number;
  /** The sung line is what holds still, its place measured as it's laid out ([LyricsPinchHold.at] is then relative to the scale mark). */
  readonly sung: boolean;
  readonly scrolled: number;
}

/**
 * The scale mark's height at 100%: a mark at the top of the lyrics as tall as
 * this times the scale, so its height says what scale the laid-out lines are at.
 */
const MARK = 1000;
const MARK_STYLE = { position: "absolute", top: 0, left: 0, width: 1 } as const;
/** How many frames the lyrics keep the sung line in place once the fingers leave, at most. */
const SETTLE_FRAMES = 60;

/** A mark on the sung line, for a pinch to measure its place on the UI thread. */
export const SUNG_MARK_STYLE = {
  position: "absolute",
  top: 0,
  left: 0,
  width: 1,
  height: 1,
} as const;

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
 * put. Lines rewrap as they grow (#1659), so the sung line's place is
 * measured each frame on [sungLine], a mark the sung line carries, against
 * a mark whose height follows the scale the lines are laid out at; the
 * scale only guesses the rest while the layout lags the fingers. Core's `lyricsScale` keeps the scale on its range and says when a
 * haptic fires. [onPinchStart] and [onPinchEnd] get whether the sung line
 * holds still (a Karaoke follow keeps going then); the size is kept when the
 * fingers leave.
 *
 * The scroll view's drag is an RNGH native gesture that yields to the pinch.
 * A plain scroll view takes the touch for itself once a finger moves up or
 * down past the touch slop, which cancels the pinch (#1659); as a native
 * gesture, a pinch that starts takes the touch from it instead, so the
 * lyrics resize whichever way the fingers move and don't scroll meanwhile.
 *
 * While a pinch is held, a pill over the lyrics shows the size as a
 * percentage (Core's `lyricsScalePercent`, re-rendered only when it changes),
 * and screen readers hear it once the fingers leave, when it changed. A size another phone
 * sends shows no pill.
 */
export function PinchableLyrics({
  scale,
  scroll,
  sungTop,
  sungBottom = null,
  sungLine = null,
  linesTop,
  onPinchStart,
  onPinchEnd,
  onScrollBeginDrag,
  children,
  ...scrollProps
}: {
  scale: SharedValue<number>;
  scroll: AnimatedRef<Animated.ScrollView>;
  sungTop: SharedValue<number> | null;
  /** Where the sung line ends, which the fade at the edges keeps clear of. */
  sungBottom?: SharedValue<number> | null;
  sungLine?: AnimatedRef<View> | null;
  linesTop: SharedValue<number>;
  onPinchStart?: (sung: boolean) => void;
  onPinchEnd?: (sung: boolean) => void;
  onScrollBeginDrag?: () => void;
  children: ReactNode;
} & Omit<
  React.ComponentProps<typeof Animated.ScrollView>,
  "ref" | "children" | "onScrollBeginDrag"
>) {
  const offset = useScrollOffset(scroll);
  const viewHeight = useSharedValue(0);
  // Android draws the fade over the lyrics alone, so the ground behind them stays whole.
  const edges = useAnimatedProps(() => {
    const top = sungTop?.get() ?? -1;
    return {
      fadingEdgeLength: lyricsEdges(
        offset.get(),
        viewHeight.get(),
        top < 0 || sungBottom === null ? null : { top, bottom: sungBottom.get() },
      ),
    };
  });
  const anchor = useSharedValue<Anchor | null>(null);
  /** What the size pill shows; set on the UI thread, read by the pill alone. */
  const pill = useSharedValue<LyricsSizePillState | null>(null);

  // Taps don't stop a scroll; a pinch, a continuous gesture, does.
  const drag = useNativeGesture({
    disallowInterruption: true,
    yieldsToContinuousGestures: true,
    shouldCancelWhenOutside: false,
    disableReanimated: true,
  });

  const laid = useAnimatedRef<Animated.View>();
  const laidStyle = useAnimatedStyle(() => ({ height: MARK * scale.get() }));
  /** Frames since the fingers left, -1 while they're down. */
  const released = useSharedValue(-1);

  /** Where the sung line sits now from the scale mark, and the scale it's laid out at. */
  const measureSung = (): { at: number; laidScale: number } | null => {
    "worklet";
    if (sungLine === null) return null;
    const line = measure(sungLine);
    const mark = measure(laid);
    if (line === null || mark === null || mark.height <= 0) return null;
    return { at: line.pageY - mark.pageY, laidScale: mark.height / MARK };
  };

  /** Scrolls the lyrics so the held point stays put; whether it's held at the laid-out size. */
  const keepHeld = (held: Anchor): boolean => {
    "worklet";
    const now = held.sung ? measureSung() : null;
    const at = now ?? { at: held.hold.at, laidScale: held.from };
    const y = lyricsPinchScroll(held.hold, { ...at, scale: scale.get() });
    if (Math.abs(y - held.scrolled) >= 0.5) {
      scrollTo(scroll, 0, y, false);
      anchor.set({ ...held, scrolled: y });
      return false;
    }
    return now === null || Math.abs(now.laidScale - scale.get()) < 0.001;
  };

  // Each frame of the pinch and until the lines are laid out at its last size.
  function follow(): void {
    "worklet";
    const held = anchor.get();
    if (held === null) return;
    const settled = keepHeld(held);
    const since = released.get();
    if (since >= 0) {
      if (settled || since >= SETTLE_FRAMES) {
        anchor.set(null);
        return;
      }
      released.set(since + 1);
    }
    requestAnimationFrame(follow);
  }

  const pinch = usePinchGesture({
    onUpdate: (event) => {
      "worklet";
      let held = anchor.get();
      if (held === null || released.get() >= 0) {
        const top = offset.get();
        const sung = sungTop?.get() ?? -1;
        const sungShows = sung >= 0 && sung >= top && sung < top + viewHeight.get();
        const measured = sungShows ? measureSung() : null;
        const lines = linesTop.get();
        // The sung line's place, from the scale mark when it's measured (the lines start as far above it).
        const hold: LyricsPinchHold =
          measured !== null
            ? { offset: top, at: measured.at, linesAt: lines - (sung - measured.at) }
            : { offset: top, at: sungShows ? sung : top + event.focalY, linesAt: lines };
        const fresh = held === null;
        held = { hold, from: scale.get(), sung: sungShows, scrolled: top };
        anchor.set(held);
        released.set(-1);
        pinchHeld.set(true);
        const from = lyricsScalePercent(held.from);
        pill.set({ percent: from, holding: true, from });
        if (fresh) requestAnimationFrame(follow);
        if (onPinchStart !== undefined) scheduleOnRN(onPinchStart, held.sung);
      }
      const step = lyricsScale(scale.get(), held.from * event.scale);
      if (step.scale !== scale.get()) scale.set(step.scale);
      if (step.haptic) scheduleOnRN(light);
      const shown = pill.get();
      const percent = lyricsScalePercent(step.scale);
      if (shown !== null && percent !== shown.percent) pill.set({ ...shown, percent });
      keepHeld(held);
    },
    onFinalize: () => {
      "worklet";
      const held = anchor.get();
      if (held === null || released.get() >= 0) return;
      released.set(0);
      pinchHeld.set(false);
      scheduleOnRN(setLyricsScale, scale.get());
      const shown = pill.get();
      if (shown !== null) pill.set({ ...shown, holding: false });
      if (onPinchEnd !== undefined) scheduleOnRN(onPinchEnd, held.sung);
    },
  });

  return (
    <GestureDetector gesture={pinch}>
      <View
        className="flex-1"
        onLayout={(event) => viewHeight.set(event.nativeEvent.layout.height)}
      >
        {/* The lines: what the size pill's glass shows through. */}
        <View nativeID={BACKDROP.lyrics} collapsable={false} className="flex-1">
          <GestureDetector gesture={drag}>
            <Animated.ScrollView
              ref={scroll}
              {...scrollProps}
              animatedProps={edges}
              onScrollBeginDrag={() => {
                countInteraction("scroll");
                onScrollBeginDrag?.();
              }}
            >
              <Animated.View
                ref={laid}
                collapsable={false}
                pointerEvents="none"
                style={[MARK_STYLE, laidStyle]}
              />
              {children}
            </Animated.ScrollView>
          </GestureDetector>
        </View>
        <LyricsSizePill state={pill} />
      </View>
    </GestureDetector>
  );
}
