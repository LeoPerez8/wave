import { Activity, useLayoutEffect, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { useAnimatedStyle } from "react-native-reanimated";

import { returnFlight } from "@/motion/flight";
import { useFlightHeading, useFlightProgress } from "@/motion/FlightLayer";
import { enterContent, leaveContent } from "@/motion/MotionSlot";
import { useReducedMotion } from "@/motion/motionDuration";

import type { NowPlayingView } from "./panelsTurned";
import { LYRICS_FLIGHT, playerDrawings } from "./playerCarry";
import { stretch } from "./playerMorphGeometry";

/** How far under their place the lyrics start, in dp. */
const LYRICS_RISE = 36;

/** What Lyrics has and the player doesn't, as it follows the cover in and out. */
export function useLyricsArrival() {
  const progress = useFlightProgress(LYRICS_FLIGHT, 1);
  const buttons = useAnimatedStyle(() => ({ opacity: stretch(progress.get(), 0.35, 1) }));
  const lines = useAnimatedStyle(() => ({
    opacity: stretch(progress.get(), 0.35, 1),
    transform: [{ translateY: LYRICS_RISE * (1 - stretch(progress.get(), 0.3, 1)) ** 3 }],
  }));
  return { buttons, lines };
}

const HIDDEN = {
  pointerEvents: "none",
  importantForAccessibility: "no-hide-descendants",
  accessibilityElementsHidden: true,
} as const;

/**
 * The player's page over its controls: the player or Lyrics. The cover and the two lines fly
 * between them (`playerCarry.tsx`), so both are drawn while they do, in one place; without a
 * flight one fades for the other. [inSight] false (Related over them) rests both.
 */
export function PlayerOrLyrics({
  view,
  inSight,
  player,
  lyrics,
  lyricsName,
}: {
  view: NowPlayingView;
  inSight: boolean;
  player: ReactNode;
  lyrics: ReactNode;
  lyricsName: string;
}) {
  const reduced = useReducedMotion();
  const heading = useFlightHeading(LYRICS_FLIGHT);
  const onLyrics = view === "lyrics";
  // Back on the player its places can be measured again only once this commit has laid it out.
  useLayoutEffect(() => {
    if (!onLyrics) returnFlight(LYRICS_FLIGHT, playerDrawings());
  }, [onLyrics]);
  const progress = useFlightProgress(LYRICS_FLIGHT, onLyrics || heading === "rest" ? 1 : 0);
  const fade = useAnimatedStyle(() => ({ opacity: 1 - stretch(progress.get(), 0, 0.4) }));
  const carried = heading !== "";
  return (
    <View className="flex-1">
      <Animated.View style={[StyleSheet.absoluteFill, fade]} {...(onLyrics ? HIDDEN : undefined)}>
        <Activity
          mode={inSight && (!onLyrics || heading === "to") ? "visible" : "hidden"}
          name="Player"
        >
          {player}
        </Activity>
      </Animated.View>
      {(onLyrics || heading === "from" || heading === "rest") && (
        <Animated.View
          style={StyleSheet.absoluteFill}
          entering={carried || reduced ? undefined : enterContent}
          exiting={heading === "from" || reduced ? undefined : leaveContent}
          {...(onLyrics ? undefined : HIDDEN)}
        >
          <Activity mode={inSight ? "visible" : "hidden"} name={lyricsName}>
            {lyrics}
          </Activity>
        </Animated.View>
      )}
    </View>
  );
}
