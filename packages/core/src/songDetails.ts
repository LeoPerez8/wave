/**
 * What a song's Song Details card says Wave knows of it (#2876): its genres, their families, its
 * plays and its release date, as lines in order. The card only draws them.
 */
import { formatNumber } from "./formatting.ts";
import type { GenreProfile } from "./genreAffinity.ts";
import { genreNameKey, listedFamilies } from "./genreFamilyList.ts";
import { GENRE_FAMILIES, genreFamilyName } from "./genreMixes.ts";
import { shownGenre, type NamedGenre } from "./genreNames.ts";
import { localDayTitle } from "./localDays.ts";
import { catalogueOf, type AppLanguage } from "./localisation.ts";
import { formatReleaseDate } from "./typedReleaseDate.ts";

/** A genre Wave has for a song. */
export interface SongDetailGenre extends NamedGenre {
  /** The Library genre whose page lists it; null when the Library has none. */
  readonly genreId: number | null;
  /** It is its artist's strongest family (`strongestFamily`), named as a family is. */
  readonly standIn?: true;
}

/** What Wave knows of a song. */
export interface SongDetailFacts {
  /** Its own genre first, then the ones beside it. */
  readonly genres: readonly SongDetailGenre[];
  /** Its counted plays of all time, its file's and its streams' together; null when they couldn't be read. */
  readonly plays: number | null;
  /** When the latest of them started; null without one. */
  readonly lastPlayedAt: number | null;
  /** The date it shows (`releaseShownDate`), or null. */
  readonly releaseDate: string | null;
}

/** What a tap on a value opens. */
export type SongDetailOpens =
  { readonly kind: "genre"; readonly genreId: number } | { readonly kind: "releaseDate" };

export interface SongDetailValue {
  readonly text: string;
  /** What follows it, quieter: "(probable)". */
  readonly note: string | null;
  /** What a screen reader reads: the line's name, the value and its note. */
  readonly spoken: string;
  /** Null for plain text. */
  readonly opens: SongDetailOpens | null;
}

/** One line of the card: its name, and a value or more. */
export interface SongDetailLine {
  readonly label: string;
  readonly values: readonly SongDetailValue[];
}

/**
 * The card's lines for [facts] in [language], in order. Genre and Family are left out when Wave
 * knows none, a family named as one of the genres too, Last played without a play, and both it and Plays when
 * the plays are unknown.
 */
export const songDetailLines = (
  { genres, plays, lastPlayedAt, releaseDate }: SongDetailFacts,
  now: number,
  language: AppLanguage,
): readonly SongDetailLine[] => {
  const strings = catalogueOf(language);
  const text = strings.itemActions.songDetails;
  const line = (
    label: string,
    values: readonly {
      readonly text: string;
      readonly probable?: boolean;
      readonly opens?: SongDetailOpens | null;
    }[],
  ): SongDetailLine => ({
    label,
    values: values.map(({ text: value, probable = false, opens = null }) => {
      const note = probable ? `(${text.probable})` : null;
      return {
        text: value,
        note,
        spoken: `${label}, ${value}${note === null ? "" : ` ${note}`}`,
        opens,
      };
    }),
  });

  const named = new Map<string, { name: string; genre: SongDetailGenre }>();
  for (const genre of genres) {
    const name = genre.standIn
      ? genreFamilyName(genre.name, strings)
      : shownGenre({ name: genre.name, sort: "" }, strings).name;
    const key = genreNameKey(name);
    if (!named.has(key)) named.set(key, { name, genre });
  }
  const families = new Map<string, { text: string; probable: boolean }>();
  for (const { name, genre } of named.values())
    for (const family of listedFamilies(genre.name, name, strings)) {
      if (named.has(genreNameKey(family.name))) continue;
      const known = families.get(family.key);
      // Sure as soon as one sure genre says it.
      families.set(family.key, {
        text: family.name,
        probable: genre.probable && known?.probable !== false,
      });
    }

  return [
    ...(named.size === 0
      ? []
      : [
          line(
            text.genre,
            [...named.values()].map(({ name, genre: { probable, genreId } }) => ({
              text: name,
              probable,
              opens: genreId === null ? null : { kind: "genre", genreId },
            })),
          ),
        ]),
    ...(families.size === 0 ? [] : [line(text.family, [...families.values()])]),
    ...(plays === null
      ? []
      : [line(text.plays, [{ text: plays > 0 ? formatNumber(language, plays) : text.none }])]),
    ...(plays !== null && plays > 0 && lastPlayedAt !== null
      ? [line(text.lastPlayed, [{ text: localDayTitle(lastPlayedAt, now, language) }])]
      : []),
    line(text.releaseDate, [
      {
        text: releaseDate === null ? text.add : formatReleaseDate(releaseDate, language),
        opens: { kind: "releaseDate" },
      },
    ]),
  ];
};

/**
 * The family most of an artist's songs are in, by its stored name: what stands for the genre of a
 * song with none of its own. A profile keeps only families, and an unknown tag's has no name in it,
 * so an artist led by one says nothing.
 */
export const strongestFamily = (profile: GenreProfile): string | null => {
  let strongest: string | null = null;
  let most = 0;
  for (const [key, share] of profile)
    if (share > most) {
      strongest = key;
      most = share;
    }
  return GENRE_FAMILIES.find((family) => family.key === strongest)?.name ?? null;
};
