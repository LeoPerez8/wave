/**
 * A Library genre as its list, its page and search name it. Only sleep noise (`NOISE_FAMILY`) has
 * another name than the stored one: Wave files it apart from a listener's own "Noise" tag, which
 * is noise rock and stays as written.
 */
import { en, type Catalogue } from "./catalogueEn.ts";
import { ptBR } from "./cataloguePtBr.ts";
import { NOISE_FAMILY } from "./genreMixes.ts";
import { identityKey, sortKey } from "./library.ts";

const isNoise = (name: string): boolean => identityKey(name) === identityKey(NOISE_FAMILY.name);

/** [genre] with the name [strings]' language shows, sorted by it. */
export const shownGenre = <G extends { readonly name: string; readonly sort: string }>(
  genre: G,
  strings: Catalogue,
): G =>
  isNoise(genre.name)
    ? { ...genre, name: strings.discover.noise, sort: sortKey(strings.discover.noise) }
    : genre;

/** The other names search finds the genre [name] by: the ones shown for it, in any language. */
export const genreSearchNames = (name: string): readonly string[] =>
  isNoise(name) ? [en.discover.noise, ptBR.discover.noise] : [];
