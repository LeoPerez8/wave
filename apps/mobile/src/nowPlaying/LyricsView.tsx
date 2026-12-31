import { motionDuration, timingConfig, useReducedMotion } from "@/motion/motionDuration";
import { useLocalisation } from "@/localisation/localisation";
import IconLanguage from "@tabler/icons-react-native/IconLanguage";
import IconMicrophone2 from "@tabler/icons-react-native/IconMicrophone2";
import IconQuoteOff from "@tabler/icons-react-native/IconQuoteOff";
import IconShare3 from "@tabler/icons-react-native/IconShare3";
import {
  MAX_SHARED_LYRIC_LINES,
  currentLyricIndex,
  currentLyricWordIndex,
  extrapolatePosition,
  isLyricLineSelected,
  karaokeLyricLines,
  lyricsFollowStart,
  lyricsFollowStep,
  lyricCardColours,
  lyricsDimOpacity,
  placeGeniusReferents,
  shareableLyricLines,
  sharedLyricLines,
  tapLyricLine,
  withOpacity,
  type ArtworkPalette,
  type GroundGradient,
  type GeniusHighlight,
  type GeniusPlacement,
  type LyricLine,
  type LyricSelection,
  type LyricsFollowEvent,
  MOTION_MS,
} from "@wave/core";
import * as Haptics from "expo-haptics";
import {
  createContext,
  useContext,
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type ComponentProps,
  type ComponentRef,
} from "react";
import { ActivityIndicator, StyleSheet, useWindowDimensions, View } from "react-native";
import Animated, {
  LayoutAnimationConfig,
  interpolateColor,
  useAnimatedReaction,
  useAnimatedRef,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type AnimatedRef,
  type SharedValue,
} from "react-native-reanimated";

import { scheduleOnRN } from "react-native-worklets";

import { useRenderCount } from "@/perf/perf";
import { CELL, grid } from "@/catalog/grid";
import { SkeletonLine } from "@/catalog/SkeletonLine";
import { EmptyState } from "@/components/EmptyState";
import { IconButton } from "@/components/IconButton";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { Crossfade } from "@/motion/Crossfade";
import { MotionPresence } from "@/motion/MotionPresence";
import { MotionSwap } from "@/motion/MotionSwap";
import { MotionSlot, enterContent, leaveContent } from "@/motion/MotionSlot";
import { Press } from "@/motion/Press";
import { rowTransition } from "@/motion/rowTransition";
import { addScreenBackHandler } from "@/overlay/back";
import { seekTo } from "@/playback/actions";
import { positionState, type PlaybackState } from "@/playback/Player";
import { setKaraokeOn, useKaraokeOn } from "@/settings/karaoke";
import { setLyricsTranslationOn, useLyricsTranslationOn } from "@/settings/lyricsTranslation";
import { closeLyricCard, openLyricCard } from "@/share/lyricCard";
import { measureRectNow } from "@/motion/measureRect";
import { useThemeColor } from "@/theme/useThemeColor";

import { DismissArea } from "./DismissArea";
import { GeniusAbout } from "./GeniusAbout";
import {
  HighlightedLine,
  HighlightsPassing,
  MoreInsights,
  NO_HIGHLIGHTS,
  lineAnnotations,
} from "./GeniusAnnotations";
import { lineInSight, useHighlightFade, type HighlightGlow } from "./highlightFade";
import type { LibraryFile } from "./hooks";
import { KaraokeScreenOn } from "./KaraokeScreenOn";
import {
  LINE_FONT,
  KeptSize,
  PinchableLyrics,
  SUNG_MARK_STYLE,
  useLyricsScaleStyles,
  useLyricsScaleValue,
  type LyricsScaleStyles,
} from "./LyricsPinch";
import { isPlayheadLive, playhead, playheadVisibility } from "./playhead";
import { RelatedRiseArea } from "./ScreenPages";
import { TrackHeader } from "./TrackHeader";
import { LYRICS_FLIGHT } from "./playerCarry";
import { useLyricsArrival } from "./PlayerOrLyrics";
import { geniusAboutKey, useGenius, type GeniusAboutCard } from "./useGenius";
import { useLibraryLyrics, type LibraryLyricsShown } from "./useLibraryLyrics";
import { useLyricsTranslation, type TranslationShown } from "./useLyricsTranslation";
import { useNonDLyrics, type NonDLyricsShown } from "./useNonDLyrics";
import { useVerseNotes, verseComesBack, type VerseSource } from "./verseNote";
import { lyricAnchorScrollOffset, lyricMotionRectsVisible } from "./lyricsMotion";

/** Where the sung line rests, as a fraction of the view's height from its top. */
const ANCHOR = 0.3;
/** How long after the finger leaves the lyrics they start following the song again. */
const RESUME_FOLLOW_MS = 3000;
/** After a pinch, how long the lines get to report where they now sit. */
const SETTLE_AFTER_PINCH_MS = 100;

/**
 * Room either side of a line for its selected backdrop, taken back by a
 * negative margin so the words stay where they were.
 */
const LINE_INSET = {
  marginHorizontal: -CELL,
  paddingHorizontal: CELL,
  borderRadius: CELL,
} as const;

/** While Share picks lines: whether each shows as selected, and what a tap on one does. */
interface Picking {
  readonly isSelected: (index: number) => boolean;
  readonly onTap: (index: number) => void;
  readonly registerLine: (index: number, view: ComponentRef<typeof View> | null) => void;
}

/** The backdrop of a selected line: the ink, faint. */
const useSelectedFill = (): string => withOpacity(useThemeColor("foreground"), 0.12);

/** The ground of a line picked to share, under its words. */
function PickedGround({ picked }: { picked: boolean }) {
  const backgroundColor = useSelectedFill();
  return (
    <MotionPresence
      shown={picked}
      fades
      style={[StyleSheet.absoluteFill, { backgroundColor, borderRadius: LINE_INSET.borderRadius }]}
    >
      {null}
    </MotionPresence>
  );
}

/** How wide each line's translation skeleton is, by its place: ragged, as lyrics are. */
const TRANSLATION_SKELETON = ["64%", "48%", "72%", "56%", "68%"] as const;

/** What shows under the line at [at] with words [text]: its translation, or its skeleton while it loads. */
const lineTranslation = (
  shown: TranslationShown | null,
  at: number,
  text: string,
): { readonly translation: string | null; readonly translating: boolean } => ({
  translation: shown?.kind === "translated" ? (shown.lines[at] ?? null) : null,
  translating: shown?.kind === "loading" && text.trim() !== "",
});

const LyricsMoving = createContext(false);

function LineTranslation({ loading, children }: { loading: boolean; children: ReactNode }) {
  const moving = useContext(LyricsMoving);
  return (
    <LayoutAnimationConfig skipEntering>
      {children && (
        <Animated.View
          key={loading ? "placeholder" : "words"}
          entering={moving ? enterContent : undefined}
          exiting={moving ? leaveContent : undefined}
        >
          {children}
        </Animated.View>
      )}
    </LayoutAnimationConfig>
  );
}

/** A translation's placeholder under its line while Google is asked. */
function TranslationSkeleton({
  at,
  sizes,
  synced,
}: {
  at: number;
  sizes: LyricsScaleStyles;
  synced?: boolean;
}) {
  return (
    <Animated.View style={synced ? sizes.translationGap : undefined}>
      <Animated.View className="justify-center" style={sizes.placeholder}>
        <View
          className="bg-fill"
          style={{ height: "50%", width: TRANSLATION_SKELETON[at % TRANSLATION_SKELETON.length]! }}
        />
      </Animated.View>
    </Animated.View>
  );
}

/**
 * The quiet line above translated lyrics when there's nothing to put under
 * them: they're already in the phone's language, or the translation failed
 * (with Try Again). Null otherwise.
 */
function TranslationNote({ shown, retry }: { shown: TranslationShown | null; retry: () => void }) {
  const { strings } = useLocalisation();
  if (shown?.kind === "sameLanguage") {
    return (
      <Text
        variant="footnote"
        tone="secondary"
        style={{ paddingBottom: CELL }}
        accessibilityLiveRegion="polite"
      >
        {strings.playbackText.theseLyricsAreAlreadyInValue(shown.language)}
      </Text>
    );
  }
  if (shown?.kind === "failed") {
    return (
      <View className="flex-row items-center justify-between" style={{ gap: CELL * 2 }}>
        <Text
          variant="footnote"
          tone="secondary"
          className="flex-1"
          accessibilityLiveRegion="polite"
        >
          {strings.playbackText.couldntTranslateTheLyrics}
        </Text>
        <TextButton label={strings.playbackText.tryAgain} onPress={retry} />
      </View>
    );
  }
  return null;
}

/** The quiet About-card placeholder while signed-in Genius insights are loading. */
function GeniusLoadingNote() {
  const { strings } = useLocalisation();
  const secondary = useThemeColor("secondary");
  return (
    <View
      className="flex-row items-center"
      style={{ gap: CELL, paddingBottom: CELL }}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <ActivityIndicator size="small" color={secondary} />
      <Text variant="footnote" tone="secondary">
        {strings.playbackText.loadingGeniusInsights}
      </Text>
    </View>
  );
}

/** Stays in the About card's place when Genius has confirmed no insights. */
function GeniusNoInsightsNote() {
  const { strings } = useLocalisation();
  return (
    <Text
      variant="footnote"
      tone="secondary"
      style={{ paddingBottom: CELL }}
      accessibilityLiveRegion="polite"
    >
      {strings.playbackText.geniusHasNoInsightsForThisSong}
    </Text>
  );
}

/** A failed Genius answer stays in the About card's place and can be asked again. */
function GeniusFailureNote({ retry }: { retry: () => void }) {
  const { strings } = useLocalisation();
  return (
    <View className="flex-row items-center justify-between" style={{ gap: CELL * 2 }}>
      <Text variant="footnote" tone="secondary" className="flex-1" accessibilityLiveRegion="polite">
        {strings.playbackText.couldntLoadGeniusInsights}
      </Text>
      <TextButton label={strings.playbackText.tryAgain} onPress={retry} />
    </View>
  );
}

function LyricsNotes({
  about,
  loadingNote,
  noInsights,
  failed,
  retryGenius,
  translation,
  retryTranslation,
}: {
  about: GeniusAboutCard | null;
  loadingNote: boolean;
  noInsights: boolean;
  failed: boolean;
  retryGenius: () => void;
  translation: TranslationShown | null;
  retryTranslation: () => void;
}) {
  const moving = useContext(LyricsMoving);
  const state = loadingNote ? "loading" : noInsights ? "empty" : failed ? "failed" : "about";
  return (
    <>
      <MotionSlot active={moving} swapKey={state}>
        {about !== null ? (
          <GeniusAbout key={geniusAboutKey(about)} about={about} />
        ) : loadingNote ? (
          <GeniusLoadingNote />
        ) : noInsights ? (
          <GeniusNoInsightsNote />
        ) : failed ? (
          <GeniusFailureNote retry={retryGenius} />
        ) : null}
      </MotionSlot>
      <MotionSlot active={moving} swapKey={translation?.kind}>
        {(translation?.kind === "failed" || translation?.kind === "sameLanguage") && (
          <TranslationNote shown={translation} retry={retryTranslation} />
        )}
      </MotionSlot>
    </>
  );
}

/** The square dots standing in for a pause between sung lines. */
function PauseDots({ current }: { current: boolean }) {
  return (
    <View className="flex-row items-center" style={{ height: CELL * 3, gap: CELL }}>
      {[0, 1, 2].map((dot) => (
        <View
          key={dot}
          className={current ? "bg-foreground" : "bg-tertiary"}
          style={{ width: CELL / 2, height: CELL / 2 }}
        />
      ))}
    </View>
  );
}

type LineProps = {
  line: LyricLine;
  index: number;
  current: boolean;
  karaoke: boolean;
  dimTone: string;
  /** Share is picking lines: a tap selects instead of seeking. */
  picking: boolean;
  selected: boolean;
  /** The line's translation, shown under it in smaller, dimmed text. */
  translation: string | null;
  /** Its translation is on its way: a skeleton under it. */
  translating: boolean;
  /** Genius's annotated fragments on it (none while Share picks lines). */
  highlights: readonly GeniusHighlight[];
  /** Those highlights' backdrops, while they come or go. */
  glow: HighlightGlow | undefined;
  /** Its words are the title of the note open on it. */
  away: boolean;
  /** Where a hold finds what it draws; none for a line without highlights. */
  verse: VerseSource | undefined;
  onHold: (index: number) => void;
  onSeek: (line: LyricLine, index: number) => void;
  onPick: (index: number) => void;
  onLayoutLine: (index: number, y: number, height: number) => void;
  onLineRef?: ((index: number, view: ComponentRef<typeof View> | null) => void) | undefined;
  /** This line carries [sungMark]: the sung one, or the one a pinch holds still. */
  marked: boolean;
  /** Where a pinch measures the sung line. */
  sungMark: AnimatedRef<View>;
  /** The pinched size of the words, their translation and the room around them. */
  sizes: LyricsScaleStyles;
};

/**
 * The sung line with Karaoke on: the words already sung and the one being
 * sung in ink, the rest in the line's dim tone, over Genius's highlights.
 * Core says which word is sung at the shared playhead, so a seek either way
 * relights the right word at once, and the line renders once a word, never
 * every frame.
 */
function KaraokeText({
  dimTone,
  line,
  highlights,
  bare,
  sizes,
  ...text
}: Pick<ComponentProps<typeof Text>, "ref" | "onTextLayout"> & {
  dimTone: string;
  line: LyricLine;
  highlights: readonly GeniusHighlight[];
  bare: boolean;
  sizes: LyricsScaleStyles;
}) {
  const words = line.words ?? [];
  const [sung, setSung] = useState(() =>
    currentLyricWordIndex(words, extrapolatePosition(positionState.get(), Date.now())),
  );
  useAnimatedReaction(
    () => (playhead.live.get() ? currentLyricWordIndex(words, playhead.positionMs.get()) : null),
    (next, previous) => {
      if (next !== null && next !== previous) scheduleOnRN(setSung, next);
    },
  );
  const wordStarts = useMemo(() => (line.words ?? []).map((word) => word.start), [line.words]);
  return (
    <Text
      {...text}
      variant="title2"
      weight={500}
      tone="none"
      animated
      style={[{ color: dimTone }, sizes.words]}
    >
      {/* Each word carries the spaces after it, so the line wraps as the plain one does. */}
      <HighlightedLine
        text={line.text}
        highlights={highlights}
        bare={bare}
        wordStarts={wordStarts}
        lit={(word) => word >= 0 && word <= sung}
      />
    </Text>
  );
}

/**
 * One synced line: ink while it's sung (word by word with Karaoke on),
 * contrast-safe dim ink otherwise, with its translation in dim ink and
 * Genius's annotated fragments on a soft backdrop. Tap a fragment for its
 * annotation, anywhere else to play from there.
 * While Share picks lines, ink on a faint backdrop marks the selected ones,
 * and a tap picks instead.
 */
const SyncedLine = memo(function SyncedLine({
  line,
  index,
  current,
  karaoke,
  dimTone,
  picking,
  selected,
  translation,
  translating,
  highlights,
  glow,
  away,
  verse,
  onHold,
  onSeek,
  onPick,
  onLayoutLine,
  onLineRef,
  marked,
  sungMark,
  sizes,
}: LineProps) {
  const moving = useContext(LyricsMoving);
  const { strings } = useLocalisation();
  const [foreground, secondary] = useThemeColor(["foreground", "secondary"]);
  const translationLit = withOpacity(foreground, 0.72);
  const dim = picking ? secondary : dimTone;
  const reduceMotion = useReducedMotion();
  const on = picking ? selected : current;
  const lit = useSharedValue(on ? 1 : 0);

  useEffect(() => {
    const to = on ? 1 : 0;
    lit.set(
      reduceMotion ? to : withTiming(to, timingConfig(motionDuration(MOTION_MS.lyricHighlight))),
    );
  }, [on, reduceMotion, lit]);

  const tint = useAnimatedStyle(() => ({
    color: interpolateColor(lit.get(), [0, 1], [dim, foreground]),
  }));
  const drawn = useVerseText(verse, index);
  const translationTint = useAnimatedStyle(() => ({
    color: interpolateColor(lit.get(), [0, 1], [dim, picking ? translationLit : dimTone]),
  }));

  return (
    <Animated.View
      ref={
        picking && onLineRef
          ? (view: ComponentRef<typeof View> | null) => onLineRef(index, view)
          : undefined
      }
      layout={moving && !current ? rowTransition : undefined}
      onLayout={(event) =>
        onLayoutLine(index, event.nativeEvent.layout.y, event.nativeEvent.layout.height)
      }
    >
      {marked && (
        <View ref={sungMark} collapsable={false} pointerEvents="none" style={SUNG_MARK_STYLE} />
      )}
      <Press
        verbatim
        accessibilityRole="button"
        accessibilityLabel={
          line.text === ""
            ? strings.playbackText.instrumental
            : translation === null
              ? line.text
              : `${line.text}. ${translation}`
        }
        accessibilityHint={
          picking
            ? strings.playbackText.selectsThisLineToShare
            : highlights.length > 0
              ? strings.playbackText.playsFromThisLineLongPressForGeniussAnnotations
              : strings.playbackText.playsFromThisLine
        }
        accessibilityState={{ selected: on }}
        {...lineAnnotations(highlights, () => onHold(index))}
        onPress={() => (picking ? onPick(index) : onSeek(line, index))}
        // Picking gives its own haptic, another one for a tap that can't select.
        haptic={picking ? undefined : "selection"}
        depth={0.015}
        style={LINE_INSET}
      >
        {picking && <PickedGround picked={selected} />}
        {/* The room around the words grows with them; the backdrop around it stays the Press's. */}
        <Animated.View style={sizes.syncedLine}>
          <View style={away ? AWAY : undefined}>
            {glow && <HighlightsPassing text={line.text} glow={glow} style={sizes.words} />}
            {line.text === "" ? (
              <PauseDots current={!picking && current} />
            ) : karaoke && current && !picking ? (
              <KaraokeText
                {...drawn}
                line={line}
                highlights={highlights}
                bare={glow?.arriving ?? false}
                dimTone={dimTone}
                sizes={sizes}
              />
            ) : (
              <Text
                {...drawn}
                verbatim
                variant="title2"
                weight={500}
                tone="none"
                animated
                style={[sizes.words, tint]}
              >
                <HighlightedLine
                  text={line.text}
                  highlights={highlights}
                  bare={glow?.arriving ?? false}
                />
              </Text>
            )}
          </View>
          <LineTranslation loading={translating}>
            {translation !== null ? (
              <Text
                verbatim
                variant="body"
                tone="none"
                animated
                style={[sizes.translation, sizes.translationGap, translationTint]}
              >
                {translation}
              </Text>
            ) : translating ? (
              <TranslationSkeleton at={index} sizes={sizes} synced />
            ) : null}
          </LineTranslation>
        </Animated.View>
      </Press>
    </Animated.View>
  );
});

const AWAY = { opacity: 0 } as const;

/** What tells [verse] how the text of the line at [index] is drawn; nothing without notes. */
const useVerseText = (verse: VerseSource | undefined, index: number) =>
  useMemo(
    () =>
      verse === undefined
        ? {}
        : {
            ref: (text: Parameters<VerseSource["view"]>[1]) => verse.view(index, text),
            onTextLayout: (event: Parameters<VerseSource["rows"]>[1]) => verse.rows(index, event),
          },
    [verse, index],
  );

/** How long a slide to the sung line may take to end. */
const SLIDE_MS = 500;

/** Scrolls the lyrics from JavaScript (a pinch scrolls them on the UI thread). */
const scrollLyricsTo = (
  scroll: AnimatedRef<Animated.ScrollView>,
  y: number,
  animated: boolean,
): void => scroll.current?.scrollTo({ y, animated });

/**
 * Synced lyrics: the sung line lights up, and opens resting a third of the
 * way down. With Karaoke on the lyrics scroll along with the song: scrolling
 * by hand stops the follow until a few seconds after the finger lifts, and
 * while Share picks lines they don't follow it. With Karaoke off they stay
 * where the finger leaves them. Tapping a line seeks there. Core's
 * `lyricsFollowStep` decides when they move.
 */
type LyricsInsightsProps = {
  picking: Picking | null;
  translation: TranslationShown | null;
  retryTranslation: () => void;
  about: GeniusAboutCard | null;
  loadingNote: boolean;
  noInsights: boolean;
  failed: boolean;
  retryGenius: () => void;
  annotations: GeniusPlacement | null;
  scale: SharedValue<number>;
};

function SyncedLyrics({
  lines: sourceLines,
  karaoke,
  dimTone,
  picking,
  translation,
  retryTranslation,
  about,
  loadingNote,
  noInsights,
  failed,
  retryGenius,
  annotations,
  scale,
}: {
  lines: readonly LyricLine[];
  karaoke: boolean;
  dimTone: string;
} & LyricsInsightsProps) {
  useRenderCount("SyncedLyrics");
  const moving = useContext(LyricsMoving);
  const lines = useMemo(
    () => (karaoke ? karaokeLyricLines(sourceLines) : sourceLines),
    [sourceLines, karaoke],
  );
  const [current, setCurrent] = useState(() => ({
    lines,
    index: currentLyricIndex(lines, extrapolatePosition(positionState.get(), Date.now())),
  }));
  const latestLines = useRef(lines);
  useLayoutEffect(() => {
    latestLines.current = lines;
  }, [lines]);
  const index =
    current?.lines === lines
      ? current.index
      : currentLyricIndex(lines, positionState.get().positionMs);
  const publishIndex = useCallback(
    (next: number) => {
      if (isPlayheadLive() && latestLines.current === lines)
        setCurrent((previous) =>
          previous?.lines === lines && previous.index === next ? previous : { lines, index: next },
        );
    },
    [lines],
  );
  useAnimatedReaction(
    () => (playhead.live.get() ? currentLyricIndex(lines, playhead.positionMs.get()) : null),
    (next, previous) => {
      if (next !== null && next !== previous) scheduleOnRN(publishIndex, next);
    },
  );
  const translations = useMemo(
    () => lines.map((line, at) => lineTranslation(translation, at, line.text)),
    [lines, translation],
  );
  const reduceMotion = useReducedMotion();
  const scroll = useAnimatedRef<Animated.ScrollView>();
  const [height, setHeight] = useState(0);
  const contentHeight = useRef(0);
  const offsets = useRef<Array<{ readonly y: number; readonly height: number }>>([]);
  const scrollOffset = useRef(0);
  const pendingAnchor = useRef<{ readonly index: number; readonly y: number } | null>(null);
  const pendingScrollCorrection = useRef<{
    readonly previousY: number;
    readonly nextY: number;
    readonly lineHeight: number;
  } | null>(null);
  // Where the sung line and the first line sit, for a pinch on the UI thread (`PinchableLyrics`).
  const sungTop = useSharedValue(-1);
  const sungBottom = useSharedValue(-1);
  const linesTop = useSharedValue(0);
  const sungMark = useAnimatedRef<View>();
  // The line a pinch holds still keeps the mark while the song moves on to the next one.
  const [heldLine, setHeldLine] = useState<number | null>(null);
  const markedAt = heldLine ?? index;
  const markedLine = useRef(markedAt);
  useEffect(() => {
    markedLine.current = markedAt;
  });
  // A pinch holds its own point still; the follow doesn't scroll until it ends.
  const pinching = useRef(false);
  const sizes = useLyricsScaleStyles(scale);
  const isPicking = picking !== null;
  const placed = isPicking ? null : annotations;
  const glows = useHighlightFade(placed, moving, (line) =>
    lineInSight(offsets.current[line], scrollOffset.current, height),
  );
  const follow = useRef(lyricsFollowStart({ karaoke, picking: isPicking }));
  const resume = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The sung line, for scrolls that start outside a render (timers, layout callbacks).
  const currentIndex = useRef(index);

  const slide = useRef({ to: 0, since: 0 });
  const notes = useVerseNotes({
    lyrics: lines,
    annotations: placed,
    viewport: scroll,
    size: () => LINE_FONT.fontSize * scale.get(),
    colourOf: (at) => (at === currentIndex.current ? undefined : dimTone),
    settle: () =>
      Date.now() - slide.current.since < SLIDE_MS ? slide.current.to - scrollOffset.current : 0,
  });

  const step = useCallback(
    (event: LyricsFollowEvent) => {
      const { state, move } = lyricsFollowStep(follow.current, event);
      follow.current = state;
      if (move === "stay" || pinching.current || verseComesBack()) return;
      if (!isPlayheadLive() || height === 0) return;
      const at = currentIndex.current;
      const y = at < 0 ? 0 : offsets.current[at]?.y;
      if (y === undefined) return;
      const to = Math.max(0, y - height * ANCHOR);
      const slides = move === "slide" && !reduceMotion;
      if (slides) slide.current = { to, since: Date.now() };
      scrollLyricsTo(scroll, to, slides);
      if (move === "place") follow.current = lyricsFollowStep(state, "placed").state;
    },
    [height, reduceMotion, scroll],
  );

  // Picking stops the follow; done picking, the sung line comes back to rest with Karaoke on.
  useEffect(() => {
    if (follow.current.picking === isPicking) return;
    step(isPicking ? "pickStarted" : "pickEnded");
  }, [isPicking, step]);

  /** Tells a pinch where the sung line and the first line sit now. */
  const publishTops = useCallback((): void => {
    const at = currentIndex.current;
    const line = at < 0 ? undefined : offsets.current[at];
    sungTop.set(line?.y ?? -1);
    sungBottom.set(line === undefined ? -1 : line.y + line.height);
    linesTop.set(offsets.current[0]?.y ?? 0);
  }, [sungTop, sungBottom, linesTop]);

  // Translation can add or remove height above the sung line. Remember its old
  // content coordinate so the layout callback can compensate the scroll once.
  const previousTranslation = useRef(translation);
  useLayoutEffect(() => {
    if (previousTranslation.current === translation) return;
    previousTranslation.current = translation;
    const at = currentIndex.current;
    const line = offsets.current[at];
    pendingAnchor.current = line === undefined ? null : { index: at, y: line.y };
  }, [translation]);

  // Follow the song from line to line.
  useEffect(() => {
    if (currentIndex.current === index) return;
    currentIndex.current = index;
    if (!pinching.current) publishTops();
    step("lineChanged");
  }, [index, step, publishTops]);

  // The song may have moved on while a line came back to its place.
  const { away } = notes;
  const lifted = useRef(false);
  useEffect(() => {
    if (lifted.current && away.size === 0) step("lineChanged");
    lifted.current = away.size > 0;
  }, [away, step]);

  const stopResume = useCallback((): void => {
    if (resume.current !== null) clearTimeout(resume.current);
    resume.current = null;
  }, []);

  // After the sung line's update above: turning Karaoke on goes to that line.
  useEffect(() => {
    if (follow.current.karaoke === karaoke) return;
    stopResume();
    step(karaoke ? "karaokeOn" : "karaokeOff");
  }, [karaoke, step, stopResume]);

  useEffect(
    () =>
      playheadVisibility.subscribe(() => {
        if (!playheadVisibility.get()) {
          stopResume();
          step("hidden");
          return;
        }
        // Opened while away: the song has moved on from the line they opened on.
        if (!follow.current.placed) {
          currentIndex.current = currentLyricIndex(
            latestLines.current,
            extrapolatePosition(positionState.get(), Date.now()),
          );
        }
        step("shown");
      }),
    [step, stopResume],
  );
  useEffect(() => stopResume, [stopResume]);

  const onSeek = useCallback(
    (line: LyricLine, at: number) => {
      stopResume();
      seekTo(line.timeMs, "lyric");
      // Brings the tapped line to rest even when it's the one already sung.
      currentIndex.current = at;
      step("lineTapped");
    },
    [stopResume, step],
  );

  const onLayoutLine = useCallback(
    (at: number, y: number, lineHeight: number) => {
      const previous = offsets.current[at];
      offsets.current[at] = { y, height: lineHeight };
      const anchor = pendingAnchor.current;
      if (anchor?.index === at) {
        pendingAnchor.current = null;
        pendingScrollCorrection.current = {
          previousY: anchor.y,
          nextY: y,
          lineHeight: previous?.height ?? lineHeight,
        };
      }
      if (!pinching.current && (at === 0 || at === currentIndex.current)) publishTops();
    },
    [publishTops],
  );

  const settle = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => clearTimeout(settle.current ?? undefined), []);

  // A pinch anchored elsewhere than the sung line stops the follow as a finger's scroll does.
  const onPinchStart = useCallback(
    (sung: boolean) => {
      pinching.current = true;
      clearTimeout(settle.current ?? undefined);
      if (sung) setHeldLine(markedLine.current);
      if (sung) return;
      stopResume();
      step("fingerDown");
    },
    [step, stopResume],
  );

  const onPinchEnd = useCallback(
    (sung: boolean) => {
      // Once the lines have reported their new places, a follow still on puts the sung line back to rest.
      settle.current = setTimeout(() => {
        pinching.current = false;
        setHeldLine(null);
        publishTops();
        step("laidOut");
      }, SETTLE_AFTER_PINCH_MS);
      if (sung) return;
      stopResume();
      if (!isPlayheadLive()) return;
      resume.current = setTimeout(() => {
        if (isPlayheadLive()) step("resumeDue");
      }, RESUME_FOLLOW_MS);
    },
    [publishTops, step, stopResume],
  );

  // Stable across selections, so only the lines whose selection changed render again.
  const pick = useRef(picking?.onTap);
  useEffect(() => {
    pick.current = picking?.onTap;
  });
  const onPick = useCallback((at: number) => pick.current?.(at), []);

  return (
    <PinchableLyrics
      scale={scale}
      scroll={scroll}
      sungTop={sungTop}
      sungBottom={sungBottom}
      sungLine={sungMark}
      linesTop={linesTop}
      onPinchStart={onPinchStart}
      onPinchEnd={onPinchEnd}
      style={{ flex: 1 }}
      showsVerticalScrollIndicator={false}
      onLayout={(event) => setHeight(event.nativeEvent.layout.height)}
      onScroll={(event) => {
        scrollOffset.current = event.nativeEvent.contentOffset.y;
      }}
      scrollEventThrottle={16}
      // Lines laid out (or the view resized): put the sung line in place without a slide.
      onContentSizeChange={(_, nextHeight) => {
        contentHeight.current = nextHeight;
        const correction = pendingScrollCorrection.current;
        pendingScrollCorrection.current = null;
        if (correction !== null) {
          const corrected = lyricAnchorScrollOffset({
            previousLineY: correction.previousY,
            nextLineY: correction.nextY,
            lineHeight: correction.lineHeight,
            scrollOffset: scrollOffset.current,
            viewportHeight: height,
            contentHeight: nextHeight,
          });
          if (corrected !== null) {
            scrollOffset.current = corrected;
            scrollLyricsTo(scroll, corrected, false);
          }
        }
        step("laidOut");
      }}
      onScrollBeginDrag={() => {
        stopResume();
        step("fingerDown");
      }}
      onScrollEndDrag={() => {
        stopResume();
        if (!isPlayheadLive()) return;
        resume.current = setTimeout(() => {
          if (isPlayheadLive()) step("resumeDue");
        }, RESUME_FOLLOW_MS);
      }}
      contentContainerStyle={{ paddingTop: CELL * 2, paddingBottom: height * (1 - ANCHOR) }}
    >
      {/* Above the lines, so their offsets (where they rest) count them in. */}
      <KeptSize over>
        <LyricsNotes
          {...{
            about,
            loadingNote,
            noInsights,
            failed,
            retryGenius,
            translation,
            retryTranslation,
          }}
        />
      </KeptSize>
      {lines.map((line, at) => (
        <SyncedLine
          // Lines never reorder; a time can't repeat, as Core merges lines that share one.
          key={line.timeMs}
          line={line}
          index={at}
          current={at === index}
          karaoke={karaoke}
          dimTone={dimTone}
          picking={isPicking}
          selected={picking?.isSelected(at) ?? false}
          {...translations[at]!}
          highlights={placed?.lines[at] ?? NO_HIGHLIGHTS}
          glow={glows.get(at)}
          away={away.has(at)}
          verse={(annotations?.lines[at]?.length ?? 0) > 0 ? notes.source : undefined}
          onHold={notes.hold}
          onSeek={onSeek}
          onPick={onPick}
          onLayoutLine={onLayoutLine}
          onLineRef={picking?.registerLine}
          marked={at === markedAt}
          sungMark={sungMark}
          sizes={sizes}
        />
      ))}
      {!isPicking && annotations !== null && (
        <Animated.View entering={moving ? enterContent : undefined}>
          <KeptSize>
            <MoreInsights referents={annotations.unplaced} />
          </KeptSize>
        </Animated.View>
      )}
    </PinchableLyrics>
  );
}

/** A line of unsynced lyrics that a hold may lift into its note. */
function VerseText({
  source,
  index,
  ...text
}: ComponentProps<typeof Text<"title2">> & { source: VerseSource | undefined; index: number }) {
  return <Text {...useVerseText(source, index)} {...text} />;
}

/**
 * Unsynced lyrics: the words as tagged, to scroll through at your own pace,
 * each line's translation under it while translation is on, and Genius's
 * annotated fragments on a soft backdrop (a long press on the line opens its
 * annotations). While
 * Share picks lines each is a tap target, the selected ones in ink on a
 * faint backdrop and the rest in graphite, without highlights.
 */
function UnsyncedLyrics({
  lines,
  picking,
  translation,
  retryTranslation,
  about,
  loadingNote,
  noInsights,
  failed,
  retryGenius,
  annotations,
  scale,
}: {
  lines: readonly string[];
} & LyricsInsightsProps) {
  const { strings } = useLocalisation();
  const moving = useContext(LyricsMoving);
  const scroll = useAnimatedRef<Animated.ScrollView>();
  const linesTop = useSharedValue(0);
  const sizes = useLyricsScaleStyles(scale);
  const notes = useVerseNotes({
    lyrics: lines,
    annotations: picking === null ? annotations : null,
    viewport: scroll,
    size: () => LINE_FONT.fontSize * scale.get(),
  });
  const places = useRef<{ readonly y: number; readonly height: number }[]>([]);
  const top = useRef(0);
  const height = useRef(0);
  const glows = useHighlightFade(picking === null ? annotations : null, moving, (line) =>
    lineInSight(places.current[line], top.current, height.current),
  );
  return (
    <PinchableLyrics
      scale={scale}
      scroll={scroll}
      sungTop={null}
      linesTop={linesTop}
      style={{ flex: 1 }}
      showsVerticalScrollIndicator={false}
      contentContainerStyle={{ paddingTop: CELL * 2, paddingBottom: CELL * 6 }}
      onLayout={(event) => {
        height.current = event.nativeEvent.layout.height;
      }}
      onScroll={(event) => {
        top.current = event.nativeEvent.contentOffset.y;
      }}
      scrollEventThrottle={16}
    >
      <KeptSize over>
        <LyricsNotes
          {...{
            about,
            loadingNote,
            noInsights,
            failed,
            retryGenius,
            translation,
            retryTranslation,
          }}
        />
      </KeptSize>
      {/* What a pinch resizes starts here; what's above keeps its size. */}
      <View onLayout={(event) => linesTop.set(event.nativeEvent.layout.y)} />
      {lines.map((line, at) => {
        if (line === "") {
          // A blank line between stanzas.
          return (
            <Animated.View
              key={at}
              layout={moving ? rowTransition : undefined}
              style={sizes.stanzaGap}
            />
          );
        }
        const under = lineTranslation(translation, at, line);
        if (picking === null) {
          const highlights = annotations?.lines[at] ?? NO_HIGHLIGHTS;
          const glow = glows.get(at);
          const style = [
            LINE_INSET,
            (under.translating || under.translation !== null) && { paddingBottom: CELL },
          ];
          const shown = (
            <>
              <View>
                {glow && <HighlightsPassing text={line} glow={glow} style={sizes.words} />}
                <VerseText
                  source={highlights.length > 0 ? notes.source : undefined}
                  index={at}
                  verbatim
                  variant="title2"
                  weight={500}
                  animated
                  style={[sizes.words, notes.away.has(at) && AWAY]}
                >
                  <HighlightedLine
                    text={line}
                    highlights={highlights}
                    bare={glow?.arriving ?? false}
                  />
                </VerseText>
              </View>
              <LineTranslation loading={under.translating}>
                {under.translation !== null ? (
                  <Text verbatim variant="body" tone="secondary" animated style={sizes.translation}>
                    {under.translation}
                  </Text>
                ) : under.translating ? (
                  <TranslationSkeleton at={at} sizes={sizes} />
                ) : null}
              </LineTranslation>
            </>
          );
          // A tap can't seek here, so only a line with highlights takes a touch: a long press.
          const touched = highlights.length > 0;
          return (
            <Animated.View
              key={at}
              layout={moving ? rowTransition : undefined}
              onLayout={({ nativeEvent: { layout } }) => {
                places.current[at] = layout;
              }}
            >
              {!touched ? (
                <View style={style}>{shown}</View>
              ) : (
                <Press
                  verbatim
                  accessibilityLabel={
                    under.translation === null ? line : `${line}. ${under.translation}`
                  }
                  accessibilityHint={strings.playbackText.longPressForGeniussAnnotations}
                  {...lineAnnotations(highlights, () => notes.hold(at))}
                  depth={0.015}
                  style={style}
                >
                  {shown}
                </Press>
              )}
            </Animated.View>
          );
        }
        const selected = picking.isSelected(at);
        return (
          <Animated.View
            key={at}
            ref={(view: ComponentRef<typeof View> | null) => picking.registerLine(at, view)}
            layout={moving ? rowTransition : undefined}
          >
            <Press
              verbatim
              accessibilityRole="button"
              accessibilityLabel={line}
              accessibilityHint={strings.playbackText.selectsThisLineToShare}
              accessibilityState={{ selected }}
              onPress={() => picking.onTap(at)}
              depth={0.015}
              style={[
                LINE_INSET,
                { minHeight: CELL * 6, justifyContent: "center" },
                under.translation !== null && { paddingBottom: CELL },
              ]}
            >
              <PickedGround picked={selected} />
              <Text
                verbatim
                variant="title2"
                weight={500}
                tone={selected ? "foreground" : "secondary"}
                animated
                style={sizes.words}
              >
                {line}
              </Text>
              {under.translation !== null && (
                <Text verbatim variant="body" tone="secondary" animated style={sizes.translation}>
                  {under.translation}
                </Text>
              )}
            </Press>
          </Animated.View>
        );
      })}
      {picking === null && annotations !== null && (
        <Animated.View entering={moving ? enterContent : undefined}>
          <KeptSize>
            <MoreInsights referents={annotations.unplaced} />
          </KeptSize>
        </Animated.View>
      )}
    </PinchableLyrics>
  );
}

/**
 * Translate, beside Share: turns translation into the phone's language on
 * and off, for every song until it's turned off. Teal while on, graphite
 * while off.
 */
function TranslateButton({ on, onPress }: { on: boolean; onPress: () => void }) {
  const { strings } = useLocalisation();
  return (
    <IconButton
      icon={IconLanguage}
      label={strings.playbackText.translateLyrics}
      accessibilityRole="switch"
      accessibilityState={{ checked: on }}
      tone={on ? "accent" : "secondary"}
      onPress={onPress}
    />
  );
}

/** The row above the lyrics while Share picks lines: Cancel, how many, and Next. */
function PickingBar({
  count,
  onCancel,
  onNext,
}: {
  count: number;
  onCancel: () => void;
  onNext: () => void;
}) {
  const { strings } = useLocalisation();
  const picked =
    count === 0
      ? strings.playbackText.selectUpToValueLines(MAX_SHARED_LYRIC_LINES)
      : strings.playbackText.valueOfValue(count, MAX_SHARED_LYRIC_LINES);
  return (
    <View
      className="flex-row items-center justify-between"
      style={{ minHeight: grid.row + CELL * 2, gap: CELL }}
    >
      <TextButton label={strings.playbackText.cancel} onPress={onCancel} />
      <View className="flex-1">
        <MotionSwap swapKey={picked} align="center" wraps>
          <Text
            variant="subheadline"
            tone="secondary"
            className="text-center"
            accessibilityLiveRegion="polite"
          >
            {picked}
          </Text>
        </MotionSwap>
      </View>
      <TextButton label={strings.playbackText.next} onPress={onNext} disabled={count === 0} />
    </View>
  );
}

/**
 * Where the Lyrics view has no lyrics to scroll (a search's state, none
 * found): a drag down drags the sheet, and a drag up raises Related, as from
 * the rest of the player.
 */
function StillArea({ children }: { children: ReactNode }) {
  return (
    <RelatedRiseArea style={{ flex: 1 }}>
      <DismissArea style={{ flex: 1 }}>{children}</DismissArea>
    </RelatedRiseArea>
  );
}

/** How wide each placeholder line of the skeleton is, as a share of the view: ragged, as lyrics are. */
const SKELETON_LINES = ["72%", "58%", "84%", "46%", "66%", "78%", "52%", "70%"] as const;

/**
 * Placeholder lyric lines while a song's lyrics are searched online,
 * each as tall as a line of lyrics. It holds still, as the mixes' skeleton
 * does: a pulse would re-blur the glass on every frame.
 */
function LyricsSkeleton() {
  const { strings } = useLocalisation();
  return (
    <StillArea>
      <View
        accessible
        accessibilityLabel={strings.playbackText.searchingForLyrics}
        accessibilityState={{ busy: true }}
        style={{ paddingTop: CELL * 2 }}
      >
        {SKELETON_LINES.map((width, at) => (
          // A title2 line (global.css's 28 line height) with a lyric line's padding.
          <View key={at} style={{ paddingVertical: CELL }}>
            <SkeletonLine lineHeight={28} width={width} />
          </View>
        ))}
      </View>
    </StillArea>
  );
}

/** What the Lyrics view shows: lyrics (or a Library file's none), or an online search's state. */
type Shown = LibraryLyricsShown | Exclude<NonDLyricsShown, { kind: "lyrics" }>;

/** The lyrics themselves, the search's skeleton, or the empty state. */
function LyricsBody({
  shown,
  song,
  karaoke,
  dimTone,
  picking,
  retry,
  translation,
  retryTranslation,
  about,
  loadingNote,
  noInsights,
  failed,
  retryGenius,
  annotations,
  scale,
}: {
  shown: Shown | null;
  song: string | null;
  karaoke: boolean;
  dimTone: string;
  retry: () => void;
} & LyricsInsightsProps) {
  const { strings } = useLocalisation();
  // Reading takes a moment; an empty field avoids flashing the empty state.
  if (shown === null) {
    return (
      <StillArea>
        <View className="flex-1" />
      </StillArea>
    );
  }

  switch (shown.kind) {
    case "synced":
      return (
        <SyncedLyrics
          // Each song opens afresh, placing its sung line without a slide.
          key={song}
          lines={shown.lines}
          karaoke={karaoke}
          dimTone={dimTone}
          picking={picking}
          translation={translation}
          retryTranslation={retryTranslation}
          about={about}
          loadingNote={loadingNote}
          noInsights={noInsights}
          failed={failed}
          retryGenius={retryGenius}
          annotations={annotations}
          scale={scale}
        />
      );
    case "unsynced":
      return (
        <UnsyncedLyrics
          // Each song opens at its top.
          key={song}
          lines={shown.lines}
          picking={picking}
          translation={translation}
          retryTranslation={retryTranslation}
          about={about}
          loadingNote={loadingNote}
          noInsights={noInsights}
          failed={failed}
          retryGenius={retryGenius}
          annotations={annotations}
          scale={scale}
        />
      );
    case "searching":
      return <LyricsSkeleton />;
    case "none":
      return (
        <StillArea>
          <EmptyState
            icon={IconQuoteOff}
            title={strings.playbackText.noLyrics}
            message={
              strings.playbackText.addLyricsToThisSongsTagsOrPutAnLrcFileWithTheSameNameBesideIt
            }
          />
        </StillArea>
      );
    case "off":
      return (
        <StillArea>
          <EmptyState
            icon={IconQuoteOff}
            title={strings.playbackText.noLyrics}
            message={
              strings.playbackText.turnOnFixSongsOnlineInSettingsLyricsAndTagsToFindThisSongsLyrics
            }
          />
        </StillArea>
      );
    case "notFound":
      return (
        <StillArea>
          <EmptyState
            icon={IconQuoteOff}
            title={strings.playbackText.noLyricsFound}
            message={strings.playbackText.waveCouldntFindLyricsForThisSongOnline}
          />
        </StillArea>
      );
    case "failed":
      return (
        <StillArea>
          <EmptyState
            icon={IconQuoteOff}
            title={strings.playbackText.couldntSearchForLyrics}
            message={strings.playbackText.checkYourConnectionAndTryAgain}
            action={<TextButton label={strings.playbackText.tryAgain} onPress={retry} />}
          />
        </StillArea>
      );
  }
}

type Item = NonNullable<PlaybackState["item"]>;

/**
 * The Lyrics view under what's playing, for the Library track's [file] (a
 * Library song's, or a streamed song's downloaded since it was queued;
 * searched online when it has no lyrics, `useLibraryLyrics`), or, with no
 * file, for the non-D song [nonDTrackId] (null while it waits for the
 * Library to be read), whose lyrics are searched online
 * (`useNonDLyrics`): synced lyrics that follow the song,
 * unsynced lyrics as text, a skeleton while it searches, or an empty state
 * when the song has none. A song with lyrics gets Share, which picks up to
 * five lines (Core's `tapLyricLine`), then Next previews them as a card
 * (`LyricCardPreview`) in the cover's colours, and Translate, which puts
 * each line's translation into the phone's language under it
 * (`useLyricsTranslation`) until it's turned off. Above the lyrics, Genius's
 * About card (`useGenius`, `GeniusAbout`) once its answer comes, and on them
 * its annotated fragments, those not found under the last line
 * (`placeGeniusReferents`, `GeniusAnnotations`).
 */
export function LyricsView({
  file,
  nonDTrackId,
  item,
  palette,
  gradient,
  inSight,
  onShowPlayer,
}: {
  file: LibraryFile | null;
  nonDTrackId: string | null;
  item: Item;
  palette: ArtworkPalette | null;
  gradient: GroundGradient;
  /** Whether the lyrics are the screen on show, not behind the Queue, Related or a closed player. */
  inSight: boolean;
  onShowPlayer: () => void;
}) {
  const { strings } = useLocalisation();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const foreground = useThemeColor("foreground");
  const dimTone = useMemo(
    () =>
      withOpacity(
        foreground,
        lyricsDimOpacity(
          gradient.map((stop) => stop.color),
          foreground,
        ),
      ),
    [gradient, foreground],
  );
  const reduced = useReducedMotion();
  const moving = inSight && !reduced;
  const arrival = useLyricsArrival();
  const path = file?.path ?? null;
  const library = useLibraryLyrics(file?.id ?? null, path);
  const nonD = useNonDLyrics(file === null ? nonDTrackId : null);
  const shown: Shown | null =
    nonD.shown === null
      ? library.shown
      : nonD.shown.kind === "lyrics"
        ? nonD.shown.lyrics
        : nonD.shown;
  const lyrics =
    shown !== null && (shown.kind === "synced" || shown.kind === "unsynced") ? shown : null;
  const lines = useMemo(() => shareableLyricLines(lyrics), [lyrics]);
  // The song whose lines are picked: its file, or a non-D song's track id.
  const song = path ?? nonDTrackId;
  const translationOn = useLyricsTranslationOn();
  const karaokeOn = useKaraokeOn();
  // One size for every song: it outlives each song's lyrics.
  const scale = useLyricsScaleValue();
  // A Library track by its id, a non-D song by its track id: its saved translation's and Genius answer's key.
  const translationSong =
    file !== null ? `library:${file.id}` : nonDTrackId === null ? null : `track:${nonDTrackId}`;
  const genius = useGenius(translationSong, item.title ?? "", item.artist ?? "", lyrics !== null);
  const about = genius?.state === "settled" ? genius.about : null;
  const loadingNote = genius?.state === "loading" && genius.showNote;
  const noInsights = genius?.state === "settled" && genius.noInsights;
  const failed = genius?.state === "settled" && genius.failed;
  const retryGenius = genius?.state === "settled" ? genius.retry : () => {};
  const referents = genius?.state === "settled" ? genius.referents : null;
  // Where Genius's fragments sit on these lines; recomputed only when the lyrics or the answer change.
  const annotations = useMemo(
    () =>
      lyrics === null || referents === null || referents.length === 0
        ? null
        : placeGeniusReferents(
            lyrics.kind === "synced" ? lyrics.lines.map((line) => line.text) : lyrics.lines,
            referents,
          ),
    [lyrics, referents],
  );
  // Only lyrics with words to share have words to translate.
  const translation = useLyricsTranslation(
    translationSong,
    lines === null ? null : lyrics,
    translationOn,
  );
  // The lines picked for that song; another song's lyrics start afresh.
  const [picked, setPicked] = useState<{
    readonly song: string | null;
    readonly selection: LyricSelection | null;
  } | null>(null);
  const isPicking = picked !== null && picked.song === song && lines !== null;
  const selection = isPicking ? picked.selection : null;
  const artworkMotionRef = useRef<ComponentRef<typeof View> | null>(null);
  const artworkMotionRect = useRef<ReturnType<typeof measureRectNow>>(undefined);
  const lineMotionRefs = useRef<Array<ComponentRef<typeof View> | null>>([]);
  const registerArtwork = useCallback((view: ComponentRef<typeof View> | null) => {
    artworkMotionRef.current = view;
    if (view !== null) artworkMotionRect.current = measureRectNow(view);
  }, []);
  const registerLine = useCallback((index: number, view: ComponentRef<typeof View> | null) => {
    lineMotionRefs.current[index] = view;
  }, []);

  // Back leaves picking (the card's preview, over it, takes Back first).
  useEffect(() => {
    if (!isPicking) return undefined;
    return addScreenBackHandler(() => {
      setPicked(null);
      return true;
    });
  }, [isPicking]);

  // Leaving the lyrics (another view, Now Playing closing) closes the card too.
  useEffect(() => closeLyricCard, []);

  const onTap = useCallback(
    (index: number) => {
      if (lines === null) return;
      const tap = tapLyricLine(lines, selection, index);
      if (!tap.accepted) {
        // It would break the block or go past five lines.
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        return;
      }
      void Haptics.selectionAsync();
      setPicked({ song, selection: tap.selection });
    },
    [lines, selection, song],
  );

  const picking = useMemo<Picking | null>(
    () =>
      isPicking && lines !== null
        ? {
            isSelected: (at) => isLyricLineSelected(lines, selection, at),
            onTap,
            registerLine,
          }
        : null,
    [isPicking, lines, selection, onTap, registerLine],
  );

  const shared = lines === null ? [] : sharedLyricLines(lines, selection);

  const next = (): void => {
    if (shared.length === 0) return;
    const artwork = measureRectNow(artworkMotionRef.current) ?? artworkMotionRect.current;
    const selected =
      lines === null
        ? []
        : lines.flatMap((_, index) =>
            isLyricLineSelected(lines, selection, index) ? [index] : [],
          );
    const measured = selected.map((index) => measureRectNow(lineMotionRefs.current[index]));
    const source =
      artwork !== undefined && measured.every((rect) => rect !== undefined)
        ? { artwork, lines: measured as NonNullable<(typeof measured)[number]>[] }
        : undefined;
    const motion =
      source !== undefined &&
      lyricMotionRectsVisible(source, {
        left: 0,
        top: 0,
        right: windowWidth,
        bottom: windowHeight,
      })
        ? source
        : undefined;
    openLyricCard({
      title: item.title ?? strings.playbackText.unknownTitle,
      artist: item.artist ?? strings.playbackText.unknownArtist,
      album: item.album,
      artworkUri: item.artworkUri ?? undefined,
      lines: shared,
      colours: lyricCardColours(palette),
      ...(motion === undefined ? {} : { motion }),
    });
  };

  return (
    <View className="flex-1">
      <KaraokeScreenOn inSight={inSight} synced={shown?.kind === "synced"} />
      {/* Not the lyrics: a drag up here raises Related, as from the rest of the player. */}
      <RelatedRiseArea>
        <DismissArea>
          <MotionSlot active={moving} swapKey={isPicking ? "picking" : "track"}>
            {isPicking ? (
              <PickingBar count={shared.length} onCancel={() => setPicked(null)} onNext={next} />
            ) : (
              <View className="flex-row items-center">
                <View className="flex-1">
                  <TrackHeader
                    item={item}
                    onShowPlayer={onShowPlayer}
                    artworkRef={registerArtwork}
                    animateChange={moving}
                    flight={LYRICS_FLIGHT}
                  />
                </View>
                <Animated.View style={arrival.buttons}>
                  <Crossfade
                    active={moving}
                    swapKey={
                      lines === null ? "none" : shown?.kind === "synced" ? "synced" : "plain"
                    }
                    duration={MOTION_MS.tabSwitch}
                  >
                    {lines !== null && (
                      // The icon's 48dp target reaches past the margin, so the glyph lines up with it.
                      <View className="flex-row" style={{ marginRight: -12 }}>
                        {shown?.kind === "synced" && (
                          <IconButton
                            icon={IconMicrophone2}
                            label={strings.playbackText.karaoke}
                            accessibilityRole="switch"
                            accessibilityState={{ checked: karaokeOn }}
                            tone={karaokeOn ? "accent" : "secondary"}
                            onPress={() => setKaraokeOn(!karaokeOn)}
                          />
                        )}
                        <TranslateButton
                          on={translationOn}
                          onPress={() => setLyricsTranslationOn(!translationOn)}
                        />
                        <IconButton
                          icon={IconShare3}
                          label={strings.playbackText.shareLyrics}
                          onPress={() => setPicked({ song, selection: null })}
                        />
                      </View>
                    )}
                  </Crossfade>
                </Animated.View>
              </View>
            )}
          </MotionSlot>
        </DismissArea>
      </RelatedRiseArea>
      <LyricsMoving value={moving}>
        <Animated.View className="flex-1" style={arrival.lines}>
          <LayoutAnimationConfig skipEntering>
            <Animated.View
              className="flex-1"
              key={`${song} ${shown?.kind ?? "reading"}`}
              entering={moving ? enterContent : undefined}
              exiting={moving ? leaveContent : undefined}
            >
              <LyricsBody
                shown={shown}
                song={song}
                dimTone={dimTone}
                karaoke={karaokeOn}
                picking={picking}
                retry={nonD.shown === null ? library.retry : nonD.retry}
                translation={translation.shown}
                retryTranslation={translation.retry}
                about={about}
                loadingNote={loadingNote}
                noInsights={noInsights}
                failed={failed}
                retryGenius={retryGenius}
                annotations={annotations}
                scale={scale}
              />
            </Animated.View>
          </LayoutAnimationConfig>
        </Animated.View>
      </LyricsMoving>
    </View>
  );
}
