import { MOTION_MS } from "@wave/core";
import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type ReactElement,
  type ReactNode,
} from "react";
import { StyleSheet, View } from "react-native";
import Animated, { useAnimatedStyle } from "react-native-reanimated";

import { canCarry, endFlight, flights, landFlight, startFlight } from "@/motion/flight";
import { useFlightProgress } from "@/motion/FlightLayer";
import { forgetRequests, requestPlace } from "@/party/acceptedRequest";
import type { PartyOn, PartyRequestShown } from "@/party/party";
import { RequestFace } from "@/party/RequestFace";

import { stretch } from "./playerMorphGeometry";
import { requestLanding, type QueuePlaces } from "./requestLanding";

const FLIGHT = "request:";

/** The Up Next keys whose songs are on their way down. */
const aloft = (): string[] =>
  [...flights.get()].flatMap(([key, { stage, parts }]) =>
    key.startsWith(FLIGHT) &&
    (stage === "loading" || stage === "flying") &&
    Object.values(parts).some(canCarry)
      ? [key.slice(FLIGHT.length)]
      : [],
  );

/** The row as it goes down: the request, turning into the song's Queue row. */
function LandingRow({
  flight,
  request,
  children,
}: {
  flight: string;
  request: PartyRequestShown;
  children: ReactNode;
}) {
  const progress = useFlightProgress(flight, 1);
  const asked = useAnimatedStyle(() => ({ opacity: 1 - stretch(progress.get(), 0.3, 0.5) }));
  const queued = useAnimatedStyle(() => ({ opacity: stretch(progress.get(), 0.45, 0.7) }));
  return (
    <View className="flex-1 bg-surface">
      <Animated.View style={[StyleSheet.absoluteFill, asked]}>
        <RequestFace request={request} />
      </Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill, queued]}>{children}</Animated.View>
    </View>
  );
}

/**
 * Carries each party request accepted in sight down to its song's row (`motion/flight.ts`), and
 * says which Up Next rows wait for one, to leave blank. [drawRow] draws a song's row as it lands.
 * [end] stops them all, as when the list scrolls away from under them.
 */
export function useRequestLanding({
  party,
  entries,
  active,
  places,
  drawRow,
}: {
  party: PartyOn | null;
  entries: readonly {
    readonly key: string;
    readonly trackId: string;
    readonly party?: true | undefined;
  }[];
  /** The Queue is in sight and still: nothing dragged. */
  active: boolean;
  places: () => QueuePlaces;
  drawRow: (key: string) => ReactElement | null;
}): { readonly landing: ReadonlySet<string>; readonly end: () => void } {
  const flying = useSyncExternalStore(flights.subscribe, () => aloft().join());
  // The song reaches the queue a moment before its request is marked accepted.
  const early =
    !active || party === null || party.waiting.length === 0
      ? ""
      : entries
          .filter(
            (entry) =>
              entry.party === true &&
              !party.approved.has(entry.key) &&
              party.waiting.some((request) => request.trackId === entry.trackId),
          )
          .map(({ key }) => key)
          .join();
  const landing = useMemo(
    () => new Set([...flying.split(","), ...early.split(",")].filter(Boolean)),
    [flying, early],
  );
  const before = useRef(party);
  const drawn = useRef(drawRow);
  const measured = useRef(places);
  useLayoutEffect(() => {
    drawn.current = drawRow;
    measured.current = places;
  });

  useLayoutEffect(() => {
    const last = before.current;
    before.current = party;
    if (party === null || last === party) return;
    if (active && last !== null && last.address === party.address)
      for (const [key, { requestId }] of party.approved) {
        if (last.approved.has(key) || requestId === undefined) continue;
        const request = last.waiting.find(({ id }) => id === requestId);
        const from = requestPlace(requestId);
        const index = entries.findIndex((entry) => entry.key === key);
        const way = from && index >= 0 && requestLanding(from, index, measured.current());
        if (request === undefined || !from || !way) continue;
        const flight = FLIGHT + key;
        startFlight(flight, {
          ms: MOTION_MS.requestAccepted,
          parts: {
            row: {
              window: [0.12, 0.82],
              draw: {
                node: () => (
                  <LandingRow flight={flight} request={request}>
                    {drawn.current(key)}
                  </LandingRow>
                ),
              },
              from: { at: from },
              to: { at: way.to, opacity: way.inSight ? 1 : 0 },
            },
          },
          onEnd: () => endFlight(flight),
        });
      }
    forgetRequests(party.waiting);
  }, [party, entries, active]);

  // A song played or moved meanwhile: its row is somewhere else by now.
  useLayoutEffect(() => {
    for (const key of aloft()) {
      const from = flights.get().get(FLIGHT + key)?.parts["row"]?.fromRect;
      const index = entries.findIndex((entry) => entry.key === key);
      const way = from && index >= 0 && requestLanding(from, index, measured.current());
      if (way) landFlight(FLIGHT + key, "row", { at: way.to, opacity: way.inSight ? 1 : 0 });
      else endFlight(FLIGHT + key);
    }
  }, [entries]);

  const end = useCallback(() => {
    for (const key of aloft()) endFlight(FLIGHT + key);
  }, []);
  useLayoutEffect(() => {
    if (!active) end();
    return end;
  }, [active, end]);
  return { landing, end };
}
