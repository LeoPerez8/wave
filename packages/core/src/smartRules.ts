/**
 * The owner's rules for a smart playlist (phase 2 of smart playlists, spec
 * #2816): Forgotten favorites, Just arrived and Never played can follow rules
 * the owner sets in place of Wave's own. One pure module owns them: their
 * shape, what's stored and synced, which songs they pick and in what order,
 * the ✦ line that describes them, and each playlist's original rules. Made for
 * you's `madeForYouPlaylists` runs them, so Home, the page, Playlists and
 * Android Auto keep one source.
 *
 * The shape is `{ version, match, rules: { field, op, value }[], limit }`. A
 * field, an operator, a value, a limit or a version this Wave doesn't know
 * (a newer Wave's) reads as a newer rule set: kept exactly as stored, never
 * dropped or rewritten, and the playlist shows nothing rather than a wrong
 * list. A later field adds its entry to `FIELDS`, its member of `SmartRule`
 * and its texts; nothing else here changes.
 */

import type { Catalogue } from "./catalogueEn.ts";
import { albumKey, identityKey } from "./library.ts";
import type { MadeForYouListening } from "./madeForYou.ts";
import { byAdded, dailyDrawScore, localDayStart, monthsBefore } from "./madeForYouDays.ts";
import {
  hasKeys,
  NO_VALUE,
  type Day,
  type FieldDefinition,
  type ValueKind,
} from "./smartRuleKinds.ts";
import { SONG_FIELDS, type SmartSongFacts, type SmartSongRule } from "./smartSongRules.ts";
import { isRecord } from "./storedJson.ts";
import { SYNCED_VALUE_MAX } from "./syncedBuckets.ts";
import { listDuration } from "./time.ts";

/** The smart playlists whose rules the owner can edit. */
export type SmartRulesId = "forgotten-favorites" | "just-arrived" | "never-played";

/** The editable smart playlists, in Home's order. */
export const SMART_RULES_IDS: readonly SmartRulesId[] = [
  "forgotten-favorites",
  "just-arrived",
  "never-played",
];

/**
 * Whether the smart playlist [id] offers Edit Rules: Forgotten favorites,
 * Just arrived and Never played; Throwbacks, New releases for you and Global
 * top don't.
 */
export const isSmartRulesId = (id: string): id is SmartRulesId =>
  (SMART_RULES_IDS as readonly string[]).includes(id);

/** A period counted in local calendar days, weeks, months or years before today. */
export interface SmartPeriod {
  readonly count: number;
  readonly unit: "day" | "week" | "month" | "year";
}

/**
 * One rule: a field, an operator and its value (null for an operator that
 * takes none).
 * - Favorite: is, is not.
 * - Last played: more than a period ago, in the last period, never. A
 *   never-played favorite counts as last played the day it was starred;
 *   another never-played song isn't "more than" anything. "Never" keeps a
 *   song first played today until tomorrow.
 * - Date added: in the last period, more than a period ago.
 * - Genre, Artist and Album: `SmartListRule`.
 * - Release date, Duration, File quality and Plays: `SmartSongRule`.
 */
export type SmartRule =
  | { readonly field: "favorite"; readonly op: "is" | "isNot"; readonly value: null }
  | {
      readonly field: "lastPlayed";
      readonly op: "moreThan" | "inTheLast";
      readonly value: SmartPeriod;
    }
  | { readonly field: "lastPlayed"; readonly op: "never"; readonly value: null }
  | { readonly field: "added"; readonly op: "inTheLast" | "moreThan"; readonly value: SmartPeriod }
  | SmartSongRule
  | SmartListRule;

/**
 * An album as a rule names it: its title and its album artist, as the Library
 * tells albums apart (Core's `albumKey`).
 */
export interface SmartAlbum {
  readonly title: string;
  readonly artist: string;
}

/**
 * A rule on the song's genre, artist or album: is, or is not, one of several
 * values, kept by name (an album by title and album artist) so that they mean
 * the same on another phone. Genre is the one the Library files the song
 * under; an artist is any the song is credited to, its album artists too, as
 * the Library's artist pages count them. A value this Library lacks stays in
 * the rule and matches nothing.
 */
export type SmartListRule =
  | { readonly field: "genre"; readonly op: "is" | "isNot"; readonly value: readonly string[] }
  | { readonly field: "artist"; readonly op: "is" | "isNot"; readonly value: readonly string[] }
  | { readonly field: "album"; readonly op: "is" | "isNot"; readonly value: readonly SmartAlbum[] };

/** A rule's field. */
export type SmartField = SmartRule["field"];

/** An operator of the rule [F]'s field. */
export type SmartOp<F extends SmartField = SmartField> = Extract<SmartRule, { field: F }>["op"];

/**
 * Which songs a limit keeps, which is also the list's order: the most or the
 * least counted plays (Stats' counted plays), the newest added, the ones
 * played longest ago (a song never played first, a never-played favorite by
 * the day it was starred), or a draw that holds for the local day.
 */
export type SmartKeep =
  "mostPlayed" | "leastPlayed" | "newestAdded" | "playedLongestAgo" | "random";

/** How many songs a playlist holds at most, and which stay. */
export interface SmartLimit {
  readonly count: number;
  readonly keep: SmartKeep;
}

/**
 * A playlist's rules: whether a song must match all of them or any one, the
 * rules, and its limit (null: every song that matches, newest added first).
 */
export interface SmartRules {
  readonly match: "all" | "any";
  readonly rules: readonly SmartRule[];
  readonly limit: SmartLimit | null;
}

/**
 * What a playlist's setting holds: rules this Wave reads, or a newer Wave's
 * ([stored], exactly as kept), which this Wave neither runs nor rewrites.
 */
export type StoredSmartRules =
  | { readonly kind: "rules"; readonly rules: SmartRules }
  | { readonly kind: "newer"; readonly stored: string };

/**
 * A Library song's light row as the owner's rules read it: its listening, its length and the
 * facts the song fields read (`SmartSongFacts`); Most and Least played rank by its all-time
 * counted plays (`playCounts.allTime`, Stats' total; none counts 0).
 */
export interface SmartSong extends MadeForYouListening, SmartSongFacts {
  readonly durationMs: number;
  /**
   * The identity key (Core's `identityKey`) of the genre the Library files it
   * under; null or absent for none.
   */
  readonly genreKey?: string | null;
  /** Its album's key (Core's `albumKey`: title and album artist); absent for none. */
  readonly albumKey?: string;
  /** The identity keys of every artist it's credited to, its album artists too; absent for none. */
  readonly artistKeys?: readonly string[];
}

/** The version of the shape this Wave writes and reads. */
const VERSION = 1;

/**
 * Each playlist's original rules: phase 1's, which run unchanged while
 * nothing is stored.
 */
const ORIGINALS: Readonly<Record<SmartRulesId, SmartRules>> = {
  "forgotten-favorites": {
    match: "all",
    rules: [
      { field: "favorite", op: "is", value: null },
      { field: "lastPlayed", op: "moreThan", value: { count: 6, unit: "month" } },
    ],
    limit: { count: 50, keep: "playedLongestAgo" },
  },
  "just-arrived": {
    match: "all",
    rules: [{ field: "added", op: "inTheLast", value: { count: 30, unit: "day" } }],
    limit: null,
  },
  "never-played": {
    match: "all",
    rules: [{ field: "lastPlayed", op: "never", value: null }],
    limit: { count: 50, keep: "random" },
  },
};

/** The rules [id] follows while the owner set none: Wave's own. */
export const smartRulesOriginal = (id: SmartRulesId): SmartRules => ORIGINALS[id];

/** Where [id]'s rules are kept: a synced preference of its own, one per playlist. */
// not UI text: a key-value store key
export const smartRulesSetting = (id: SmartRulesId): string => `settings.smartRules.${id}`;

// ── Reading and storing ─────────────────────────────────────────────────────

const PERIOD_UNITS: readonly SmartPeriod["unit"][] = ["day", "week", "month", "year"];
/** Which songs a limit can keep, in the order the limit card lists them. */
const KEEPS: readonly SmartKeep[] = [
  "mostPlayed",
  "leastPlayed",
  "newestAdded",
  "playedLongestAgo",
  "random",
];

/** The most a period or a limit counts: anything above is a newer Wave's. */
const MAX_COUNT = 10_000;

const isCount = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value > 0 && value <= MAX_COUNT;

const readPeriod = (value: unknown): SmartPeriod | null =>
  isRecord(value) &&
  hasKeys(value, ["count", "unit"]) &&
  isCount(value.count) &&
  (PERIOD_UNITS as readonly unknown[]).includes(value.unit)
    ? { count: value.count, unit: value.unit as SmartPeriod["unit"] }
    : null;

/** A period's value: one this Wave reads, else 6 months when an operator switches to one. */
const PERIOD: ValueKind = {
  read: (value) => readPeriod(value) ?? undefined,
  carry: (old) => readPeriod(old) ?? { count: 6, unit: "month" },
};

const dayOf = (now: number): Day => {
  const dayBefore = (period: SmartPeriod, after: number): number => {
    if (period.unit === "day" || period.unit === "week") {
      return localDayStart(now, period.count * (period.unit === "week" ? 7 : 1) - after);
    }
    const { year, month, day } = monthsBefore(
      now,
      period.unit === "year" ? period.count * 12 : period.count,
    );
    return new Date(year, month, day + after).getTime();
  };
  return {
    today: localDayStart(now),
    start: (period) => dayBefore(period, 0),
    end: (period) => dayBefore(period, 1),
  };
};

/** Whether [song] has no counted play before today: one first played today stays until tomorrow. */
const neverPlayed = (song: SmartSong, today: number): boolean =>
  song.lastCountedAt === null || (song.lastCountedAt >= today && !song.countedBeforeToday);

/**
 * When [song] was last played, for "more than" and "played longest ago": its
 * latest counted play, else the day it became a favorite; null for neither.
 */
const lastActivity = (song: SmartSong): number | null => song.lastCountedAt ?? song.starredAt;

/** The longest name a list rule keeps: a longer one is a newer Wave's. */
const MAX_NAME = 1_000;

const isName = (value: unknown): value is string =>
  typeof value === "string" && value.trim() !== "" && value.length <= MAX_NAME;

/**
 * Whether a genre, artist or album rule can keep [value]: a name, or an album's title and album
 * artist, each not blank and not too long. The value card offers no other.
 */
export const isSmartListValue = (value: string | SmartAlbum): boolean =>
  typeof value === "string" ? isName(value) : isName(value.title) && isName(value.artist);

/** A list rule's stored names: at least one. */
const readNames = (value: unknown): readonly string[] | null =>
  Array.isArray(value) && value.length > 0 && value.every(isName) ? [...value] : null;

/** A list rule's stored albums, each its title and album artist: at least one. */
const readAlbums = (value: unknown): readonly SmartAlbum[] | null =>
  Array.isArray(value) &&
  value.length > 0 &&
  value.every(
    (album) =>
      isRecord(album) &&
      hasKeys(album, ["title", "artist"]) &&
      isName(album.title) &&
      isName(album.artist),
  )
    ? value.map((album: { title: string; artist: string }) => ({
        title: album.title,
        artist: album.artist,
      }))
    : null;

/** A list rule's values (at least one stored); switching between is and is not keeps them. */
const listOf = (read: (value: unknown) => readonly unknown[] | null): ValueKind => ({
  read: (value) => read(value) ?? undefined,
  carry: (old) => (Array.isArray(old) ? old : []),
});

/** Genre's and Artist's names. */
const NAMES = listOf(readNames);

/** Album's albums, each its title and album artist. */
const ALBUMS = listOf(readAlbums);

/**
 * A list rule's field (Genre, Artist, Album): a song matches "is" when one of
 * the keys [keys] gives it is one of the keys its values stand for as the
 * Library keys them ([valueKey]), and "is not" when none is. The ✦ line and
 * its row name as many values as fit (`listedValues`).
 */
const listField = <R extends SmartListRule>(
  kind: ValueKind,
  added: R,
  keys: (song: SmartSong) => readonly (string | null | undefined)[],
  valueKey: (value: R["value"][number]) => string,
): FieldDefinition<SmartRule, SmartSong> =>
  definition<R>({
    card: "list",
    group: "song",
    phrase: (rule, strings) =>
      strings.smartRules.line[rule.field][rule.op](listedValues(rule, strings)),
    value: (rule, strings) => strings.smartRules.value[rule.op](listedValues(rule, strings)),
    ops: { is: kind, isNot: kind },
    added,
    matches: (rule) => {
      const wanted = new Set((rule.value as readonly R["value"][number][]).map(valueKey));
      const is = rule.op === "is";
      return (song) => keys(song).some((key) => key != null && wanted.has(key)) === is;
    },
  });

/** A time rule's row value: "never", "more than 6 months ago", "in the last 30 days". */
const timeValue = (rule: Rule<"lastPlayed"> | Rule<"added">, strings: Catalogue): string =>
  rule.op === "never"
    ? strings.smartRules.value.never
    : strings.smartRules.value[rule.op](rule.value.count, rule.value.unit);

/** A field's definition for its own rules, as `FIELDS` holds it. */
const definition = <R extends SmartRule>(
  field: FieldDefinition<R, SmartSong>,
): FieldDefinition<SmartRule, SmartSong> =>
  field as unknown as FieldDefinition<SmartRule, SmartSong>;

type Rule<F extends SmartField> = Extract<SmartRule, { field: F }>;

const NO_KEYS: readonly string[] = [];

/**
 * What each field this Wave knows does (`FieldDefinition`): its operators and the value each
 * takes, the rule Add Rule starts it with, which songs a rule of it matches at [day] (`dayOf`),
 * its texts, its value card and its group, in Add Rule's order. Genre, Artist and Album are
 * list fields (`listField`); Release date, Duration, File quality and Plays are
 * `smartSongRules.ts`'s.
 */
const FIELDS: Readonly<Record<SmartField, FieldDefinition<SmartRule, SmartSong>>> = {
  genre: listField<Rule<"genre">>(
    NAMES,
    { field: "genre", op: "is", value: [] },
    (song) => [song.genreKey],
    identityKey,
  ),
  artist: listField<Rule<"artist">>(
    NAMES,
    { field: "artist", op: "is", value: [] },
    (song) => song.artistKeys ?? NO_KEYS,
    identityKey,
  ),
  album: listField<Rule<"album">>(
    ALBUMS,
    { field: "album", op: "is", value: [] },
    (song) => [song.albumKey],
    (album) => albumKey(album.title, album.artist),
  ),
  released: definition(SONG_FIELDS.released),
  duration: definition(SONG_FIELDS.duration),
  quality: definition(SONG_FIELDS.quality),
  favorite: definition<Rule<"favorite">>({
    card: "favorite",
    group: "listening",
    phrase: (rule, strings) => strings.smartRules.line.favorite[rule.op],
    value: (rule, strings) => strings.smartRules.favorite[rule.op],
    ops: { is: NO_VALUE, isNot: NO_VALUE },
    added: { field: "favorite", op: "is", value: null },
    matches: (rule) => (song) => (song.starredAt !== null) === (rule.op === "is"),
  }),
  plays: definition(SONG_FIELDS.plays),
  lastPlayed: definition<Rule<"lastPlayed">>({
    card: "time",
    group: "listening",
    phrase: (rule, strings) => {
      const line = strings.smartRules.line.lastPlayed;
      return rule.op === "never" ? line.never : line[rule.op](rule.value.count, rule.value.unit);
    },
    value: timeValue,
    ops: { moreThan: PERIOD, inTheLast: PERIOD, never: NO_VALUE },
    added: { field: "lastPlayed", op: "moreThan", value: { count: 6, unit: "month" } },
    matches: (rule, day) => {
      if (rule.op === "never") return (song) => neverPlayed(song, day.today);
      if (rule.op === "inTheLast") {
        const start = day.start(rule.value);
        return (song) => song.lastCountedAt !== null && song.lastCountedAt >= start;
      }
      const end = day.end(rule.value);
      return (song) => {
        const last = lastActivity(song);
        return last !== null && last < end;
      };
    },
  }),
  added: definition<Rule<"added">>({
    card: "time",
    group: "listening",
    phrase: (rule, strings) =>
      strings.smartRules.line.added[rule.op](rule.value.count, rule.value.unit),
    value: timeValue,
    ops: { inTheLast: PERIOD, moreThan: PERIOD },
    added: { field: "added", op: "inTheLast", value: { count: 30, unit: "day" } },
    matches: (rule, day) => {
      if (rule.op === "inTheLast") {
        const start = day.start(rule.value);
        return (song) => song.addedAt >= start;
      }
      const end = day.end(rule.value);
      return (song) => song.addedAt < end;
    },
  }),
};

const isField = (field: unknown): field is SmartField =>
  typeof field === "string" && Object.hasOwn(FIELDS, field);

/** A stored rule as this Wave reads it; null for one it doesn't know. */
const readRule = (value: unknown): SmartRule | null => {
  if (!isRecord(value) || !hasKeys(value, ["field", "op", "value"]) || !isField(value.field)) {
    return null;
  }
  const { op } = value;
  if (typeof op !== "string" || !Object.hasOwn(FIELDS[value.field].ops, op)) return null;
  const read = FIELDS[value.field].ops[op]!.read(value.value);
  return read === undefined ? null : ({ field: value.field, op, value: read } as SmartRule);
};

const readLimit = (value: unknown): SmartLimit | null | undefined => {
  if (value === null) return null;
  return isRecord(value) &&
    hasKeys(value, ["count", "keep"]) &&
    isCount(value.count) &&
    (KEEPS as readonly unknown[]).includes(value.keep)
    ? { count: value.count, keep: value.keep as SmartKeep }
    : undefined;
};

/**
 * A playlist's rules from what its setting stores: null for nothing (it
 * follows its original rules); rules this Wave reads; or, for anything else
 * (a newer Wave's version, field, operator, value or limit, or text that isn't
 * a rule set at all), the stored text kept as it is.
 */
export const parseSmartRules = (stored: string | null): StoredSmartRules | null => {
  if (stored === null || stored === "") return null;
  const newer: StoredSmartRules = { kind: "newer", stored };
  let value: unknown;
  try {
    value = JSON.parse(stored);
  } catch {
    return newer;
  }
  if (
    !isRecord(value) ||
    !hasKeys(value, ["version", "match", "rules", "limit"]) ||
    value.version !== VERSION ||
    (value.match !== "all" && value.match !== "any") ||
    !Array.isArray(value.rules)
  ) {
    return newer;
  }
  const rules = value.rules.map(readRule);
  const limit = readLimit(value.limit);
  if (limit === undefined || rules.some((rule) => rule === null)) return newer;
  return {
    kind: "rules",
    rules: { match: value.match, rules: rules as SmartRule[], limit },
  };
};

/** The text [rules] store as. */
const textOf = (rules: SmartRules): string =>
  JSON.stringify({
    version: VERSION,
    match: rules.match,
    rules: rules.rules.map(({ field, op, value }) => ({ field, op, value })),
    limit: rules.limit === null ? null : { count: rules.limit.count, keep: rules.limit.keep },
  });

/**
 * What [id]'s setting stores for [rules]: null (nothing) for none or for
 * rules equal to the original, so saving the original stores nothing; a
 * newer Wave's text exactly as it was read.
 */
export const storedSmartRules = (
  id: SmartRulesId,
  rules: StoredSmartRules | null,
): string | null => {
  if (rules === null) return null;
  if (rules.kind === "newer") return rules.stored;
  return sameSmartRules(rules.rules, smartRulesOriginal(id)) ? null : textOf(rules.rules);
};

/** Whether [a] and [b] are the same rules: the same match, rules in the same order and limit. */
export const sameSmartRules = (a: SmartRules, b: SmartRules): boolean => textOf(a) === textOf(b);

/** Whether two settings' values are the same. */
export const sameStoredSmartRules = (
  a: StoredSmartRules | null,
  b: StoredSmartRules | null,
): boolean => {
  if (a === null || b === null) return a === b;
  if (a.kind === "newer" || b.kind === "newer") {
    return (
      a.kind === b.kind && (a as { stored: string }).stored === (b as { stored: string }).stored
    );
  }
  return sameSmartRules(a.rules, b.rules);
};

/**
 * The rules [id] has from the owner: null while it follows its original rules
 * (nothing stored, or the original itself, from another phone).
 */
export const ownSmartRules = (
  id: SmartRulesId,
  stored: StoredSmartRules | null | undefined,
): StoredSmartRules | null =>
  stored === null ||
  stored === undefined ||
  (stored.kind === "rules" && sameSmartRules(stored.rules, smartRulesOriginal(id)))
    ? null
    : stored;

/**
 * Whether Save keeps [rules]: at least one rule, what it stores fits a synced
 * preference (`SYNCED_VALUE_MAX`), and this Wave reads it back as rules (never
 * as a newer Wave's, which would leave the playlist with nothing to edit).
 */
export const smartRulesSaveable = (rules: SmartRules): boolean =>
  rules.rules.length > 0 &&
  rules.rules.every(smartRuleComplete) &&
  textOf(rules).length <= SYNCED_VALUE_MAX &&
  parseSmartRules(textOf(rules))?.kind === "rules";

/** Whether [rule] has its value: a list rule (genre, artist, album) needs one at least. */
export const smartRuleComplete = (rule: SmartRule): boolean =>
  !Array.isArray(rule.value) || rule.value.length > 0;

// ── Picking ─────────────────────────────────────────────────────────────────

/** [song]'s counted plays in all, as Stats counts them; 0 when none were read. */
const plays = (song: SmartSong): number => song.playCounts?.allTime ?? 0;

/** The order a limit's [keep] gives at [now]. */
const ORDERS: Readonly<Record<SmartKeep, (now: number) => (a: SmartSong, b: SmartSong) => number>> =
  {
    mostPlayed: () => (a, b) => plays(b) - plays(a) || byAdded(a, b),
    leastPlayed: () => (a, b) => plays(a) - plays(b) || byAdded(a, b),
    playedLongestAgo: () => (a, b) =>
      (lastActivity(a) ?? -Infinity) - (lastActivity(b) ?? -Infinity) || byAdded(a, b),
    random: (now) => {
      const scores = new Map<SmartSong, number>();
      const score = (song: SmartSong): number => {
        let value = scores.get(song);
        if (value === undefined) scores.set(song, (value = dailyDrawScore(now, song)));
        return value;
      };
      return (a, b) => score(a) - score(b) || byAdded(a, b);
    },
    newestAdded: () => byAdded,
  };

/**
 * The songs of [songs] that [rules] pick at [now], in the playlist's order:
 * those that match all the rules (or any one, with "any"), never one
 * [excluded] leaves out (a disliked song), then the limit's, which keeps the
 * first of its order; with no limit, every match, newest added first. No
 * rule matches nothing. Ties go to date added, newest first, then the id.
 */
export const smartRulesPick = <T extends SmartSong>(
  rules: SmartRules,
  songs: readonly T[],
  now: number,
  excluded: (song: T) => boolean,
): T[] => {
  if (rules.rules.length === 0) return [];
  const day = dayOf(now);
  const tests = rules.rules.map((rule) => FIELDS[rule.field].matches(rule, day));
  const matched = songs.filter(
    (song) =>
      (rules.match === "all"
        ? tests.every((matches) => matches(song))
        : tests.some((matches) => matches(song))) && !excluded(song),
  );
  if (rules.limit === null) return matched.sort(byAdded);
  return matched.sort(ORDERS[rules.limit.keep](now)).slice(0, rules.limit.count);
};

/** What the editor's live line counts: the songs [rules] would pick now, and their length. */
export interface SmartRulesPreview {
  readonly count: number;
  readonly durationMs: number;
}

/** The songs and length [rules] would pick from [songs] at [now] (`smartRulesPick`). */
export const smartRulesPreview = <T extends SmartSong>(
  rules: SmartRules,
  songs: readonly T[],
  now: number,
  excluded: (song: T) => boolean,
): SmartRulesPreview => {
  const picked = smartRulesPick(rules, songs, now, excluded);
  return {
    count: picked.length,
    durationMs: picked.reduce((sum, song) => sum + song.durationMs, 0),
  };
};

// ── Texts ───────────────────────────────────────────────────────────────────

/** How the ✦ line names [rule], in [strings]' language (its field's `phrase`). */
const phrase = (rule: SmartRule, strings: Catalogue): string =>
  FIELDS[rule.field].phrase(rule, strings);

/** How long a list rule's names may run before the rest is counted ("and 4 more"). */
const LISTED_LENGTH = 30;

/** A value's name as a rule's row says it: an album by its title alone. */
const valueName = (value: string | SmartAlbum): string =>
  typeof value === "string" ? value : value.title;

/**
 * [rule]'s values as its row and the ✦ line name them: as many of the first
 * as fit `LISTED_LENGTH` (one at least, whole however long), then how many
 * more. The text wraps, so nothing is cut.
 */
const listedValues = (rule: SmartListRule, strings: Catalogue): string => {
  const names = (rule.value as readonly (string | SmartAlbum)[]).map(valueName);
  let shown = 1;
  let length = names[0]?.length ?? 0;
  while (shown < names.length && length + 2 + names[shown]!.length <= LISTED_LENGTH) {
    length += 2 + names[shown]!.length;
    shown += 1;
  }
  return strings.smartRules.listed(names.slice(0, shown), names.length - shown);
};

const capitalised = (text: string): string => text.charAt(0).toLocaleUpperCase() + text.slice(1);

/**
 * What the owner's [stored] rules for [id] let in, as the ✦ line under its
 * name says it ("Favorite · played more than 3 months ago", "… or …" with
 * Any rule); a newer Wave's rules say so. Null while it follows its original
 * rules: Made for you's own line (`madeForYouLine`) stands.
 */
export const smartRulesDescription = (
  id: SmartRulesId,
  stored: StoredSmartRules | null | undefined,
  strings: Catalogue,
): string | null => {
  const own = ownSmartRules(id, stored);
  if (own === null) return null;
  if (own.kind === "newer") return strings.smartRules.newer;
  return capitalised(
    own.rules.rules
      .map((rule) => phrase(rule, strings))
      .join(strings.smartRules.line[own.rules.match]),
  );
};

/**
 * How the empty sentence names [rule]: the words its field gives for it there (`empty.rule`),
 * else as the ✦ line names it. A later field needs no words of its own unless the line's don't
 * read in the sentence.
 */
const emptyPhrase = (rule: SmartRule, strings: Catalogue): string => {
  // Typed by field and op, so the unused-strings check sees which entries this reads.
  const own: Readonly<Partial<Record<SmartField, Readonly<Partial<Record<SmartOp, string>>>>>> =
    strings.smartRules.empty.rule;
  return own[rule.field]?.[rule.op] ?? phrase(rule, strings);
};

/**
 * Why a playlist with the owner's [stored] rules for [id] is empty, from its rules ("There's no
 * song in your Library that's a favorite and played more than 3 months ago."): each rule's words
 * joined by commas, the last two by "and" (all rules) or "or" (any one). Null while it follows
 * its original rules, whose phase 1 sentence stands (`madeForYouEmpty`), and for a newer Wave's.
 */
export const smartRulesEmpty = (
  id: SmartRulesId,
  stored: StoredSmartRules | null | undefined,
  strings: Catalogue,
): string | null => {
  const own = ownSmartRules(id, stored);
  if (own === null || own.kind === "newer") return null;
  const words = own.rules.rules.map((rule) => emptyPhrase(rule, strings));
  const last = words.pop();
  if (last === undefined) return null;
  const texts = strings.smartRules.empty;
  return texts.sentence(
    words.length === 0 ? last : `${words.join(", ")}${texts[own.rules.match]}${last}`,
  );
};

/** A rule's row in the editor: its field's name and its value ("Last played", "more than 6 months ago"). */
export interface SmartRuleText {
  readonly field: string;
  readonly value: string;
}

/** [rule]'s row text, which TalkBack reads as field and value (its field's `value`). */
export const smartRuleText = (rule: SmartRule, strings: Catalogue): SmartRuleText => ({
  field: strings.smartRules.fields[rule.field],
  value: FIELDS[rule.field].value(rule, strings),
});

/** The editor's live line: "Now: 38 songs · 2 h 41 min" ("Now: 0 songs" with none). */
export const smartRulesNowLine = (preview: SmartRulesPreview, strings: Catalogue): string => {
  const songs = strings.library.songCount(preview.count);
  const length = listDuration(preview.durationMs, strings.library);
  return strings.smartRules.now(length === null ? songs : `${songs} · ${length}`);
};

/** The limit row's value: "50 · Random", or "No limit". */
export const smartLimitText = (limit: SmartLimit | null, strings: Catalogue): string =>
  limit === null
    ? strings.smartRules.noLimit
    : strings.smartRules.limitValue(limit.count, strings.smartRules.keep[limit.keep]);

// ── The editor's choices ────────────────────────────────────────────────────

/** Every field Add Rule lists, in its two groups: the song's own, then the owner's listening. */
const GROUPS: readonly {
  readonly group: "song" | "listening";
  readonly fields: readonly SmartField[];
}[] = (["song", "listening"] as const).map((group) => ({
  group,
  fields: (Object.keys(FIELDS) as SmartField[]).filter((field) => FIELDS[field].group === group),
}));

/** Add Rule's groups, each with its fields in order (`smartRuleAdded` adds one). */
export const smartRuleFieldGroups = (): typeof GROUPS => GROUPS;

/**
 * The rule Add Rule adds for [field], which its value card then opens on. A
 * list rule's has no value yet (`smartRuleComplete`): it joins the rules once
 * its card picks one.
 */
export const smartRuleAdded = <F extends SmartField>(field: F): Extract<SmartRule, { field: F }> =>
  FIELDS[field].added as Extract<SmartRule, { field: F }>;

/** Whether [rule] is a genre, artist or album rule, whose card lists the Library's values. */
export const isSmartListRule = (rule: SmartRule): rule is SmartListRule =>
  FIELDS[rule.field].card === "list";

/** A rule with the value card its row opens (its field's `card`), the rule typed to match it. */
export type SmartRuleCard =
  | { readonly card: "list"; readonly rule: SmartListRule }
  | { readonly card: "favorite"; readonly rule: Rule<"favorite"> }
  | { readonly card: "time"; readonly rule: Rule<"lastPlayed"> | Rule<"added"> }
  | { readonly card: "released"; readonly rule: Rule<"released"> }
  | { readonly card: "duration"; readonly rule: Rule<"duration"> }
  | { readonly card: "quality"; readonly rule: Rule<"quality"> }
  | { readonly card: "plays"; readonly rule: Rule<"plays"> };

/** The value card [rule]'s row opens, with the rule. */
export const smartRuleCard = (rule: SmartRule): SmartRuleCard =>
  ({ card: FIELDS[rule.field].card, rule }) as SmartRuleCard;

/** [field]'s operators, in the order its card shows them. */
export const smartRuleOps = <F extends SmartField>(field: F): readonly SmartOp<F>[] =>
  Object.keys(FIELDS[field].ops) as SmartOp<F>[];

/**
 * [rule] with [op] and, for an operator that takes a value, [value] when it's one (a period, a
 * year, a number…), else what it keeps of the value it had, else the operator's default (6
 * months for a period).
 */
export const smartRuleWith = <R extends SmartRule>(
  rule: R,
  op: string,
  value: unknown = undefined,
): R => {
  const kind = FIELDS[rule.field].ops[op];
  if (kind === undefined) return rule;
  const read = value === undefined ? undefined : kind.read(value);
  return { field: rule.field, op, value: read ?? kind.carry(rule.value) } as R;
};

/** The counts the limit card offers, after No limit. */
const LIMIT_COUNTS: readonly number[] = [25, 50, 100, 250];

/**
 * The limit card's counts: No limit (null), then 25, 50, 100 and 250, with
 * [current]'s count in its place when it isn't one of them.
 */
export const smartLimitCountChoices = (current: SmartLimit | null): readonly (number | null)[] => [
  null,
  ...(current === null || LIMIT_COUNTS.includes(current.count)
    ? LIMIT_COUNTS
    : [...LIMIT_COUNTS, current.count].sort((a, b) => a - b)),
];

/**
 * Which songs a limit can keep, as the limit card lists them: Most played,
 * Least played, Most recently added, Played longest ago, Random.
 */
export const smartLimitKeepChoices = (): readonly SmartKeep[] => KEEPS;

/**
 * [limit] with the [count] or [keep] the limit card chose: null for No limit;
 * a count chosen from no limit keeps the newest added, the order the list
 * already had. Which songs stay means nothing without a limit.
 */
export const smartLimitWith = (
  limit: SmartLimit | null,
  choice: { readonly count: number | null } | { readonly keep: SmartKeep },
): SmartLimit | null => {
  if ("keep" in choice) return limit === null ? null : { count: limit.count, keep: choice.keep };
  if (choice.count === null) return null;
  return { count: choice.count, keep: limit?.keep ?? "newestAdded" };
};

/** The list rule [rule] (genre, artist, album) with [values] in place of its own. */
export const smartRuleWithValues = <R extends SmartListRule>(rule: R, values: R["value"]): R => ({
  ...rule,
  value: values,
});

/** The periods the time card offers: 1 week, 1 month, 3 and 6 months, 1 and 2 years. */
const PERIODS: readonly SmartPeriod[] = [
  { count: 1, unit: "week" },
  { count: 1, unit: "month" },
  { count: 3, unit: "month" },
  { count: 6, unit: "month" },
  { count: 1, unit: "year" },
  { count: 2, unit: "year" },
];

/** About how many days [period] is, to put periods in order. */
const roughDays = ({ count, unit }: SmartPeriod): number =>
  count * { day: 1, week: 7, month: 30.4, year: 365.25 }[unit];

/**
 * The time card's periods, shortest first: its six, and [current] in its
 * place when it isn't one of them (Just arrived's 30 days).
 */
export const smartPeriodChoices = (current: SmartPeriod | null): readonly SmartPeriod[] =>
  current === null ||
  PERIODS.some((period) => period.count === current.count && period.unit === current.unit)
    ? PERIODS
    : [...PERIODS, current].sort((a, b) => roughDays(a) - roughDays(b));
