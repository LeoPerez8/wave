import { stackTransition } from "@wave/core";
import {
  useEffect,
  useInsertionEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { StyleSheet } from "react-native";
import Animated, { Easing, useAnimatedStyle, useSharedValue } from "react-native-reanimated";

import { phoneEffects } from "@/glass/phoneEffects";
import { WaveNative } from "@/native/waveNative";
import { useThemeColor } from "@/theme/useThemeColor";

import {
  endFlight,
  endFlightsHome,
  fadeFlightsHome,
  flights,
  giveUpFlight,
  onceCovered,
} from "./flight";
import { onceMounted, onFlightClock } from "./flightClock";
import { FADES_IN, flightOf, type PageRoute } from "./pageFlight";
import { PageLeaving } from "./pageLeaving";

/** Android's animation scale doesn't change how long it keeps the screen under this one. */
const FADE_MS = 300;
const FADE = Easing.inOut(Easing.quad);
/** A page whose flight can't leave this soon after it's mounted fades in without it. */
const TAKE_OFF_WITHIN_MS = 100;

const isHeld = (key: string): boolean => {
  const flight = flights.get().get(key);
  return flight?.towards === "to" && (flight.stage === "waiting" || flight.stage === "loading");
};

/** How a page of [name] closes when no flight opened it. */
const usualClose = (name: string | undefined) =>
  name === "recap/[id]"
    ? "fade_from_bottom"
    : (stackTransition(phoneEffects()).animation ?? "default");

/**
 * The page of [route] is closing. With nothing to fly home (its flight is over, its row scrolled away
 * or shows something else) it closes as any page does. The row can only be measured in the commit
 * that uncovers it, so this asks once the flight has (`leaveFlight`), before Android gets the commit.
 */
const closePage = ({ key, name }: PageRoute, flight: string): void =>
  queueMicrotask(() =>
    queueMicrotask(() => {
      if (key === undefined) return;
      if (flights.get().get(flight)?.towards === "from") {
        // React has let go of the page by now: only Android can still hide what it draws there.
        onceCovered(flight, (covers) => WaveNative.releasePage?.(key, covers));
        return;
      }
      // One whose head wasn't on the page any more (Find) still rests, with nowhere left to land.
      endFlight(flight);
      WaveNative.closePageWith(key, usualClose(name));
    }),
  );

/** The screen of [route], which fades in with its flight if its [animation] does, and else is just there. */
export function PageArrival({
  route,
  animation,
  children,
}: {
  route: PageRoute;
  animation: string | undefined;
  children: ReactNode;
}) {
  // Its transition may change while it's open; it arrives once.
  const [arrives] = useState(animation === FADES_IN.animation);
  const leaving = useRef(false);
  // As a flight's own ends, it hears only of its removal: a deeper page freezing it isn't one.
  useInsertionEffect(() => {
    leaving.current = false;
    return () => {
      leaving.current = true;
      // Those of pages closed before this one: this one's own flight turns round after the commit.
      if (usualClose(undefined) === "none") endFlightsHome();
      else fadeFlightsHome();
    };
  }, []);
  return (
    <PageLeaving value={leaving}>
      {arrives ? (
        <Arriving route={route} flight={flightOf(route) ?? ""}>
          {children}
        </Arriving>
      ) : (
        children
      )}
    </PageLeaving>
  );
}

function Arriving({
  route,
  flight,
  children,
}: {
  route: PageRoute;
  flight: string;
  children: ReactNode;
}) {
  const [opened] = useState({ route, key: flight });
  const { key } = opened;
  const background = useThemeColor("background");
  const shown = useSharedValue(0);
  useLayoutEffect(() => {
    // Until its flight leaves, the list is still whole: a photo never takes off from a faded one.
    // Heard in the store, not in a render, so both start in the same frame.
    let arrived = false;
    const arrive = () => {
      if (arrived || isHeld(key)) return;
      arrived = true;
      shown.set(onFlightClock(1, FADE_MS, FADE));
    };
    arrive();
    return flights.subscribe(arrive);
  }, [key, shown]);
  useEffect(() => {
    const within = flights.get().get(key)?.plan.takeOffWithin ?? TAKE_OFF_WITHIN_MS;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let left = false;
    onceMounted(() => {
      if (left) return;
      // A busy phone may owe this thread the news that the copies are drawn: that is heard first.
      timer = setTimeout(() => setTimeout(() => isHeld(key) && giveUpFlight(key), 0), within);
    });
    return () => {
      left = true;
      clearTimeout(timer);
    };
  }, [key]);
  // As a flight's own ends, it hears only of its removal: a deeper page freezing it isn't one.
  // Android holds every page that fades in until it's told how this one goes, flight or not (`access`).
  useInsertionEffect(() => () => closePage(opened.route, opened.key), [opened]);
  const style = useAnimatedStyle(() => ({ opacity: shown.get() }));
  return (
    // As one picture: faded view by view, a mini player that both screens draw would dim on the way.
    <Animated.View
      needsOffscreenAlphaCompositing
      // Android keeps the screen under this one until it's whole (PageHold.kt, in the
      // react-native-screens patch), however long this thread takes.
      nativeID="page-arrival"
      style={[styles.page, { backgroundColor: background }, style]}
    >
      {children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({ page: { flex: 1 } });
