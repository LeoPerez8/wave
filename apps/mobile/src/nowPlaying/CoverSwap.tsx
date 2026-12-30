import { MOTION_MS } from "@wave/core";
import { useState, type ReactNode } from "react";
import Animated, {
  FadeIn,
  FadeOut,
  LayoutAnimationConfig,
  ReduceMotion,
} from "react-native-reanimated";

import { LiquidSwap } from "@/motion/Liquid";
import { useReducedMotion } from "@/motion/motionDuration";
import { mixState } from "@/playback/mix";
import { playbackState } from "@/playback/Player";

import { useFollowWhileShown } from "./closedFollow";

/** The longest the covers fade with a crossfade, however long the songs overlap. */
const MIX_MS = 2000;

/**
 * The player's cover turning into the next song's: with the crossfade that brought it, or in the
 * ordinary liquid. It follows playback itself, so a mix or a pause renders neither cover.
 */
export function CoverSwap({
  song,
  order,
  shown,
  children,
}: {
  /** The player item whose cover it is. */
  song: string;
  order: number;
  shown: boolean;
  children: ReactNode;
}) {
  const reduceMotion = useReducedMotion();
  const mix = useFollowWhileShown(mixState.subscribe, mixState.get, shown);
  const playing = useFollowWhileShown(
    playbackState.subscribe,
    () => playbackState.get().isPlaying,
    shown,
  );
  const arrived = mix?.itemId === song;
  // Only a mix's change draws the cover anew: any other lands in place.
  const [faded, setFaded] = useState(0);
  if (reduceMotion && arrived && faded !== mix.startedAt) setFaded(mix.startedAt);
  if (shown && reduceMotion) {
    const duration = mix === null ? 0 : Math.min(mix.overlapMs, MIX_MS);
    return (
      <LayoutAnimationConfig skipEntering>
        <Animated.View
          key={faded}
          style={{ flex: 1 }}
          entering={
            arrived && duration > 0
              ? FadeIn.duration(duration).reduceMotion(ReduceMotion.Never)
              : undefined
          }
          // The mix is told before its song shows, so the cover leaving already knows to fade.
          exiting={
            !arrived && duration > 0
              ? FadeOut.duration(duration).reduceMotion(ReduceMotion.Never)
              : undefined
          }
        >
          {children}
        </Animated.View>
      </LayoutAnimationConfig>
    );
  }
  return (
    <LiquidSwap
      identity={song}
      order={order}
      durationMs={MOTION_MS.artworkSwap}
      fill
      disabled={!shown}
      mix={arrived ? mix : undefined}
      held={!playing}
    >
      {children}
    </LiquidSwap>
  );
}
