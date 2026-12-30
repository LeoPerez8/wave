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

export interface AlbumFlight {
  readonly key: string;
  /** The queue's track id of the song that flies. */
  readonly trackId: string | null;
}

export const albumFlight = makeExternalStore<AlbumFlight>({ key: "", trackId: null });

/** The key of the last one; "" before any. */
export const useAlbumFlight = (): string =>
  useSyncExternalStore(albumFlight.subscribe, () => albumFlight.get().key);

/** Whether it is on its way to the page, which is then what Back leaves. */
export const albumFlightAloft = (): boolean => {
  const flight = flights.get().get(albumFlight.get().key);
  return flight !== undefined && flight.heading === "to" && flight.stage !== "resting";
};

export const useAlbumFlightAloft = (): boolean =>
  useSyncExternalStore(flights.subscribe, albumFlightAloft);
