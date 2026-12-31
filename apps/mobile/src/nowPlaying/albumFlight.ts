import { makeExternalStore } from "@wave/client/externalStore";
import { useSyncExternalStore } from "react";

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

export const useAlbumFlightAloft = (): boolean =>
  useSyncExternalStore(flights.subscribe, albumFlightAloft);
