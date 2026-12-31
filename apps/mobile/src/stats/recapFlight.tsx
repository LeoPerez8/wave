import { MOTION_MS, RADIUS, recapId, type OverlayRect, type RecapPeriod } from "@wave/core";
import {
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentRef,
  type ReactElement,
} from "react";
import { View } from "react-native";
import Animated, { useAnimatedStyle, type SharedValue } from "react-native-reanimated";

import { recapSubject } from "@/library/routes";
import { canCarry, endFlight, flights, type FlightGoal } from "@/motion/flight";
import { useFlightAway } from "@/motion/FlightLayer";
import {
  inSight,
  landedInSight,
  samePlace,
  startSceneFlight,
  useSceneProgress,
} from "@/motion/flightScene";
import { measureRectNow } from "@/motion/measureRect";
import { sceneStep } from "@/motion/sceneStep";

import { preparedRecap } from "./preparedRecap";
import { RECAP_LANDS_AT, recapArtScale, recapCardAt } from "./recapPath";

/** The part that says where the first poster stands (`RecapStories`). */
export const POSTER_PART = "poster";

interface Card {
  readonly from: OverlayRect;
  readonly art: ReactElement;
  readonly words: ReactElement;
}

function RecapScene({ flight, card }: { flight: string; card: Card }) {
  const landing = useSyncExternalStore(
    flights.subscribe,
    () => flights.get().get(flight)?.parts[POSTER_PART],
  );
  if (landing === undefined || !canCarry(landing)) return null;
  return <GrowingCard {...card} to={landing.toNow} />;
}

function GrowingCard({ from, art, words, to }: Card & { to: SharedValue<FlightGoal> }) {
  const progress = useSceneProgress();
  const [width, height] = [from.right - from.left, from.bottom - from.top];
  const grows = useAnimatedStyle(() => recapCardAt(progress.get(), from, to.get(), RADIUS.recap));
  const covers = useAnimatedStyle(() => {
    const box = recapCardAt(progress.get(), from, to.get(), RADIUS.recap);
    return {
      left: (box.width - width) / 2,
      top: (box.height - height) / 2,
      transform: [{ scale: recapArtScale(box, from) }],
    };
  });
  const leaves = useAnimatedStyle(() => ({ opacity: 1 - sceneStep(progress.get(), 0, 0.3) }));
  return (
    <Animated.View style={[{ position: "absolute", overflow: "hidden" }, grows]}>
      <Animated.View style={[{ position: "absolute", width, height }, covers]}>{art}</Animated.View>
      <Animated.View style={[{ position: "absolute", width, height }, leaves]}>
        {words}
      </Animated.View>
    </Animated.View>
  );
}

/**
 * The flight from Home's card to its Recap's first poster. The card grows over the poster's whole
 * place and only then dissolves into it, so the two never show side by side. It leaves only with
 * the Recap already read, so the poster is ready under it. Closing from another poster closes as
 * usual.
 */
export function useRecapFlight(
  period: RecapPeriod,
  face: { readonly art: ReactElement; readonly words: ReactElement },
) {
  const card = useRef<ComponentRef<typeof View>>(null);
  const [flown, setFlown] = useState("");
  const away = useFlightAway(flown, "scene", "from");
  const fly = (): void => {
    const from = measureRectNow(card.current);
    if (from === undefined || !inSight(from) || preparedRecap(recapId(period)) === undefined)
      return;
    if (flights.get().has(flown)) endFlight(flown);
    const key = startSceneFlight(recapSubject(period), {
      ms: MOTION_MS.cardToPoster,
      // The posters are laid out a moment after their screen mounts. Home stays there until then.
      takeOffWithin: 400,
      landsAt: RECAP_LANDS_AT,
      still: (own) =>
        samePlace(measureRectNow(card.current), from) && landedInSight(own, POSTER_PART, false),
      draw: (own) => <RecapScene flight={own} card={{ from, ...face }} />,
      parts: {
        [POSTER_PART]: { draw: { shape: "transparent" }, from: { at: from } },
      },
    });
    if (key !== undefined) setFlown(key);
  };
  return { card, away, fly };
}
