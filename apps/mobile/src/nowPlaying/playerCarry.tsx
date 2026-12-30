import { readsRightToLeft, type OverlayRect } from "@wave/core";
import { useLayoutEffect, useRef, type ComponentRef, type ReactNode, type RefObject } from "react";
import { View, type StyleProp, type ViewStyle } from "react-native";
import type { SharedValue } from "react-native-reanimated";

import { useFlightAway } from "@/motion/FlightLayer";
import type { FlightDrawing, FlightPart, FlightPlace } from "@/motion/flight";
import { measureRectNow, type Measurable } from "@/motion/measureRect";

/**
 * What the player lends to the screens it turns into: its cover, title and artist, which fly
 * (`motion/flight.ts`) to Lyrics' header and to Share Song's card, and back. The Queue takes them
 * by the pages' own position instead, under the finger (`playerMorph.tsx`).
 */
export const LYRICS_FLIGHT = "nowPlaying:lyrics";
export const SHARE_FLIGHT = "songShare";

type CarriedName = "cover" | "title" | "artist";

interface Carry {
  readonly view: RefObject<ComponentRef<typeof View> | null>;
  /** The player item it belongs to. */
  readonly song: string;
  readonly draw: FlightDrawing | null;
  readonly place: Omit<FlightPlace, "at">;
  /** Its own scale inside its view: a paused cover's step back. */
  readonly step: SharedValue<number> | undefined;
}

const carries = new Map<CarriedName, Carry>();
let inFront = false;

/** Whether the open player itself shows: not Lyrics, the Queue or Related, nor on its way in. */
export const setPlayerInFront = (now: boolean): void => {
  inFront = now;
};

/** The player's parts for Share Song's card, while it shows [song]; null with nothing to lend. */
export const partsToShare = (
  window: readonly [number, number],
  song: string,
): Partial<Record<CarriedName, FlightPart>> | null => {
  const parts = inFront ? playerParts(window, song) : {};
  return Object.keys(parts).length === 0 ? null : parts;
};

const drawable = ({ draw }: Carry): FlightDrawing | null =>
  // A copy lines up at its left edge, where a right-to-left line has its end.
  draw !== null && "text" in draw && readsRightToLeft(draw.text) ? null : draw;

/** The parts the player draws now, each from its place there; [song] leaves out another's. */
export const playerParts = (
  window?: readonly [number, number],
  song?: string,
): Partial<Record<CarriedName, FlightPart>> => {
  const parts: Partial<Record<CarriedName, FlightPart>> = {};
  for (const [name, carry] of carries) {
    const draw = drawable(carry);
    if (draw === null || (song !== undefined && carry.song !== song)) continue;
    const { song: from } = carry;
    parts[name] = {
      draw,
      from: { ...carry.place, at: () => placeOf(name, song === undefined ? undefined : from) },
      window,
    };
  }
  return parts;
};

/** [name]'s view as it is by then: null once the player shows another song than [song]. */
const placeOf = (name: CarriedName, song?: string): Measurable | OverlayRect | null => {
  const carry = carries.get(name);
  if (carry === undefined || (song !== undefined && carry.song !== song)) return null;
  const view = carry.view.current;
  const step = carry.step?.get() ?? 1;
  const rect = step === 1 ? undefined : measureRectNow(view);
  if (rect === undefined) return view;
  const x = ((rect.right - rect.left) * (1 - step)) / 2;
  const y = ((rect.bottom - rect.top) * (1 - step)) / 2;
  return { left: rect.left + x, top: rect.top + y, right: rect.right - x, bottom: rect.bottom - y };
};

/** How the player draws them by now, for a way back that began with another song. */
export const playerDrawings = (): Readonly<Record<string, FlightDrawing>> =>
  Object.fromEntries(
    [...carries].flatMap(([name, carry]) => {
      const draw = drawable(carry);
      return draw === null ? [] : [[name, draw]];
    }),
  );

/** One of the three, wrapped round what draws it: away while its copy stands in for it. */
export function Carried({
  part,
  song,
  draw,
  radius,
  size,
  colour,
  step,
  style,
  children,
}: Omit<FlightPlace, "at" | "fixed" | "opacity"> & {
  part: CarriedName;
  song: string;
  /** Null while something else is in its place, as a party's code over the cover. */
  draw: FlightDrawing | null;
  step?: SharedValue<number> | undefined;
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
}) {
  const view = useRef<ComponentRef<typeof View>>(null);
  const inLyrics = useFlightAway(LYRICS_FLIGHT, part, "from");
  const inShare = useFlightAway(SHARE_FLIGHT, part, "from");
  useLayoutEffect(() => {
    carries.set(part, { view, song, draw, step, place: { radius, size, colour } });
    return () => {
      if (carries.get(part)?.view === view) carries.delete(part);
    };
  });
  return (
    <View ref={view} collapsable={false} style={[style, { opacity: inLyrics || inShare ? 0 : 1 }]}>
      {children}
    </View>
  );
}
