import type { QueueContext } from "@wave/core";
import { useFocusEffect } from "expo-router";
import { useCallback } from "react";

import { settleFlight } from "@/motion/flight";
import { usePageFlight } from "@/motion/pageFlight";
import { albumPageSubject } from "@/nowPlaying/albumFlight";

/**
 * The album page's side of the player's flight to it (#3333): the cover lands in its head
 * (`AlbumBackCover`, given [flight]).
 */
export function useAlbumLanding(context: QueueContext) {
  const flight = usePageFlight(
    albumPageSubject(context.kind, "id" in context ? String(context.id) : ""),
  );
  // Its place moves under a finger, and another page covers it: what still flies is there at once.
  const settle = useCallback(() => settleFlight(flight), [flight]);
  useFocusEffect(useCallback(() => settle, [settle]));
  return { flight, settle };
}
