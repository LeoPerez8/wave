import { MOTION_MS } from "@wave/core";
import { useEffect, useLayoutEffect } from "react";

import { endFlight, returnFlight, type FlightPart } from "@/motion/flight";
import { useFlightAway } from "@/motion/FlightLayer";
import { measureRectNow, type Measurable } from "@/motion/measureRect";
import { startPageFlight } from "@/motion/pageFlight";

import { afterAlbumFlight, albumFlight, PLAYING_ALBUM, useAlbumFlight } from "./albumFlight";
import { playerPart, type CarriedName } from "./playerCarry";
import { carryCoverOff, partNow } from "./playerMorph";
import { holdNowPlayingHide, onNowPlayingOpening } from "./sheet";

/** Each part's share of the way, and how far it steps aside for the cover, as the study has them. */
const WAYS: Readonly<
  Record<CarriedName, { readonly window: readonly [number, number]; readonly swing?: number }>
> = {
  cover: { window: [0, 0.62] },
  title: { window: [0.24, 0.74] },
  artist: { window: [0.1, 0.64], swing: 80 },
  album: { window: [0, 0.56], swing: 80 },
};

/**
 * Sends the open player's cover, song, artist and album to the page its album line opens. Call it
 * as the tap happens, before the sheet closes. The sheet is already closing when the page is there
 * to receive them, so they leave from wherever it has them by then (`partNow`).
 */
export const flyToAlbum = (song: string, trackId: string | null): void => {
  const parts: Partial<Record<CarriedName, FlightPart>> = {};
  for (const name of ["cover", "artist", "album", "title"] as const) {
    const part = playerPart(name, song);
    const at = part?.from.at;
    const rest = typeof at === "function" ? at() : at;
    const rect =
      rest == null ? undefined : "left" in rest ? rest : measureRectNow(rest as Measurable);
    if (part === undefined || rect === undefined) continue;
    parts[name] = {
      ...part,
      ...WAYS[name],
      from: { ...part.from, at: rect, now: partNow(name, rect) },
    };
  }
  if (parts.cover === undefined) return;
  const key = startPageFlight(
    PLAYING_ALBUM,
    {
      ms: MOTION_MS.playerToAlbum,
      parts,
      // Landed, the player it left is closed: Back from the page has nothing to give it.
      onEnd: (at) => {
        if (at === "to") endFlight(albumFlight.get().key);
      },
    },
    "cover",
  );
  if (key !== undefined) albumFlight.set({ key, trackId });
};

/** Follows the flight for the player. It draws nothing, so the player doesn't render with it. */
export function AlbumDeparture() {
  const flight = useAlbumFlight();
  const away = useFlightAway(flight, "cover", "from");
  // The mini player then shows its own cover in its place, not on the way there.
  useLayoutEffect(() => {
    carryCoverOff(away);
    return () => carryCoverOff(false);
  }, [away]);
  // The player opened again half way takes back what it gave.
  useEffect(() => onNowPlayingOpening(() => void returnFlight(albumFlight.get().key)), []);
  // The sheet is down well before the flight lands: the player's last render waits for it.
  useEffect(() => holdNowPlayingHide(afterAlbumFlight), []);
  return null;
}
