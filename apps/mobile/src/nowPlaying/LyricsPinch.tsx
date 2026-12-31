import {
  MOTION_MS,
  drawnTextSize,
  keptLineHeight,
  lyricsPinchScroll,
  lyricsScale,
  lyricsScalePercent,
  type LyricsPinchHold,
} from "@wave/core";
import * as Haptics from "expo-haptics";
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  type ComponentRef,
  type ReactNode,
} from "react";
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
  withTiming,
  type AnimatedRef,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN, scheduleOnUI } from "react-native-worklets";

import { CELL } from "@/catalog/grid";
import { BACKDROP } from "@/chrome/chrome";
import { countInteraction } from "@/lib/interactionCounts";
import { listPicture } from "@/motion/listPicture";
import { layoutDuration, timingConfig } from "@/motion/motionDuration";
import { useDrawnTextSizes } from "@/native/drawnTextSizes";
import { keptLyricsScale, setLyricsScale, useLyricsScale } from "@/settings/lyricsScale";

import { lyricsEdges } from "./lyricsEdges";
import { LyricsSizePill, type LyricsSizePillState } from "./LyricsSizePill";

/** Title2 and Body (global.css): a lyric line's size and its translation's, before the pinch. */
export const LINE_FONT = { fontSize: 22, lineHeight: 28 } as const;
const TRANSLATION_FONT = { fontSize: 16, lineHeight: 22 } as const;

/**
 * Whether a pinch is held on the lyrics: the fingers own the size until the
 * lines are laid out at theirs. One for the app, as only one pinch can be held at a time; set as a
 * pinch starts and ends, never per frame.
 */
const pinchHeld = makeMutable(false);

/** Shows the kept size [kept] in [scale], unless a pinch is held. */
const keep = (scale: SharedValue<number>, kept: number): void => {
  "worklet";
  if (!pinchHeld.get()) scale.set(kept);
};

/** Ends the pinch of lyrics that go away under the fingers, on [anchor] if one was held there. */
const letGo = (
  anchor: SharedValue<Anchor | null>,
  scale: SharedValue<number>,
  kept: number,
): void => {
  "worklet";
  if (anchor.get() === null || !pinchHeld.get()) return;
  pinchHeld.set(false);
  // One another phone sent meanwhile was held back.
  scale.set(kept);
};

/**
 * The size the lyrics are laid out at (docs/spec.md, "Lyrics size"): the kept
 * size, which a pinch changes once, as it's let go. A size another phone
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
 * The sizes a pinch changes, as animated styles each shared by every line: the words,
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

/** What holds still through a pinch, and the scales it started at. */
interface Anchor {
  readonly hold: LyricsPinchHold;
  readonly from: number;
  /** The sung line is what holds still, its place measured as it's laid out ([LyricsPinchHold.at] is then relative to the scale mark). */
  readonly sung: boolean;
  /** How tall the lyrics were, from the first line on. */
  readonly tall: number;
  /** The gesture's own scale then: the fingers may have moved before the last pinch ended. */
  readonly began: number;
}

/**
 * The scale mark's height at 100%: a mark at the top of the lyrics as tall as
 * this times the scale, so its height says what scale the laid-out lines are at.
 */
const MARK = 1000;
const MARK_STYLE = { position: "absolute", top: 0, left: 0, width: 1 } as const;
/** How many frames the lyrics wait out of sight for their new layout, at most. */
const SETTLE_FRAMES = 30;

/** How far a pinch enlarges the lines while it's held; null outside them. */
const Zoom = createContext<SharedValue<number> | null>(null);

/** What a pinch doesn't resize, [over] the lines or after them: it only makes room. */
export function KeptSize({ over = false, children }: { over?: boolean; children: ReactNode }) {
  const zoom = use(Zoom);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: 1 / (zoom?.get() ?? 1) }] }));
  return (
    <Animated.View style={[{ transformOrigin: over ? "bottom left" : "top left" }, style]}>
      {children}
    </Animated.View>
  );
}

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
 * Lyrics that a pinch resizes: [children] in a scroll view, laid out at
 * [scale]. While the fingers are down the lines only scale as a picture does,
 * from the left edge and around what holds still: the sung line while it's on
 * screen ([sungTop], its place in the lyrics, -1 for none), otherwise the
 * point between the fingers. Nothing is laid out and nothing scrolls. Once
 * they leave, a picture of the lines as they are stands over them
 * (`listPicture`) while they take the new size, wrap at it (#1659) and scroll
 * so the held point is where it was; then it fades over them, so there is text
 * throughout. Without a picture the lines fade out and back instead. The sung line's new place is measured on [sungLine], a mark it
 * carries, and a mark whose height follows [scale] says when the lines are
 * laid out. What's above [linesTop] (Genius's About card, the notes) keeps
 * its size ([KeptSize]). Core's `lyricsScale` keeps the scale on its range
 * and says when a haptic fires. [onPinchStart] and [onPinchEnd], at the end
 * of all this, get whether the sung line holds still (a Karaoke follow keeps
 * going then).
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
  contentContainerStyle,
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
  useEffect(() => () => scheduleOnUI(letGo, anchor, scale, keptLyricsScale()), [anchor, scale]);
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
  const body = useAnimatedRef<Animated.View>();
  const laidStyle = useAnimatedStyle(() => ({ height: MARK * scale.get() }));
  /** The size under the fingers, and how much larger that is than the laid-out one. */
  const size = useSharedValue(1);
  const zoom = useSharedValue(1);
  const heldAt = useSharedValue(0);
  const shown = useSharedValue(1);
  const lines = useAnimatedStyle(() => ({
    opacity: shown.get(),
    transform: [{ translateY: heldAt.get() * (1 - zoom.get()) }, { scale: zoom.get() }],
  }));
  const area = useRef<ComponentRef<typeof View>>(null);
  const picture = useMemo(() => listPicture(() => area.current), []);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  /** Frames since the lines took their new size, -1 while the fingers are down. */
  const released = useSharedValue(-1);

  const laidScale = (): number | null => {
    "worklet";
    const mark = measure(laid);
    return mark === null || mark.height <= 0 ? null : mark.height / MARK;
  };

  /** Where the sung line sits from the top of the lyrics. */
  const measureSung = (): number | null => {
    "worklet";
    if (sungLine === null) return null;
    const line = measure(sungLine);
    const mark = measure(laid);
    return line === null || mark === null ? null : line.pageY - mark.pageY;
  };

  /** How tall the lyrics are from [linesAt] on; 1 when they can't be measured. */
  const tallFrom = (linesAt: number): number => {
    "worklet";
    return Math.max(1, (measure(body)?.height ?? 0) - linesAt);
  };

  const uncover = useCallback(() => void picture.fade(), [picture]);

  const finish = (held: Anchor): void => {
    "worklet";
    anchor.set(null);
    released.set(-1);
    shown.set(withTiming(1, timingConfig(layoutDuration(MOTION_MS.tap))));
    scheduleOnRN(uncover);
    if (onPinchEnd !== undefined) scheduleOnRN(onPinchEnd, held.sung);
  };

  // Each frame until the lines are laid out at the new size.
  function settle(): void {
    "worklet";
    const held = anchor.get();
    if (held === null) return;
    const since = released.get();
    released.set(since + 1);
    const at = laidScale();
    const ready = at === null || Math.abs(at - scale.get()) < 0.001;
    if (!ready && since < SETTLE_FRAMES) {
      requestAnimationFrame(settle);
      return;
    }
    const sung = held.sung ? measureSung() : null;
    const now =
      sung === null
        ? // Between the fingers no line is measured: the lyrics grew about as much above it as in all.
          { at: held.hold.at, laidScale: held.tall, scale: tallFrom(held.hold.linesAt) }
        : { at: sung, laidScale: 1, scale: 1 };
    const y = lyricsPinchScroll(held.hold, now);
    scrollTo(scroll, 0, y, false);
    // Again once the taller lyrics are on screen: the first may have stopped at the old end.
    requestAnimationFrame(() => {
      scrollTo(scroll, 0, y, false);
      finish(held);
    });
  }

  const layOut = (): void => {
    "worklet";
    scale.set(size.get());
    zoom.set(1);
    pinchHeld.set(false);
    scheduleOnRN(setLyricsScale, size.get());
    requestAnimationFrame(settle);
  };

  const fadeOut = (): void => {
    "worklet";
    shown.set(withTiming(0, timingConfig(layoutDuration(MOTION_MS.tap)), layOut));
  };

  const cover = (): void => {
    void picture.cover().then((covered) => {
      if (!mounted.current) picture.drop();
      else scheduleOnUI(covered ? layOut : fadeOut);
    });
  };

  const pinch = usePinchGesture({
    onUpdate: (event) => {
      "worklet";
      // The last pinch's lines are still being laid out.
      if (released.get() >= 0) return;
      let held = anchor.get();
      if (held === null) {
        const top = offset.get();
        const sung = sungTop?.get() ?? -1;
        const sungShows = sung >= 0 && sung >= top && sung < top + viewHeight.get();
        const at = (sungShows ? measureSung() : null) ?? (sungShows ? sung : top + event.focalY);
        held = {
          hold: { offset: top, at, linesAt: linesTop.get() },
          from: scale.get(),
          sung: sungShows,
          tall: tallFrom(linesTop.get()),
          began: event.scale,
        };
        anchor.set(held);
        heldAt.set(at);
        size.set(held.from);
        pinchHeld.set(true);
        const from = lyricsScalePercent(held.from);
        pill.set({ percent: from, holding: true, from });
        if (onPinchStart !== undefined) scheduleOnRN(onPinchStart, held.sung);
      }
      const step = lyricsScale(size.get(), (held.from * event.scale) / held.began);
      if (step.scale !== size.get()) {
        size.set(step.scale);
        zoom.set(step.scale / held.from);
      }
      if (step.haptic) scheduleOnRN(light);
      const showing = pill.get();
      const percent = lyricsScalePercent(step.scale);
      if (showing !== null && percent !== showing.percent) pill.set({ ...showing, percent });
    },
    onFinalize: () => {
      "worklet";
      const held = anchor.get();
      if (held === null || released.get() >= 0) return;
      released.set(0);
      const showing = pill.get();
      if (showing !== null) pill.set({ ...showing, holding: false });
      if (size.get() === held.from) {
        pinchHeld.set(false);
        finish(held);
        return;
      }
      scheduleOnRN(cover);
    },
  });

  return (
    <GestureDetector gesture={pinch}>
      <View
        className="flex-1"
        onLayout={(event) => viewHeight.set(event.nativeEvent.layout.height)}
      >
        {/* The lines: what the size pill's glass shows through. */}
        <View ref={area} nativeID={BACKDROP.lyrics} collapsable={false} className="flex-1">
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
              <Animated.View
                ref={body}
                style={[contentContainerStyle, { transformOrigin: "top left" }, lines]}
              >
                <Zoom value={zoom}>{children}</Zoom>
              </Animated.View>
            </Animated.ScrollView>
          </GestureDetector>
        </View>
        <LyricsSizePill state={pill} />
      </View>
    </GestureDetector>
  );
}
