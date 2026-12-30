import { playerNotice } from "@wave/core";
import type { useLocalisation } from "@/localisation/localisation";

import { playerTrouble } from "./playbackStores";
import type { PlaybackState } from "./Player";
import { playingStream, playingThumbnail } from "./playingThumbnail";

/** The thumbnail's saturation while the network holds the song up (Ghost wave, #1498). */
export const HELD_UP_SATURATION = 0.25;

type Strings = ReturnType<typeof useLocalisation>["strings"];

/** The mini player's cover for [item]; its online address counts only with YT Music [online]. */
export const miniCover = (item: PlaybackState["item"], online: boolean): string | undefined => {
  if (!item) return undefined;
  const uri = item.artworkUri;
  if (uri && !/^https?:/i.test(uri)) return uri;
  return (
    playingThumbnail(playingStream(item.id), online) ?? (online ? (uri ?? undefined) : undefined)
  );
};

/**
 * The mini player's second line, and why playback stopped: null while the song plays as usual,
 * and for the network's holdups, which the network signal shows instead (the artist line stays).
 */
export const miniLines = (state: PlaybackState, strings: Strings) => {
  const notice = playerNotice(playerTrouble(state), strings);
  return { notice, subtitle: notice ?? state.item?.artist ?? strings.playbackText.unknownArtist };
};

/** A function that gives back what it is given, or the last thing it was given in place of null. */
export const keepsLast = <T>(): ((now: T | null) => T | null) => {
  let last: T | null = null;
  return (now) => (last = now ?? last);
};
