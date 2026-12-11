/**
 * The artist page's Awards (docs/spec.md › Artist page): the artist's wins from English
 * Wikipedia's awards list when they have one (`wikipediaAwards.ts`), else from Wikidata's "award
 * received" (P166) statements, with their point in time (P585) and the work they were for
 * (P1686). Core writes the SPARQL the phone sends to Wikidata's public endpoint, reads its
 * answers, decides the name fallback and groups the wins for About; the phone only asks and saves.
 */

import type { Catalogue } from "./catalogueEn.ts";
import type { AppLanguage } from "./localisation.ts";
import {
  wikipediaAwardWins,
  wikipediaAwardsTitle,
  wikipediaAwardsTitleQuery,
  type WikipediaAsk,
  type WikipediaAwardWin,
} from "./wikipediaAwards.ts";

/**
 * The lookup's version, saved with what it found: awards saved by an older lookup (which asked
 * fewer names, or Wikidata alone) are looked up again at once rather than after their week or
 * month (`ytArtistAwardsLookupDue`).
 */
export const WIKIDATA_AWARDS_LOOKUP = 3;

/** Wikidata's public SPARQL endpoint, asked with no key. */
export const WIKIDATA_SPARQL_URL = "https://query.wikidata.org/sparql";

/** An item's label in the two languages Wave reads in; either can be missing. */
export interface WikidataLabels {
  /** English, else Wikidata's multilingual default label. */
  readonly en?: string;
  /** Brazilian Portuguese, else Portuguese. */
  readonly pt?: string;
}

/** A Wikidata item and its labels. */
export interface WikidataNamed {
  /** Its id ("Q41254"). */
  readonly id: string;
  readonly labels: WikidataLabels;
}

/**
 * One win as saved, in both languages, so a change of the app's language shows it without asking
 * again: the award received, the group of awards it belongs to (Grammy Awards for "Grammy Award
 * for Album of the Year"), or null when it belongs to none and stands as its own group.
 */
export interface WikidataAwardWin {
  readonly award: WikidataNamed;
  readonly group: WikidataNamed | null;
  /** The year of its point in time, or null without one. */
  readonly year: number | null;
  /** The work it was for, or null without one. */
  readonly work: WikidataLabels | null;
}

/** Where an artist's awards came from, as About's footer names it. */
export type ArtistAwardsSource = "wikidata" | "wikipedia";

/**
 * The artist's awards as saved with their YouTube Music page (`YtArtistPage.awards`): the wins
 * Wikipedia's awards list gave, else Wikidata's (`source` absent from those an older lookup
 * saved), or "no match" when Wikidata knew nobody by the channel id or the name, and when.
 */
export type WikidataAwardsKept =
  | {
      readonly outcome: "found";
      readonly checkedAt: number;
      /** The lookup that found them (`WIKIDATA_AWARDS_LOOKUP`); absent from the first two. */
      readonly lookup?: number;
      readonly source?: "wikidata";
      readonly wins: readonly WikidataAwardWin[];
    }
  | {
      readonly outcome: "found";
      readonly source: "wikipedia";
      readonly checkedAt: number;
      readonly lookup?: number;
      readonly wins: readonly WikipediaAwardWin[];
    }
  | {
      readonly outcome: "unmatched";
      readonly checkedAt: number;
      /** The lookup that found no match (`WIKIDATA_AWARDS_LOOKUP`); absent from the first one. */
      readonly lookup?: number;
    };

/** What a Wikidata answer about an artist's awards says. */
export type WikidataAwardsRead =
  /** The artist was found: their item and wins, none when they have no award. */
  | { readonly status: "found"; readonly item: string; readonly wins: readonly WikidataAwardWin[] }
  /** Nobody in Wikidata has that YouTube channel id (or item). */
  | { readonly status: "unmatched" }
  /** Not a SPARQL answer Wave can read. */
  | { readonly status: "unreadable" };

/** "Group of awards" (Q107655869): Grammy Awards, Academy Awards, BRIT Awards… */
const GROUP_OF_AWARDS = "Q107655869";
/** Human (Q5), musician (Q639669) and musical group (Q215380). */
const HUMAN = "Q5";
const MUSICIAN = "Q639669";
const MUSICAL_GROUP = "Q215380";

/** The label languages asked, each a variable suffix: read back into `WikidataLabels`. */
const LABEL_LANGUAGES = [
  ["en", "en"],
  ["mul", "mul"],
  ["ptbr", "pt-br"],
  ["pt", "pt"],
] as const;

/** OPTIONAL label patterns for [variable], one per language, each binding at most one label. */
// not UI text: a SPARQL query's patterns
const labelPatterns = (variable: string): string =>
  LABEL_LANGUAGES.map(
    ([suffix, tag]) =>
      `OPTIONAL { ?${variable} rdfs:label ?${variable}_${suffix} . FILTER(LANG(?${variable}_${suffix}) = "${tag}") }`,
  ).join("\n");

/** A YouTube channel id as YouTube Music's artist browse ids write it ("UC…"). */
const CHANNEL_ID = /^[A-Za-z0-9_-]{1,64}$/;
const ITEM_ID = /^Q[1-9][0-9]{0,11}$/;

/**
 * The query for an artist's awards, by the YouTube channel id (P2397) their YouTube Music browse
 * id is, or by their Wikidata item once the name found it. Deprecated statements are left out.
 * Null for an id that isn't one, so nothing else is ever sent.
 */
export const wikidataAwardsQuery = (
  by: { readonly channelId: string } | { readonly item: string },
): string | null => {
  let artist: string;
  if ("channelId" in by) {
    if (!CHANNEL_ID.test(by.channelId)) return null;
    artist = `?item wdt:P2397 "${by.channelId}" .`;
  } else {
    if (!ITEM_ID.test(by.item)) return null;
    artist = `VALUES ?item { wd:${by.item} }`;
  }
  const labels = LABEL_LANGUAGES.flatMap(([suffix]) =>
    ["award", "group", "work"].map((variable) => `?${variable}_${suffix}`),
  ).join(" ");
  // not UI text: a SPARQL query
  return `SELECT ?item ?st ?award ?group ?time ?work ${labels} WHERE {
${artist}
OPTIONAL {
?item p:P166 ?st .
?st ps:P166 ?award ; wikibase:rank ?rank .
FILTER(?rank != wikibase:DeprecatedRank)
OPTIONAL { ?st pq:P585 ?time }
OPTIONAL { ?st pq:P1686 ?work .
${labelPatterns("work")} }
OPTIONAL { ?award wdt:P361|wdt:P31 ?group . ?group wdt:P31 wd:${GROUP_OF_AWARDS} .
${labelPatterns("group")} }
${labelPatterns("award")}
}
}`;
};

/** [name] with each word's first letter upper case: "twenty one pilots" → "Twenty One Pilots". */
const titleCase = (name: string): string =>
  name.replace(
    /(^|\s)(\p{Ll})/gu,
    (_, space: string, letter: string) => space + letter.toUpperCase(),
  );

/**
 * The query for the name fallback: the humans with a music occupation, and the musical groups,
 * whose English (or multilingual) label is one of [names], each as given and in Title Case (a
 * label matches only with its own capitals, and tags often write a name in lower case), three at
 * most (two already refuse). Null without a name that isn't blank.
 */
export const wikidataArtistQuery = (names: string | readonly string[]): string | null => {
  const given = (typeof names === "string" ? [names] : names)
    .map((name) => name.trim())
    .filter((name) => name !== "");
  if (given.length === 0) return null;
  // JSON's string escapes are SPARQL's: quotes, backslashes and control characters.
  // not UI text: a SPARQL query's literals
  const literals = [...new Set(given.flatMap((name) => [name, titleCase(name)]))]
    .map((name) => JSON.stringify(name))
    .map((literal) => `${literal}@en ${literal}@mul`)
    .join(" ");
  // not UI text: a SPARQL query
  return `SELECT DISTINCT ?item WHERE {
VALUES ?name { ${literals} }
?item rdfs:label ?name .
{ ?item wdt:P31 wd:${HUMAN} ; wdt:P106/wdt:P279* wd:${MUSICIAN} . }
UNION { ?item wdt:P31/wdt:P279* wd:${MUSICAL_GROUP} . }
} LIMIT 3`;
};

/** The URL a SPARQL [query] is sent to, its answer asked as JSON. */
export const wikidataQueryUrl = (query: string): string =>
  `${WIKIDATA_SPARQL_URL}?format=json&query=${encodeURIComponent(query)}`;

/** A SPARQL JSON binding: each variable's value. */
type Binding = Readonly<Record<string, { readonly value?: unknown } | undefined>>;

/** The rows of a SPARQL JSON [answer], or null when it isn't one. */
const bindingsOf = (answer: unknown): readonly Binding[] | null => {
  if (typeof answer !== "object" || answer === null) return null;
  const results = (answer as { readonly results?: unknown }).results;
  if (typeof results !== "object" || results === null) return null;
  const bindings = (results as { readonly bindings?: unknown }).bindings;
  return Array.isArray(bindings)
    ? bindings.filter((row): row is Binding => typeof row === "object" && row !== null)
    : null;
};

/** A variable's value as text, or undefined when it's unbound or blank. */
const valueOf = (row: Binding, variable: string): string | undefined => {
  const value = row[variable]?.value;
  return typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;
};

const ENTITY = /^https?:\/\/www\.wikidata\.org\/entity\/(Q[0-9]+)$/;

/** An entity variable's item id ("Q41254"), or undefined. */
const itemOf = (row: Binding, variable: string): string | undefined =>
  ENTITY.exec(valueOf(row, variable) ?? "")?.[1];

/** A variable's labels from its per-language label variables. */
const labelsOf = (row: Binding, variable: string): WikidataLabels => {
  const en = valueOf(row, `${variable}_en`) ?? valueOf(row, `${variable}_mul`);
  const pt = valueOf(row, `${variable}_ptbr`) ?? valueOf(row, `${variable}_pt`);
  return { ...(en === undefined ? {} : { en }), ...(pt === undefined ? {} : { pt }) };
};

/** The year of a point in time ("2013-02-24T00:00:00Z"), or null; a year BC is null. */
const yearOf = (time: string | undefined): number | null => {
  const year = /^(\d{4})-/.exec(time ?? "")?.[1];
  return year === undefined ? null : Number(year);
};

/**
 * What an answer to `wikidataAwardsQuery` says: the artist's item and each "award received"
 * statement once (the query repeats a statement for each way its award belongs to a group), a
 * statement for several works once per work, since each is a win (Top Rock Album for two albums);
 * or no match when no row names an artist, or unreadable for anything that isn't a SPARQL answer.
 */
export const wikidataAwardWins = (answer: unknown): WikidataAwardsRead => {
  const rows = bindingsOf(answer);
  if (rows === null) return { status: "unreadable" };
  let item: string | undefined;
  const wins = new Map<string, WikidataAwardWin>();
  for (const row of rows) {
    item ??= itemOf(row, "item");
    const statement = valueOf(row, "st");
    const award = itemOf(row, "award");
    const workValue = valueOf(row, "work");
    const key = `${statement} ${workValue ?? ""}`;
    if (statement === undefined || award === undefined || wins.has(key)) continue;
    const group = itemOf(row, "group");
    const work = workValue === undefined ? null : labelsOf(row, "work");
    wins.set(key, {
      award: { id: award, labels: labelsOf(row, "award") },
      group:
        group === undefined || group === award
          ? null
          : { id: group, labels: labelsOf(row, "group") },
      year: yearOf(valueOf(row, "time")),
      work,
    });
  }
  return item === undefined
    ? { status: "unmatched" }
    : { status: "found", item, wins: [...wins.values()] };
};

/**
 * The name fallback's answer to `wikidataArtistQuery`: the item when exactly one musician or
 * musical group has that name, else null, so a namesake's awards never show.
 */
export const wikidataArtistMatch = (answer: unknown): string | null => {
  const items = new Set((bindingsOf(answer) ?? []).flatMap((row) => itemOf(row, "item") ?? []));
  return items.size === 1 ? [...items][0]! : null;
};

/** A win as About lists it under its award: the category, its year and the work. */
export interface ArtistAwardWin {
  /** The award received when its group is the row ("Grammy Award for Album of the Year"); null when the award is the row itself. */
  readonly category: string | null;
  readonly year: number | null;
  readonly work: string | null;
}

/** An award About lists, with the artist's wins of it. */
export interface ArtistAward {
  /** The group's (or the award's own) item id. */
  readonly id: string;
  readonly award: string;
  /** The years it was won, distinct, newest first. */
  readonly years: readonly number[];
  /** Newest first; a win without a year last. */
  readonly wins: readonly ArtistAwardWin[];
}

/** [labels] in [language], else English; undefined without either. */
const labelIn = (labels: WikidataLabels, language: AppLanguage): string | undefined =>
  (language === "pt-BR" ? labels.pt : undefined) ?? labels.en;

const byText = (a: string | null, b: string | null): number =>
  a === b ? 0 : a === null ? 1 : b === null ? -1 : a < b ? -1 : 1;

/** Latest year first, none last. */
const byYear = (a: number | null, b: number | null): number => (b ?? -Infinity) - (a ?? -Infinity);

/**
 * The artist's awards as About lists them: the [wins] grouped by award (their group of awards,
 * else the award itself), labels in [language] falling back to English, a win with no label in
 * either left out. The award with the most wins comes first, then the one won latest, then by
 * name; each award's wins newest first.
 */
export const wikidataAwards = (
  wins: readonly WikidataAwardWin[],
  language: AppLanguage,
): ArtistAward[] => {
  const groups = new Map<string, { award: string; wins: ArtistAwardWin[] }>();
  for (const win of wins) {
    const row = win.group ?? win.award;
    const award = labelIn(row.labels, language);
    const category = win.group === null ? null : (labelIn(win.award.labels, language) ?? null);
    if (award === undefined || (win.group !== null && category === null)) continue;
    const work = win.work === null ? null : (labelIn(win.work, language) ?? null);
    const group = groups.get(row.id) ?? { award, wins: [] };
    group.wins.push({ category, year: win.year, work });
    groups.set(row.id, group);
  }
  return ordered(groups);
};

/**
 * Wikipedia's [wins] as About lists them: grouped by their ceremony, the category under it, in
 * English whatever the app's language, ordered as `wikidataAwards` orders them.
 */
export const wikipediaAwards = (wins: readonly WikipediaAwardWin[]): ArtistAward[] => {
  const groups = new Map<string, { award: string; wins: ArtistAwardWin[] }>();
  for (const { award, category, year, work } of wins) {
    const group = groups.get(award) ?? { award, wins: [] };
    group.wins.push({ category, year, work });
    groups.set(award, group);
  }
  return ordered(groups);
};

/** The artist's awards for About, and where they came from. */
export interface ArtistAwardList {
  readonly source: ArtistAwardsSource;
  readonly awards: readonly ArtistAward[];
}

/**
 * The awards [kept] with the artist's page as About lists them, in [language]: Wikipedia's or
 * Wikidata's, with their source; none for no match or nothing kept.
 */
export const artistAwards = (
  kept: WikidataAwardsKept | undefined,
  language: AppLanguage,
): ArtistAwardList =>
  kept?.outcome !== "found"
    ? { source: "wikidata", awards: [] }
    : kept.source === "wikipedia"
      ? { source: "wikipedia", awards: wikipediaAwards(kept.wins) }
      : { source: "wikidata", awards: wikidataAwards(kept.wins, language) };

/**
 * [groups] as About lists them: the award with the most wins first, then the one won latest, then
 * by name; each award's wins newest first.
 */
const ordered = (
  groups: ReadonlyMap<string, { readonly award: string; readonly wins: ArtistAwardWin[] }>,
): ArtistAward[] => {
  const latest = (award: ArtistAward): number | null => award.years[0] ?? null;
  return (
    [...groups]
      .map(([id, group]): ArtistAward => {
        // oxlint-disable-next-line unicorn/no-array-sort -- sorts the group's own fresh array; Hermes lacks toSorted
        const sorted = group.wins.sort(
          (a, b) =>
            byYear(a.year, b.year) || byText(a.category, b.category) || byText(a.work, b.work),
        );
        const years = [...new Set(sorted.flatMap((win) => win.year ?? []))];
        return { id, award: group.award, years, wins: sorted };
      })
      // oxlint-disable-next-line unicorn/no-array-sort -- sorts the fresh array map made
      .sort(
        (a, b) =>
          b.wins.length - a.wins.length || byYear(latest(a), latest(b)) || byText(a.award, b.award),
      )
  );
};

/** How many awards About lists before Show more. */
const AWARDS_SHOWN = 4;

/** An award's row in About: its name over its line, and the wins a tap opens. */
export interface ArtistAwardRow {
  readonly id: string;
  readonly award: string;
  /** "3 wins · 2023, 2020": the wins, then their years, newest first. */
  readonly line: string;
  /**
   * Each win as the open row lists it: the year ("" without one), then the category and work; a
   * win with none of them is left out, so a row whose list is empty has nothing to open.
   */
  readonly wins: readonly { readonly year: string; readonly text: string }[];
}

/** About's Awards as drawn: the heading, the rows shown and the Show more or Show less label. */
export interface ArtistAwardsShown {
  /** "Awards · 20": every win counted. */
  readonly heading: string;
  readonly rows: readonly ArtistAwardRow[];
  /** Show more past four awards, Show less once [all] are open; null with four or fewer. */
  readonly toggle: string | null;
  /** "Source: Wikipedia" or "Source: Wikidata", as the awards came. */
  readonly source: string;
}

/**
 * About's Awards for [list] (`artistAwards`'s): the heading with the count of wins, then the
 * first four awards, or all of them once Show more is open ([all]), each with its line and its
 * wins, and the source, in [strings]' words.
 */
export const artistAwardsShown = (
  { source, awards }: ArtistAwardList,
  all: boolean,
  strings: Catalogue,
): ArtistAwardsShown => {
  const total = awards.reduce((sum, award) => sum + award.wins.length, 0);
  const shown = all ? awards : awards.slice(0, AWARDS_SHOWN);
  return {
    heading: strings.library.countedHeading(strings.library.awards, total),
    rows: shown.map(({ id, award, years, wins }) => ({
      id,
      award,
      line: [
        strings.library.awardWins(wins.length),
        ...(years.length > 0 ? [years.join(", ")] : []),
      ].join(" · "),
      wins: wins.flatMap(({ year, category, work }) =>
        year === null && category === null && work === null
          ? []
          : [
              {
                year: year === null ? "" : String(year),
                text: [category, work].filter((part) => part !== null).join(" · "),
              },
            ],
      ),
    })),
    toggle:
      awards.length <= AWARDS_SHOWN
        ? null
        : all
          ? strings.library.showLess
          : strings.library.showMore,
    source:
      source === "wikipedia" ? strings.library.awardsSourceWikipedia : strings.library.awardsSource,
  };
};

/** Sends a SPARQL query to Wikidata and gives its JSON answer; it fails when none comes. */
export type WikidataAsk = (query: string) => Promise<unknown>;

/** An answer from Wikidata or Wikipedia that Wave can't read: the lookup fails and saves nothing. */
export class WikidataUnreadable extends Error {
  constructor() {
    super("Wikidata's or Wikipedia's answer can't be read");
  }
}

/**
 * Looks the artist's awards up: their Wikidata item by the YouTube channel id their YouTube Music
 * browse id is, then, only when nobody has it, by their name and the name their YouTube Music
 * page gives ([pageName]), in one query (`wikidataArtistMatch`: one musician or musical group of
 * those names, else no match). With the item found, its English Wikipedia awards list
 * (`wikipediaAwardsTitle`) is asked of [askWikipedia] by its title alone; that page's wins when
 * it has any (`wikipediaAwardWins`), else the item's Wikidata awards. Only the browse id, then
 * the names, go to Wikidata, and only the title to Wikipedia. A request that gets no answer, or an
 * answer that can't be read, fails it, so nothing is saved.
 */
export const lookUpArtistAwards = async (
  artist: { readonly browseId: string; readonly name: string; readonly pageName?: string },
  ask: WikidataAsk,
  askWikipedia: WikipediaAsk,
  now: () => number,
): Promise<WikidataAwardsKept> => {
  const read = async (query: string | null): Promise<WikidataAwardsRead> => {
    if (query === null) return { status: "unmatched" };
    const answer = wikidataAwardWins(await ask(query));
    if (answer.status === "unreadable") throw new WikidataUnreadable();
    return answer;
  };
  let found = await read(wikidataAwardsQuery({ channelId: artist.browseId }));
  if (found.status === "unmatched") {
    const byName = wikidataArtistQuery([artist.name, artist.pageName ?? ""]);
    const item = byName === null ? null : wikidataArtistMatch(await ask(byName));
    if (item !== null) found = await read(wikidataAwardsQuery({ item }));
  }
  if (found.status !== "found")
    return { outcome: "unmatched", checkedAt: now(), lookup: WIKIDATA_AWARDS_LOOKUP };
  const titleQuery = wikipediaAwardsTitleQuery(found.item);
  const list = titleQuery === null ? null : wikipediaAwardsTitle(await ask(titleQuery));
  if (list?.status === "unreadable") throw new WikidataUnreadable();
  if (list?.status === "found") {
    const page = wikipediaAwardWins(await askWikipedia(list.title), [
      artist.name,
      artist.pageName ?? "",
    ]);
    if (page.status === "unreadable") throw new WikidataUnreadable();
    if (page.status === "found")
      return {
        outcome: "found",
        source: "wikipedia",
        checkedAt: now(),
        lookup: WIKIDATA_AWARDS_LOOKUP,
        wins: page.wins,
      };
  }
  return {
    outcome: "found",
    source: "wikidata",
    checkedAt: now(),
    lookup: WIKIDATA_AWARDS_LOOKUP,
    wins: found.wins,
  };
};
