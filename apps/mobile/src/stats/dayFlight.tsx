import { MOTION_MS, type OverlayRect } from "@wave/core";
import { useWindowDimensions } from "react-native";
import Animated, { useAnimatedStyle } from "react-native-reanimated";

import { historySubject } from "@/library/routes";
import { inSight, samePlace, startSceneFlight, useSceneProgress } from "@/motion/flightScene";

import { dayAt } from "./dayPath";

function DayScene({ from, colour }: { from: OverlayRect; colour: string }) {
  const progress = useSceneProgress();
  const { width, height } = useWindowDimensions();
  const grows = useAnimatedStyle(() => dayAt(progress.get(), from, width, height));
  return <Animated.View style={[{ position: "absolute", backgroundColor: colour }, grows]} />;
}

/**
 * Opens the square at [place], in its [colour], into Listening History at the play [id]. Back
 * closes it into the same square while that is still where it was.
 */
export const startDayFlight = (
  id: number,
  place: () => OverlayRect | undefined,
  colour: string,
): void => {
  const from = place();
  if (from === undefined || !inSight(from)) return;
  startSceneFlight(historySubject(id), {
    ms: MOTION_MS.dayToHistory,
    still: () => samePlace(place(), from),
    draw: () => <DayScene from={from} colour={colour} />,
  });
};
