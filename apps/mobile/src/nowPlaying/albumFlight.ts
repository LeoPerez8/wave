import { artworkUri } from "@wave/client/artworkUri";
import { makeExternalStore } from "@wave/client/externalStore";
import { useMemo, useSyncExternalStore } from "react";

import { flights } from "@/motion/flight";

/**
 * The player's flight to the playing song's album page (#3333): `albumDeparture.tsx` starts it and
 * `catalog/albumLanding.tsx` is where it lands.
 */

/** What the push looks for (`startPageFlight`). A streamed song's tap learns which page only later. */
export const PLAYING_ALBUM = "playingAlbum";

/** An album's page by its queue context, for a flight that finds it open already. */
export const albumPageSubject = (kind: string, id: string | number): string => `${kind}:${id}`;

/** The key of the last one; "" before any. */
export const albumFlight = makeExternalStore("");

export const useAlbumFlight = (): string =>
  useSyncExternalStore(albumFlight.subscribe, () => albumFlight.get());

/** Whether it is on its way to the page, which is then what Back leaves. */
export const albumFlightAloft = (): boolean => {
  const flight = flights.get().get(albumFlight.get());
  return flight !== undefined && flight.towards === "to" && flight.stage !== "resting";
};

/**
 * Runs [run] a frame after the album's page has everything that flew to it: work that would
 * otherwise render in the middle of the flight (#3358). False when nothing flies: it isn't run.
 */
export const afterAlbumFlight = (run: () => void): boolean => {
  if (!albumFlightAloft()) return false;
  const stop = flights.subscribe(() => {
    if (albumFlightAloft()) return;
    stop();
    requestAnimationFrame(run);
  });
  return true;
};

export const useAlbumFlightAloft = (): boolean =>
  useSyncExternalStore(flights.subscribe, albumFlightAloft);

/** The player's own picture, and how large it has it drawn, in dp. */
export interface FlownCover {
  readonly image: string;
  readonly size: number;
}

/**
 * The picture [flight] brings from the player when it is that of the page's cover [uri] too: drawn
 * from it, the page's comes from memory and is the same one the copy leaves in its place.
 */
export const useFlownCover = (flight: string, uri: string | undefined): FlownCover | undefined =>
  // Kept once the flight is over: the page's picture never changes for having landed.
  useMemo(() => {
    const cover = flights.get().get(flight)?.parts["cover"];
    if (cover?.fromRect === undefined || !("image" in cover.draw)) return undefined;
    const { image } = cover.draw;
    if (artworkUri(image, "original") !== artworkUri(uri, "original")) return undefined;
    return { image, size: cover.fromRect.right - cover.fromRect.left };
  }, [flight, uri]);
