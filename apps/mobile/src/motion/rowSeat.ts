import { makeExternalStore, type ExternalStore } from "@wave/client/externalStore";
import { useMemo, useState } from "react";
import { useSharedValue, withTiming, type SharedValue } from "react-native-reanimated";

/**
 * Where a row stands in a list whose rows step aside for a dragged one.
 *
 * React lays out a new order and the UI thread moves the rows aside, and nothing makes the two
 * reach the screen in one frame: put back by the UI thread, a row's offset was still there for a
 * frame of the new order (#3358). So a landing leaves the offset alone. The commit that moves the
 * row to its new place also draws it back by as much ([drawn]), and only the place its offset
 * rests at changes on the UI thread, which moves nothing whenever it arrives.
 */
export interface RowSeat {
  /** How far back React draws the row from its place, in dp. The row's own style takes it. */
  readonly drawn: ExternalStore<number>;
  readonly ui: SeatOffset;
}

/** The UI thread's side of a seat. */
export interface SeatOffset {
  /** The row's offset now. */
  readonly offset: SharedValue<number>;
  /** What the offset is when the row stands in its place. */
  readonly rest: SharedValue<number>;
  /** Where the offset is, or is on its way to. */
  readonly goal: SharedValue<number>;
}

/** A row's landing: how far its place moved, and for the dragged row how far it was carried. */
export interface SeatLanding {
  readonly ui: SeatOffset;
  readonly by: number;
  readonly carried: number | null;
}

type Timing = Parameters<typeof withTiming>[1];

/** Two offsets the same but for rounding. */
const SAME = 0.01;

export const useSeatOffset = (): SeatOffset => {
  const offset = useSharedValue(0);
  const rest = useSharedValue(0);
  const goal = useSharedValue(0);
  return useMemo(() => ({ offset, rest, goal }), [offset, rest, goal]);
};

export const useRowSeat = (): RowSeat => {
  const [drawn] = useState(() => makeExternalStore(0));
  const ui = useSeatOffset();
  return useMemo(() => ({ drawn, ui }), [drawn, ui]);
};

/** Sends a row [shift] away from its place, over [timing], or at once with none. */
export const stepAside = ({ offset, rest, goal }: SeatOffset, shift: number, timing?: Timing) => {
  "worklet";
  const to = rest.get() + shift;
  if (Math.abs(goal.get() - to) < SAME) return;
  goal.set(to);
  offset.set(timing === undefined ? to : withTiming(to, timing));
};

/** Seats a row whose place just moved [by]: it draws the row back there, and says how it landed. */
export const seatRow = (
  { drawn, ui }: RowSeat,
  by: number,
  carried: number | null = null,
): SeatLanding => {
  drawn.update((back) => back + by);
  return { ui, by, carried };
};

/** The UI thread's part of a landing. A row the new order didn't put where it stands glides there. */
export const landRows = (rows: readonly SeatLanding[], timing: Timing) => {
  "worklet";
  for (const { ui, by, carried } of rows) {
    if (carried !== null) stepAside(ui, carried);
    ui.rest.set(ui.rest.get() + by);
    stepAside(ui, 0, timing);
  }
};
