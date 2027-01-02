import { flightHomeLine, flightOpeningLine, type FlightOpening, type FlightPage } from "@wave/core";

import { appLog } from "@/log/appLog";

/**
 * When each step of a page's flight came, for the app log (`docs/performance/3449-transition-timing.md`). `flight.ts`
 * notes them beside the flight, outside its store, so none renders; a line is written only once the
 * flight is over. Every time is on one clock: `performance.now()` is the steady clock since boot in
 * JS and in the UI runtime, and so is an event's native `timeStamp`.
 */

interface Opening {
  readonly page: FlightPage;
  readonly tappedAt: number;
  landedAt?: number;
  /** By the name of each copy that waits for an image. */
  readonly heard: Map<string, { readonly at: number; readonly loadedAt: number | undefined }>;
  left?: { readonly how: FlightOpening["left"]; readonly at: number };
  movedAt?: number | undefined;
}

interface Home {
  readonly page: FlightPage;
  readonly leftAt: number;
  released?: { readonly covers: boolean; readonly coveredAt: number; readonly at: number };
  movedAt?: number | undefined;
}

const openings = new Map<string, Opening>();
const homes = new Map<string, Home>();

export const flightTapped = (key: string, page: FlightPage, tappedAt: number): void =>
  void openings.set(key, { page, tappedAt, heard: new Map() });

export const flightLanded = (key: string): void => {
  const opening = openings.get(key);
  if (opening !== undefined) opening.landedAt ??= performance.now();
};

/**
 * When native code sent the event JS is handling, if it is an image's load. React Native keeps that
 * event in `global.event` as it calls the listeners, so a mosaic that reports for its covers has it too.
 */
const loadSentAt = (): number | undefined => {
  const { event } = globalThis as {
    event?: { type?: unknown; nativeEvent?: { timeStamp?: unknown } };
  };
  const sent = event?.type === "load" ? event.nativeEvent?.timeStamp : undefined;
  return typeof sent === "number" && Number.isFinite(sent) ? sent : undefined;
};

/** The image of copy [name] is drawn, and JS hears of it now. */
export const flightImageHeard = (key: string, name: string): void =>
  void openings.get(key)?.heard.set(name, { at: performance.now(), loadedAt: loadSentAt() });

/** It left at [at], or won't: the first answer stands. [without] are the copies it left behind. */
export const flightLeft = (
  key: string,
  how: FlightOpening["left"],
  at: number,
  without: readonly string[] = [],
): void => {
  const opening = openings.get(key);
  if (opening === undefined || opening.left !== undefined) return;
  opening.left = { how, at };
  for (const name of without) opening.heard.delete(name);
};

/** The page is leaving and its flight goes home. */
export const flightReturns = (key: string, page: FlightPage): void =>
  void homes.set(key, { page, leftAt: performance.now() });

/** JS let go of the page at [at]; the UI thread had covered it at [coveredAt], or found it covered. */
export const flightReleased = (
  key: string,
  covers: boolean,
  coveredAt: number,
  at: number,
): void => {
  const home = homes.get(key);
  if (home !== undefined) home.released ??= { covers, coveredAt, at };
};

/** The UI thread set its copies moving at [at]: told as they arrive. */
export const flightMoved = (key: string, at: number | undefined): void => {
  const flight = homes.get(key) ?? openings.get(key);
  if (flight !== undefined) flight.movedAt = at;
};

/** It arrived or is gone: writes what it noted. A page left before its flight could says nothing. */
export const flightOver = (key: string): void => {
  const opening = openings.get(key);
  const home = homes.get(key);
  openings.delete(key);
  homes.delete(key);
  if (opening?.left !== undefined) {
    const { page, tappedAt, landedAt, left, movedAt } = opening;
    const last = [...opening.heard.values()].sort((a, b) => a.at - b.at).at(-1);
    const since = (at: number | undefined) => (at === undefined ? undefined : at - tappedAt);
    appLog(
      "info",
      "WaveTiming",
      flightOpeningLine({
        page,
        landedMs: since(landedAt),
        loadedMs: since(last?.loadedAt),
        heardMs: since(last?.at),
        left: left.how,
        leftMs: left.at - tappedAt,
        movedMs: since(movedAt),
      }),
    );
  }
  if (home?.released !== undefined) {
    const { page, leftAt, released, movedAt } = home;
    appLog(
      "info",
      "WaveTiming",
      flightHomeLine({
        page,
        covers: released.covers,
        coveredMs: released.coveredAt - leftAt,
        releasedMs: released.at - leftAt,
        // With nothing to cover, the copies moved in the step that found it out.
        movedMs: released.covers && movedAt !== undefined ? movedAt - leftAt : undefined,
      }),
    );
  }
};
