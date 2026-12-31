import type { OverlayRect } from "@wave/core";
import { createContext, useContext, type ReactElement } from "react";
import { Dimensions, useWindowDimensions } from "react-native";
import type { SharedValue } from "react-native-reanimated";

import { chromeReach } from "@/chrome/chromeReach";

import { flights, type FlightPart, type FlightPlan } from "./flight";
import { FlightEnd, useFlightProgress } from "./FlightLayer";
import { startPageFlight } from "./pageFlight";

/**
 * A flight whose copies aren't a cover or a title going from one box to another: bars that drop, a
 * square that fills the screen. One drawing lies over the whole window and reads the flight's
 * position itself, beside the ordinary parts that carry its words.
 *
 *   const key = startSceneFlight("stats-genre:rock", {
 *     ms, parts: { name: … }, still: () => …, draw: () => <PodiumScene … />,
 *   });
 *   // The page, first in its root:
 *   <FlightStage flight={flight} />
 */
const SCENE = "scene";

const Position = createContext<SharedValue<number> | null>(null);

/** The position of the flight this scene is drawn for, from 0 at its source to 1 on its page. */
export const useSceneProgress = (): SharedValue<number> => useContext(Position)!;

function Scene({ flight, children }: { flight: string; children: ReactElement }) {
  return <Position value={useFlightProgress(flight, 0)}>{children}</Position>;
}

/**
 * Starts a page's flight with [draw] over the window. [still] is asked as it leaves and again on
 * the way home, when false closes the page as usual: its source moved or shows something else.
 */
export const startSceneFlight = (
  subject: string,
  {
    draw,
    still,
    landsAt,
    parts = {},
    ...plan
  }: Omit<FlightPlan, "parts"> & {
    draw: (key: string) => ReactElement;
    still: (key: string | undefined) => boolean;
    /** The share of the flight by which it lies over its page, which it then dissolves into. */
    landsAt?: number | undefined;
    parts?: Readonly<Record<string, FlightPart>>;
  },
): string | undefined => {
  let key: string | undefined;
  const whole = () => {
    const { width, height } = Dimensions.get("window");
    return still(key) ? { left: 0, top: 0, right: width, bottom: height } : null;
  };
  key = startPageFlight(
    subject,
    {
      ...plan,
      parts: {
        [SCENE]: {
          draw: { node: () => <Scene flight={key!}>{draw(key!)}</Scene> },
          from: { at: whole },
          ...(landsAt !== undefined && { window: [0, landsAt] as const, dissolves: true }),
        },
        ...Object.fromEntries(
          Object.entries(parts).map(([name, part]) => [
            name,
            { ...part, from: { ...part.from, at: () => (still(key) ? spot(part.from.at) : null) } },
          ]),
        ),
      },
    },
    SCENE,
  );
  return key;
};

const spot = (at: FlightPart["from"]["at"]) => (typeof at === "function" ? at() : at);

/** Where a scene lands: the whole window. It draws nothing and takes no touch from what follows it. */
export function FlightStage({ flight }: { flight: string }) {
  const { width, height } = useWindowDimensions();
  if (flight === "") return null;
  return (
    <FlightEnd
      flight={flight}
      part={SCENE}
      style={{ position: "absolute", left: 0, top: 0, width, height }}
    />
  );
}

/** Whether all of [rect] shows, clear of the floating chrome where the screen has it. */
export const inSight = (rect: OverlayRect | undefined, chrome = true): boolean => {
  const { width, height } = Dimensions.get("window");
  return (
    rect !== undefined &&
    rect.left >= -1 &&
    rect.top >= -1 &&
    rect.right <= width + 1 &&
    rect.bottom <= height - (chrome ? chromeReach.get() : 0) + 1
  );
};

/** Whether a source still stands where it was tapped. */
export const samePlace = (now: OverlayRect | undefined, then: OverlayRect): boolean =>
  now !== undefined &&
  (["left", "top", "right", "bottom"] as const).every(
    (edge) => Math.abs(now[edge] - then[edge]) <= 1,
  );

/** Whether [part]'s destination was in sight when its page began to close. */
export const landedInSight = (key: string | undefined, part: string, chrome = true): boolean => {
  const rect = key === undefined ? undefined : flights.get().get(key)?.parts[part]?.toRect;
  return rect === undefined || inSight(rect, chrome);
};
