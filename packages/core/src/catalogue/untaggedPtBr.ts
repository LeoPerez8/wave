import { UNKNOWN_ALBUM, UNKNOWN_ARTIST } from "../library.ts";

/**
 * A song without tags is stored under an English artist and album. A sentence of the catalogue
 * that names one passes the name through here, since only the sentence knows the word is a name:
 * a playlist its owner called "Unknown Album", or a song's own title, stays as written (#2739).
 * `untaggedSentences.test.ts` goes over every sentence that takes a name.
 */
export const UNTAGGED_PT_BR = {
  artist: "Artista desconhecido",
  album: "Álbum desconhecido",
} as const;

export const artistPtBr = (name: string): string =>
  name === UNKNOWN_ARTIST ? UNTAGGED_PT_BR.artist : name;
export const albumPtBr = (name: string): string =>
  name === UNKNOWN_ALBUM ? UNTAGGED_PT_BR.album : name;
/** A name that may be an artist's or an album's. */
export const namePtBr = (name: string): string => artistPtBr(albumPtBr(name));
