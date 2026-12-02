/**
 * One-song albums on Home (#1637): in every Home section and the Library's
 * shelf, an album holding one song shows as that song, and a section that
 * would then show the song twice shows it once, in the higher place.
 */

/**
 * What a Home card is to the rule. An album gives its song count and its
 * song from wherever they were read (a Library album's own count, a YT Music
 * album's count read later, #1638); either one undefined while unknown.
 */
export type HomeCardShape<S> =
  | {
      readonly kind: "album";
      readonly songCount: number | undefined;
      readonly song: S | undefined;
    }
  | { readonly kind: "song"; readonly song: S }
  | { readonly kind: "other" };

/** A card as Home shows it: as it is, or an album shown as its one [song]. */
export type HomeCardShown<C, S> =
  | { readonly kind: "card"; readonly card: C }
  | { readonly kind: "song"; readonly card: C; readonly song: S };

/**
 * [cards] as a Home section shows them, in their order. An album whose
 * [shape] says it holds one song, with that song read, becomes that song,
 * keeping its card (so Most played albums keeps its place and plays). A
 * song such an album becomes that the section shows higher up, or that
 * shows lower down, appears once, in the higher place; [songKey] tells two
 * songs apart. Every other card, songs included, is left as it is.
 */
export const homeCardsShown = <C, S>(
  cards: readonly C[],
  shape: (card: C) => HomeCardShape<S>,
  songKey: (song: S) => string,
): HomeCardShown<C, S>[] => {
  const shapes = cards.map(shape);
  const asSong = shapes.map((card) =>
    card.kind === "album" && card.songCount === 1 && card.song !== undefined
      ? card.song
      : undefined,
  );
  const turned = new Set(asSong.flatMap((song) => (song === undefined ? [] : [songKey(song)])));
  const seen = new Set<string>();
  return cards.flatMap((card, place): HomeCardShown<C, S>[] => {
    const cardShape = shapes[place]!;
    const song = asSong[place] ?? (cardShape.kind === "song" ? cardShape.song : undefined);
    if (song === undefined) return [{ kind: "card", card }];
    const key = songKey(song);
    if (turned.has(key)) {
      if (seen.has(key)) return [];
      seen.add(key);
    }
    return asSong[place] === undefined ? [{ kind: "card", card }] : [{ kind: "song", card, song }];
  });
};
