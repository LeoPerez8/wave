import { MOTION_MS } from "@wave/core";
import { useEffect, useLayoutEffect } from "react";

import { endFlight, returnFlight } from "@/motion/flight";
import { useFlightAway } from "@/motion/FlightLayer";
import { measureRectNow, type Measurable } from "@/motion/measureRect";
import { startPageFlight } from "@/motion/pageFlight";

import { afterAlbumFlight, albumFlight, PLAYING_ALBUM, useAlbumFlight } from "./albumFlight";
import { playerPart } from "./playerCarry";
import { carryCoverOff, partNow } from "./playerMorph";
import { holdNowPlayingHide, onNowPlayingOpening } from "./sheet";

/**
 * Sends the open player's cover to the page its album line opens; the player's words stay with it,
 * as on any close. Call it as the tap happens, before the sheet closes. The sheet is already closing
 * when the page is there to receive the cover, so it leaves from wherever it is by then (`partNow`).
 */
export const flyToAlbum = (song: string): void => {
  const cover = playerPart("cover", song);
  const at = cover?.from.at;
  const rest = typeof at === "function" ? at() : at;
  const rect =
    rest == null ? undefined : "left" in rest ? rest : measureRectNow(rest as Measurable);
  if (cover === undefined || rect === undefined) return;
  const key = startPageFlight(
    PLAYING_ALBUM,
    {
      ms: MOTION_MS.playerToAlbum,
      parts: {
        cover: {
          ...cover,
          from: { ...cover.from, at: rect, now: partNow("cover", rect) },
          // Its album's own cover may be another picture: the two never swap in one frame.
          window: [0, 0.85],
          dissolves: true,
        },
      },
      // Landed, the player it left is closed: Back from the page has nothing to give it.
      onEnd: (end) => {
        if (end === "to") endFlight(albumFlight.get());
      },
    },
    "cover",
  );
  if (key !== undefined) albumFlight.set(key);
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
  useEffect(() => onNowPlayingOpening(() => void returnFlight(albumFlight.get())), []);
  // The sheet is down well before the flight lands: the player's last render waits for it.
  useEffect(() => holdNowPlayingHide(afterAlbumFlight), []);
  return null;
}
