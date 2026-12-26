/**
 * A Library genre as its list, its page and search name it. Two that Wave files have another name
 * than the stored one: sleep noise (`NOISE_FAMILY`), kept apart from a listener's own "Noise" tag,
 * which is noise rock and stays as written; and Brazilian funk, which a Portuguese reader knows by
 * its own name and never takes for American funk. The stored name never changes.
 */
import { en, type Catalogue } from "./catalogueEn.ts";
import { ptBR } from "./cataloguePtBr.ts";
import { NOISE_FAMILY } from "./genreMixes.ts";
import { identityKey, sortKey } from "./library.ts";

/** A genre by its stored name. */
export interface NamedGenre {
  readonly name: string;
  /** Wave isn't sure of it. */
  readonly probable: boolean;
}

const RENAMED = new Map([
  [identityKey(NOISE_FAMILY.name), "noise"],
  [identityKey(en.discover.brazilianFunk), "brazilianFunk"],
] as const);

/** The genres shown by another name than the stored one, by their key (`identityKey`). */
export const renamedGenreKeys = (): string[] => [...RENAMED.keys()];

/** [genre] with the name [strings]' language shows, sorted by it. */
export const shownGenre = <G extends { readonly name: string; readonly sort: string }>(
  genre: G,
  strings: Catalogue,
): G => {
  const key = identityKey(genre.name);
  const renamed = RENAMED.get(key);
  const name = renamed === undefined ? genre.name : strings.discover[renamed];
  // As written while it's the same name.
  return identityKey(name) === key ? genre : { ...genre, name, sort: sortKey(name) };
};

/** The other names search finds the genre [name] by: the ones shown for it, in any language. */
export const genreSearchNames = (name: string): readonly string[] => {
  const key = identityKey(name);
  const renamed = RENAMED.get(key);
  return renamed === undefined
    ? []
    : [en.discover[renamed], ptBR.discover[renamed]].filter((shown) => identityKey(shown) !== key);
};
