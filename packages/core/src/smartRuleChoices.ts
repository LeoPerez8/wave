/**
 * The list value card of a genre, artist or album rule in a smart playlist
 * (spec #2816, frame 6): the Library's own values with their song counts, the
 * rule's chosen ones first, and its search, which finds them as the Library's
 * Find does. Counted from the light rows the editor already holds
 * (`SmartSong`), so opening the card reads only the names.
 */
import {
  albumFindText,
  createFindableList,
  genreFindText,
  type FindableList,
} from "./findInPlaylist.ts";
import { albumKey, compareStrings, identityKey } from "./library.ts";
import {
  isSmartListValue,
  type SmartAlbum,
  type SmartListRule,
  type SmartSong,
} from "./smartRules.ts";

/**
 * A genre, artist or album as the Library names it: its key (`genres.key`,
 * `artists.key`, `albums.key`), its name (an album's title), its sort key
 * and, for an album, its album artist as rows show it.
 */
export interface SmartValueName {
  readonly key: string;
  readonly name: string;
  readonly sort: string;
  readonly artist?: string;
}

/** One row of the card: a value, how the card names it, and how many Library songs it has. */
export interface SmartRuleChoice<V extends string | SmartAlbum = string | SmartAlbum> {
  /** Its key, as the Library keys it: what tells two choices apart. */
  readonly key: string;
  /** What the rule keeps when it's chosen. */
  readonly value: V;
  readonly name: string;
  /** Under the name: an album's album artist; null for a genre or an artist. */
  readonly line: string | null;
  /** Its Library songs, missing ones too. */
  readonly count: number;
  /** Whether the rule has it: checked as the card opens. */
  readonly chosen: boolean;
}

/** The keys a song has for [field]. */
const songKeys = (field: SmartListRule["field"], song: SmartSong): readonly string[] => {
  if (field === "artist") return song.artistKeys ?? [];
  const key = field === "genre" ? song.genreKey : song.albumKey;
  return key === null || key === undefined ? [] : [key];
};

/** A rule's value's key, as the rule matches it. */
const valueKey = (value: string | SmartAlbum): string =>
  typeof value === "string" ? identityKey(value) : albumKey(value.title, value.artist);

/** What a rule on [field] keeps for the Library's [name]; null for one it can't keep. */
const valueOf = (
  field: SmartListRule["field"],
  name: SmartValueName,
): string | SmartAlbum | null => {
  const value =
    field !== "album"
      ? name.name
      : name.artist === undefined
        ? null
        : { title: name.name, artist: name.artist };
  return value !== null && isSmartListValue(value) ? value : null;
};

/**
 * The card's rows for [rule]: its own values first, in its order (one this
 * Library lacks with 0 songs, so it can be unchosen), then each of [names]
 * that has a Library song in [songs] and a rule can keep, in the Library's
 * order (by sort key).
 * The order holds while the card is open, so a tap never moves a row.
 */
export const smartRuleChoices = (
  rule: SmartListRule,
  names: readonly SmartValueName[],
  songs: readonly SmartSong[],
): readonly SmartRuleChoice[] => {
  const counts = new Map<string, number>();
  for (const song of songs) {
    for (const key of songKeys(rule.field, song)) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const choices: SmartRuleChoice[] = [];
  const listed = new Set<string>();
  for (const value of rule.value as readonly (string | SmartAlbum)[]) {
    const key = valueKey(value);
    if (listed.has(key)) continue;
    listed.add(key);
    choices.push({
      key,
      value,
      name: typeof value === "string" ? value : value.title,
      line: typeof value === "string" ? null : value.artist,
      count: counts.get(key) ?? 0,
      chosen: true,
    });
  }
  const rest = names
    .filter((name) => !listed.has(name.key) && (counts.get(name.key) ?? 0) > 0)
    .sort((a, b) => compareStrings(a.sort, b.sort) || compareStrings(a.key, b.key));
  for (const name of rest) {
    const value = valueOf(rule.field, name);
    // One a rule couldn't keep (an album with no album artist, a name too long) isn't offered.
    if (value === null) continue;
    listed.add(name.key);
    choices.push({
      key: name.key,
      value,
      name: name.name,
      line: rule.field === "album" ? (name.artist ?? null) : null,
      count: counts.get(name.key)!,
      chosen: false,
    });
  }
  return choices;
};

/**
 * The card's rows as its search narrows them, matched as the Library's Find
 * matches its Genres, Artists and Albums (an album by title and album artist).
 * Nothing is prepared until the first query.
 */
export const smartRuleChoiceList = (
  choices: readonly SmartRuleChoice[],
): FindableList<SmartRuleChoice> =>
  createFindableList(
    choices,
    (choice) =>
      // A genre and an artist both find by their name.
      choice.line !== null ? albumFindText(choice.name, choice.line) : genreFindText(choice.name),
    true,
  );
