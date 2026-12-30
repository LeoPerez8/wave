import { useLocalisation } from "@/localisation/localisation";
import IconStarFilled from "@tabler/icons-react-native/IconStarFilled";
import {
  coverDoubleTap,
  createCoverTaps,
  type CoverDoubleTap,
  type CoverTaps,
  MOTION_MS,
  SPRINGS,
} from "@wave/core";
import * as Haptics from "expo-haptics";
import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { AccessibilityInfo, View } from "react-native";
import Animated, {
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";

import { FavoriteSparks } from "./FavoriteSparks";
import { useReducedMotion } from "@/motion/motionDuration";
import { Press } from "@/motion/Press";
import { togglePlayPause } from "@/playback/actions";
import { holdPlayingActionsWithoutSlots } from "@/playback/holdPlayingActions";
import { playbackState } from "@/playback/Player";
import { useThemeColor } from "@/theme/useThemeColor";

import { useFollowWhileShown } from "./closedFollow";

/** The star's size against the cover's side. */
const STAR_SCALE = 0.28;

/** How far the cover steps back while paused. */
const PAUSED_SCALE = 0.92;

type Props = {
  /** The cover's own scale, which this steps back while paused; its shadow follows it. */
  step: SharedValue<number>;
  /** The cover's side, in dp. */
  size: number;
  /** Whether Now Playing is in sight: a closed sheet follows no play or pause. */
  shown: boolean;
  /** The network holds the song up: it isn't paused, so the cover keeps its full size. */
  heldUp: boolean;
  /** Whether the song playing is in Favorites, and whether it can be starred yet. */
  starred: boolean;
  canStar: boolean;
  /** Adds the song playing to Favorites, as its menu's Favorite does. */
  addFavorite: () => void;
  children: ReactNode;
};

/**
 * Now Playing's cover as a control, while Cover gestures is on (story 38a, #2347): a tap plays
 * or pauses (the cover steps back while paused, the tap's feedback), a double-tap adds the song
 * to Favorites with a star over the cover and a light haptic tick, and on a favorite only shows
 * the star (Core's `createCoverTaps` and `coverDoubleTap`). A hold opens the playing song's
 * card without the slots' actions, as Now Playing's play/pause held before. A drag down still
 * closes Now Playing: the sheet's drag takes the touch from the press. Screen readers get
 * play/pause as the activate action, and Favorite and Song actions as custom ones.
 */
export function CoverPress({
  step,
  size,
  shown,
  heldUp,
  starred,
  canStar,
  addFavorite,
  children,
}: Props) {
  const { strings } = useLocalisation();
  const highlight = useThemeColor("highlight");
  const reduceMotion = useReducedMotion();
  const playing = useFollowWhileShown(
    playbackState.subscribe,
    () => playbackState.get().playWhenReady,
    shown,
  );
  const sparks = useRef<() => void>(null);
  const opacity = useSharedValue(0);
  const scale = useSharedValue(1);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Held up by the network, the song isn't paused: the cover stays at its full size.
  const fullSize = playing || heldUp;
  // Whether the cover has been in sight since it last came back: a play or pause while the
  // player was hidden doesn't spring once it shows again. Hidden behind the Queue or Lyrics
  // (`Activity`), the cover's effects are torn down, so it reads as out of sight.
  const inSight = useRef(false);
  useLayoutEffect(
    () => () => {
      inSight.current = false;
    },
    [],
  );
  useEffect(() => {
    const to = fullSize ? 1 : PAUSED_SCALE;
    step.set(reduceMotion || !inSight.current || !shown ? to : withSpring(to, SPRINGS.step));
    inSight.current = shown;
  }, [fullSize, reduceMotion, step, shown]);
  const coverStyle = useAnimatedStyle(() => ({ transform: [{ scale: step.get() }] }));

  // The double-tap acts on the song as it is when the taps land.
  const latest = useRef({ starred, canStar, addFavorite, reduceMotion });
  useEffect(() => {
    latest.current = { starred, canStar, addFavorite, reduceMotion };
  });

  const showStar = (): void => {
    if (hideTimer.current !== null) clearTimeout(hideTimer.current);
    // Under reduce motion the star just appears and disappears.
    const still = latest.current.reduceMotion;
    if (still) {
      opacity.set(1);
      scale.set(1);
    } else {
      opacity.set(
        withTiming(1, { duration: MOTION_MS.coverStar, reduceMotion: ReduceMotion.Never }),
      );
      sparks.current?.();
      scale.set(0.6);
      scale.set(withSpring(1, { ...SPRINGS.pop, reduceMotion: ReduceMotion.Never }));
    }
    hideTimer.current = setTimeout(() => {
      hideTimer.current = null;
      opacity.set(
        still
          ? 0
          : withTiming(0, { duration: MOTION_MS.starFade, reduceMotion: ReduceMotion.Never }),
      );
    }, MOTION_MS.starHold);
  };

  /** Runs a double-tap; says what it did. */
  const doubleTap = (): CoverDoubleTap => {
    const { starred: on, canStar: can, addFavorite: add } = latest.current;
    const outcome = coverDoubleTap({ starred: on, canStar: can });
    if (outcome === "none") return outcome;
    if (outcome === "favorite") add();
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    showStar();
    return outcome;
  };
  const latestDoubleTap = useRef(doubleTap);
  useEffect(() => {
    latestDoubleTap.current = doubleTap;
  });

  // Told apart while the cover shows; a tap still waiting, or a star still showing,
  // ends with it (hidden behind the Queue or Lyrics, the switch turned off, or gone).
  const taps = useRef<CoverTaps | null>(null);
  useEffect(() => {
    // The QR keeps the picture mounted beneath it, but a pending tap belongs to the cover.
    if (!shown) return undefined;
    const cover = createCoverTaps({
      schedule: (ms, run) => {
        const timer = setTimeout(run, ms);
        return () => clearTimeout(timer);
      },
      onTap: () => void togglePlayPause(),
      onDoubleTap: () => void latestDoubleTap.current(),
    });
    taps.current = cover;
    return () => {
      cover.cancel();
      taps.current = null;
      if (hideTimer.current !== null) clearTimeout(hideTimer.current);
      hideTimer.current = null;
      opacity.set(0);
    };
  }, [opacity, shown]);

  const starStyle = useAnimatedStyle(() => ({
    opacity: opacity.get(),
    transform: [{ scale: scale.get() }],
  }));

  return (
    <Press
      // The step back while paused is the feedback: the cover doesn't sink or dim on a press.
      motion="none"
      // Its hold opens the song's sheet over a plain veil: the cover isn't lifted out of it.
      menuHighlight={false}
      accessibilityRole="button"
      accessibilityLabel={strings.playbackText.cover}
      accessibilityHint={
        playing ? strings.playbackText.pausesTheSong : strings.playbackText.playsTheSong
      }
      accessibilityActions={[
        {
          name: "activate",
          label: playing ? strings.playbackText.pause : strings.playbackText.play,
        },
        { name: "favorite", label: strings.playbackText.favorite },
        { name: "songActions", label: strings.playbackText.songActions },
      ]}
      onAccessibilityAction={({ nativeEvent }) => {
        if (nativeEvent.actionName === "activate") void togglePlayPause();
        if (nativeEvent.actionName === "songActions") holdPlayingActionsWithoutSlots();
        if (nativeEvent.actionName === "favorite") {
          const outcome = doubleTap();
          if (outcome !== "none")
            AccessibilityInfo.announceForAccessibility(
              outcome === "favorite"
                ? strings.playbackText.addedToFavorites
                : strings.playbackText.inFavorites,
            );
        }
      }}
      onPress={() => taps.current?.tap()}
      onLongPress={() => {
        // A tap still waiting is part of this touch's gesture: the hold wins.
        taps.current?.cancel();
        holdPlayingActionsWithoutSlots();
      }}
      style={{ width: size, height: size }}
    >
      <Animated.View style={coverStyle}>{children}</Animated.View>
      <View
        pointerEvents="none"
        className="absolute inset-0 items-center justify-center"
        importantForAccessibility="no-hide-descendants"
      >
        {shown && !reduceMotion && <FavoriteSparks ref={sparks} color={highlight} cover />}
        <Animated.View style={starStyle}>
          <IconStarFilled size={Math.round(size * STAR_SCALE)} color={highlight} />
        </Animated.View>
      </View>
    </Press>
  );
}
