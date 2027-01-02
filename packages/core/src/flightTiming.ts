import { roundMs } from "./timing.ts";

/** What a flight opens, as the app log names it: never which one. */
export type FlightPage = "artist" | "playlist" | "album" | "recap" | "other";

const PAGES: ReadonlyMap<string, FlightPage> = new Map([
  ["artist", "artist"],
  ["playlist", "playlist"],
  ["album", "album"],
  ["playingAlbum", "album"],
  ["recap", "recap"],
]);

/** The page of a flight's subject ("artist:12"). A subject it doesn't know is "other", never its text. */
export const flightPage = (subject: string): FlightPage =>
  PAGES.get(subject.split(":", 1)[0] ?? "") ?? "other";

/** A page opened by a flight. Every time counts from the tap. */
export interface FlightOpening {
  readonly page: FlightPage;
  /** Its destination was laid out. */
  readonly landedMs?: number | undefined;
  /** Native code sent the load of the last image its copies needed. */
  readonly loadedMs?: number | undefined;
  /** JS heard of that load. */
  readonly heardMs?: number | undefined;
  /** With every copy drawn, with those drawn by its time limit, or not at all. */
  readonly left: "allDrawn" | "late" | "gaveUp";
  readonly leftMs: number;
  /** The UI thread set its copies moving. */
  readonly movedMs?: number | undefined;
}

// not UI text: the app log's lines, under `WaveTiming`
const LEFT = { allDrawn: "left all drawn", late: "left late", gaveUp: "gave up" } as const;

const moments = (named: readonly (readonly [string, number | undefined])[]): string =>
  named.flatMap(([name, ms]) => (ms === undefined ? [] : [`, ${name} ${roundMs(ms)}`])).join("");

// not UI text: the app log's line
export const flightOpeningLine = (opening: FlightOpening): string =>
  `Flight to ${opening.page} page: ${LEFT[opening.left]} ${roundMs(opening.leftMs)} after the tap${moments(
    [
      ["landed", opening.landedMs],
      ["last image loaded", opening.loadedMs],
      ["heard", opening.heardMs],
      ["moving", opening.movedMs],
    ],
  )}`;

/** A page that closes as its flight goes home. Every time counts from the page's leaving. */
export interface FlightHome {
  readonly page: FlightPage;
  /** Whether the copies had to cover the page first; they may cover it already. */
  readonly covers: boolean;
  /** The UI thread ended the covering, or found nothing to cover. */
  readonly coveredMs: number;
  /** JS let go of the page (`releasePage`). */
  readonly releasedMs: number;
  /** The UI thread moved the copies on from there. */
  readonly movedMs?: number | undefined;
}

// not UI text: the app log's line
export const flightHomeLine = (home: FlightHome): string =>
  `Flight home from ${home.page} page: ${home.covers ? "covered" : "already covered"} ${roundMs(home.coveredMs)} after it left${moments(
    [
      ["released", home.releasedMs],
      ["moving", home.movedMs],
    ],
  )}`;

/** A swipe from the player to a Queue that wasn't mounted yet, so nothing followed the finger. */
export interface ColdQueueSwipe {
  /** From the swipe's start to the finger's lift, on the UI thread. */
  readonly swipedMs: number;
  /** From the lift to JS hearing of it. */
  readonly heardMs: number;
  readonly outcome: "opened" | "stayed" | "superseded";
}

// not UI text: the app log's line
export const coldQueueSwipeLine = ({ swipedMs, heardMs, outcome }: ColdQueueSwipe): string =>
  `Cold Queue swipe: ${outcome}, lifted after ${roundMs(swipedMs)}, heard ${roundMs(heardMs)} later`;
