import { useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import { StyleSheet } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

import { useThemeColor } from "@/theme/useThemeColor";

import { flights, endFlight } from "./flight";
import { FADES_IN, flightOf } from "./pageFlight";

/** Android's animation scale doesn't change how long it keeps the screen under this one. */
const FADE_MS = 300;
/** A page whose flight can't leave by then fades in without it. */
const TAKE_OFF_WITHIN_MS = 100;

const isHeld = (key: string): boolean => {
  const flight = flights.get().get(key);
  return flight?.towards === "to" && (flight.stage === "waiting" || flight.stage === "loading");
};

/** The screen of [route], which fades in with its flight if its [animation] does, and else is just there. */
export function PageArrival({
  route,
  animation,
  children,
}: {
  route: { readonly params?: object | undefined };
  animation: string | undefined;
  children: ReactNode;
}) {
  // Its transition may change while it's open; it arrives once.
  const [arrives] = useState(animation === FADES_IN.animation);
  return arrives ? <Arriving flight={flightOf(route) ?? ""}>{children}</Arriving> : children;
}

function Arriving({ flight, children }: { flight: string; children: ReactNode }) {
  const [key] = useState(flight);
  const background = useThemeColor("background");
  const shown = useSharedValue(0);
  useLayoutEffect(() => {
    // Until its flight leaves, the list is still whole: a photo never takes off from a faded one.
    // Heard in the store, not in a render, so both start in the same frame.
    let stop: (() => void) | undefined;
    const arrive = () => {
      if (isHeld(key)) return false;
      stop?.();
      stop = undefined;
      shown.set(withTiming(1, { duration: FADE_MS, easing: Easing.inOut(Easing.quad) }));
      return true;
    };
    if (arrive()) return;
    stop = flights.subscribe(arrive);
    return () => stop?.();
  }, [key, shown]);
  useEffect(() => {
    const within = flights.get().get(key)?.plan.takeOffWithin ?? TAKE_OFF_WITHIN_MS;
    // A busy phone may owe this thread the news that the copies are drawn: that is heard first.
    const timer = setTimeout(() => setTimeout(() => isHeld(key) && endFlight(key), 0), within);
    return () => clearTimeout(timer);
  }, [key]);
  const style = useAnimatedStyle(() => ({ opacity: shown.get() }));
  return (
    // As one picture: faded view by view, a mini player that both screens draw would dim on the way.
    <Animated.View
      needsOffscreenAlphaCompositing
      style={[styles.page, { backgroundColor: background }, style]}
    >
      {children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({ page: { flex: 1 } });
