import { en, type Catalogue } from "./catalogueEn.ts";
/**
 * Home's sections as a catalogue: every section Home can show, with its id,
 * its title and its place in the default order. The owner arranges Home from
 * it (a long press on Home's title), and other screens can draw a section of
 * it by id.
 */

import { moveItem } from "./playlists.ts";
import { readStoredRecord } from "./storedJson.ts";

/** A section of Home's catalogue, by id. */
export type HomeSectionId =
  | "new-releases"
  | "upcoming-shows"
  | "dj"
  | "discover"
  | "magic-queue"
  | "artist-mixes"
  | "in-your-orbit"
  | "made-for-you"
  | "other-orbits"
  | "from-your-library"
  | "community-playlists"
  | "recently-added"
  | "recently-played"
  | "most-played"
  | "most-played-albums"
  | "most-played-artists"
  | "favorites"
  | "stats";

/** A catalogue entry. */
export interface HomeSection {
  readonly id: HomeSectionId;
  /** Its heading on Home, and its name in Home's editor. */
  readonly title: string;
  /** It fills from the owner's plays: empty until something is played. */
  readonly fromPlays: boolean;
  /**
   * Where it joins a Home arranged before it, when that isn't after the
   * section before it in the catalogue: after the first of these that Home shows.
   */
  readonly joinsAfter?: readonly HomeSectionId[];
  /** Place it immediately before the first of these shown sections. */
  readonly joinsBefore?: readonly HomeSectionId[];
}

/**
 * Every section Home can show, in the default order. A section added here
 * shows on every Home by default, even one the owner arranged before it
 * existed (see `parseHomeArrangement`). Magic Queue and Artist mixes used to
 * be rows in Discover. Genre mixes stays out of Home for now. DJ now follows
 * Upcoming Shows and precedes Magic Queue. In your orbit follows Artist
 * mixes, so it joins those Homes right after it, and Made for you, Other
 * orbits and From your library follow In your orbit the same way. Made for
 * you fills without a play (Just arrived), so it doesn't wait for one. Community
 * playlists follows From your library, or Artist mixes on a Home without it.
 */
export const HOME_SECTIONS: readonly HomeSection[] = [
  { id: "new-releases", title: en.newReleases.title, fromPlays: false },
  { id: "upcoming-shows", title: en.upcomingShows.title, fromPlays: false },
  { id: "dj", title: en.home.sections.dj, fromPlays: false, joinsBefore: ["magic-queue"] },
  { id: "magic-queue", title: en.discover.rows["magic-queue"], fromPlays: false },
  { id: "artist-mixes", title: en.discover.rows["artist-mixes"], fromPlays: false },
  { id: "in-your-orbit", title: en.home.sections["in-your-orbit"], fromPlays: true },
  { id: "made-for-you", title: en.home.sections["made-for-you"], fromPlays: false },
  { id: "other-orbits", title: en.home.sections["other-orbits"], fromPlays: false },
  { id: "from-your-library", title: en.home.sections["from-your-library"], fromPlays: true },
  {
    id: "community-playlists",
    title: en.playbackText.communityPlaylists,
    fromPlays: false,
    joinsAfter: ["from-your-library", "artist-mixes"],
  },
  { id: "recently-added", title: en.home.sections["recently-added"], fromPlays: false },
  { id: "recently-played", title: en.home.sections["recently-played"], fromPlays: true },
  { id: "most-played", title: en.home.sections["most-played"], fromPlays: true },
  { id: "most-played-albums", title: en.home.sections["most-played-albums"], fromPlays: true },
  { id: "most-played-artists", title: en.home.sections["most-played-artists"], fromPlays: true },
  { id: "favorites", title: en.home.sections.favorites, fromPlays: false },
  { id: "stats", title: en.home.sections.stats, fromPlays: false },
];

const sectionOf = (id: HomeSectionId): HomeSection | undefined =>
  HOME_SECTIONS.find((section) => section.id === id);

/** The title of the section [id], in [strings]' language. */
export const homeSectionTitle = (id: HomeSectionId, strings: Catalogue = en): string =>
  id === "new-releases"
    ? strings.newReleases.title
    : id === "upcoming-shows"
      ? strings.upcomingShows.title
      : id === "community-playlists"
        ? strings.playbackText.communityPlaylists
        : id === "magic-queue" || id === "artist-mixes"
          ? strings.discover.rows[id]
          : strings.home.sections[id];

/** A row of Home's Discover section. */
export type DiscoverRowId = "magic-queue" | "artist-mixes" | "genre-mixes";

/** Discover's rows of mixes, which need YT Music on: each builds, saves and blends its own. */
export type MixRowId = Exclude<DiscoverRowId, "magic-queue">;

/** Discover's rows, top to bottom, each with the label over it. */
export const DISCOVER_ROWS: readonly { readonly id: DiscoverRowId; readonly title: string }[] = (
  ["magic-queue", "artist-mixes", "genre-mixes"] as const
).map((id) => ({ id, title: en.discover.rows[id] }));

/** The label over Discover's row [id], in [strings]' language. */
export const discoverRowTitle = (id: DiscoverRowId, strings: Catalogue = en): string =>
  strings.discover.rows[id];

/**
 * One thing Home lists: a section of the catalogue, the line asking for a
 * first play, or the line saying a long press on Home's title adds sections back.
 */
export type HomeItem = { readonly section: HomeSectionId } | "play-hint" | "no-sections";

/**
 * What Home lists for [arrangement]: its sections in order. With nothing
 * played yet, a line asking for a play comes before the first section plays
 * fill (where those sections would be). With every section removed, the
 * line saying how to add them back. With an [empty] Library, Home shows its
 * empty state and, under it, only the sections that need no Library (when
 * arranged): DJ, Discover, whose Artist mixes can grow from YouTube Music's
 * chart, the followed artists' New releases and Upcoming Shows, and the
 * account's Community playlists on desktop. On phones, Orbits and the
 * fallback for personal playlists can also show without a local album.
 * Genre mixes has no Home section while it is hidden.
 */
export const homeItems = (
  { sections: arrangement }: HomeArrangement,
  {
    nothingPlayed,
    empty = false,
    mobile = false,
    rankedFavorites = false,
  }: {
    readonly nothingPlayed: boolean;
    readonly empty?: boolean;
    readonly mobile?: boolean;
    /** The mobile ranking already has favorite songs to show. */ readonly rankedFavorites?: boolean;
  },
): readonly HomeItem[] => {
  if (empty)
    return listed(
      arrangement.filter(
        (id) =>
          NEEDS_NO_LIBRARY.has(id) ||
          (mobile && id === "in-your-orbit") ||
          (mobile && id === "made-for-you" && !arrangement.includes("artist-mixes")) ||
          (rankedFavorites && id === "most-played"),
      ),
      -1,
    );
  if (arrangement.length === 0) return ["no-sections"];
  return listed(
    arrangement,
    nothingPlayed
      ? arrangement.findIndex(
          (id) => sectionOf(id)?.fromPlays && !(rankedFavorites && id === "most-played"),
        )
      : -1,
  );
};

/**
 * [sections] as Home lists them, with the line asking for a play before [hintAt].
 */
const listed = (sections: readonly HomeSectionId[], hintAt: number): HomeItem[] => {
  const items: HomeItem[] = [];
  sections.forEach((id, place) => {
    if (place === hintAt) items.push("play-hint");
    items.push({ section: id });
  });
  return items;
};

/** The sections an empty Library's Home still lists. */
const NEEDS_NO_LIBRARY: ReadonlySet<HomeSectionId> = new Set([
  "dj",
  "magic-queue",
  "artist-mixes",
  "new-releases",
  "upcoming-shows",
  "community-playlists",
  "other-orbits",
]);

/** Home's shown sections and Discover rows, each in the owner's order. */
export interface HomeArrangement {
  readonly sections: readonly HomeSectionId[];
  /** Owner-shown rows, independent of whether they currently have content. */
  readonly discoverRows: readonly DiscoverRowId[];
}

/** Home before the owner arranges it: the whole catalogue in its order. */
const DEFAULT_SECTIONS = HOME_SECTIONS.map(({ id }) => id);
const DEFAULT_DISCOVER_ROWS = ["magic-queue", "artist-mixes"] as const;
const DEFAULT_HOME_ARRANGEMENT: HomeArrangement = {
  sections: DEFAULT_SECTIONS,
  discoverRows: DEFAULT_DISCOVER_ROWS,
};

/** No sections left out: a Wave that draws every section in the catalogue. */
const NO_SECTIONS: readonly HomeSectionId[] = [];

/**
 * The default arrangement for a Wave that doesn't draw [skip] (the computer has no DJ). A
 * skipped section is neither shown nor hidden there, so the Wave that draws it decides.
 */
const defaultArrangement = (skip: readonly HomeSectionId[]): HomeArrangement =>
  skip.length === 0
    ? DEFAULT_HOME_ARRANGEMENT
    : {
        ...DEFAULT_HOME_ARRANGEMENT,
        sections: DEFAULT_SECTIONS.filter((id) => !skip.includes(id)),
      };

/** Whether [a] and [b] hold the same ids in the same order. */
export const sameOrder = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((id, index) => id === b[index]);

/** Where Home's arrangement is kept, on the phone and the computer alike. */
export const HOME_ARRANGEMENT_SETTING = "settings.homeArrangement";

/**
 * The arrangement a stored value holds: the sections it shows, in its order,
 * those this Wave doesn't know left out (the Magic Queue, Artist mixes and
 * Genre mixes, now Discover's rows, among them). A catalogue section it
 * neither shows nor hides is newer than the arrangement. It shows after the
 * shown section it follows in the catalogue, on top when none does, unless
 * the catalogue names where it joins (`joinsAfter`) or what it precedes
 * (`joinsBefore`). Stats and Listening overview merge at the first shown one's place,
 * visible if either was shown. Nothing stored, or anything unreadable, is the default.
 */
export const parseHomeArrangement = (
  stored: string | null,
  skip: readonly HomeSectionId[] = NO_SECTIONS,
): HomeArrangement => {
  const fallback = defaultArrangement(skip);
  if (stored === null) return fallback;
  const { shown, hidden, discover } = readStoredRecord(stored);
  if (!Array.isArray(shown)) return fallback;
  const legacyRows = parseDiscoverRows(discover).filter(
    (id): id is "magic-queue" | "artist-mixes" => id !== "genre-mixes",
  );
  const migratedShown = shown.flatMap((id) => (id === "discover" ? legacyRows : [id]));
  const storedHidden = Array.isArray(hidden) ? hidden : [];
  const migratedHidden = storedHidden.flatMap((id) =>
    id === "discover" ? ["magic-queue", "artist-mixes"] : [id],
  );
  const arrangement = knownSections(migratedShown).filter((id) => !skip.includes(id));
  const known = new Set([
    ...arrangement,
    ...knownSections(migratedHidden),
    ...(shown.includes("discover") ? ["magic-queue", "artist-mixes"] : []),
  ]);
  const newer = HOME_SECTIONS.filter(({ id }) => !known.has(id) && !skip.includes(id));
  for (const { id, joinsAfter = [], joinsBefore = [] } of newer) {
    const place = DEFAULT_SECTIONS.indexOf(id);
    const next = joinsBefore.find((anchor) => arrangement.includes(anchor));
    const before =
      joinsAfter.find((anchor) => arrangement.includes(anchor)) ??
      DEFAULT_SECTIONS.slice(0, place).findLast((earlier) => arrangement.includes(earlier));
    arrangement.splice(
      next !== undefined
        ? arrangement.indexOf(next)
        : before === undefined
          ? 0
          : arrangement.indexOf(before) + 1,
      0,
      id,
    );
  }
  return {
    sections: arrangement,
    discoverRows: DEFAULT_DISCOVER_ROWS.filter((id) => arrangement.includes(id)),
  };
};

const isSectionId = (value: unknown): value is HomeSectionId =>
  HOME_SECTIONS.some(({ id }) => id === value);

/**
 * The section a stored id names today, or null. A Library shelf stored as
 * Discover follows the row that replaced that section, Magic Queue. Earlier
 * Artist mixes shelf ids keep naming Artist mixes.
 */
export const storedHomeSectionId = (value: unknown): HomeSectionId | null => {
  if (value === "discover") return "magic-queue";
  if (value === "discover-mixes") return "artist-mixes";
  const id = currentSectionId(value);
  return isSectionId(id) ? id : null;
};

/** The id shared by a stored section and Home's arrangement migration. */
const currentSectionId = (value: unknown): unknown =>
  value === "listening-overview" ? "stats" : value;

/** The catalogue's sections [values] name, in their order, each once; anything else left out. */
const knownSections = (values: readonly unknown[]): HomeSectionId[] => [
  ...new Set(values.map(currentSectionId).filter(isSectionId)),
];

/**
 * What to store for [arrangement]: null (nothing) for the default. The
 * sections it hides are stored too, so a section added to the catalogue later
 * can tell it's new.
 */
export const storedHomeArrangement = (
  arrangement: HomeArrangement,
  skip: readonly HomeSectionId[] = NO_SECTIONS,
): string | null =>
  sameOrder(arrangement.sections, defaultArrangement(skip).sections)
    ? null
    : JSON.stringify({
        shown: arrangement.sections,
        hidden: hiddenHomeSections(arrangement, skip),
      });

/** A change made in Home's editor. */
export type HomeArrangementEdit =
  | { readonly remove: HomeSectionId }
  | { readonly add: HomeSectionId }
  /** A section dragged from one place among those shown to another (0-based). */
  | { readonly move: { readonly from: number; readonly to: number } };

/**
 * [arrangement] after [edit]: a removed section leaves Home, an added one
 * joins at the bottom, a dragged one lands where it's dropped.
 */
export const editHomeArrangement = (
  arrangement: HomeArrangement,
  edit: HomeArrangementEdit,
): HomeArrangement => {
  if ("remove" in edit)
    return withSections(arrangement.sections.filter((id) => id !== edit.remove));
  if ("add" in edit)
    return arrangement.sections.includes(edit.add)
      ? arrangement
      : withSections([...arrangement.sections, edit.add]);
  return withSections(moveItem(arrangement.sections, edit.move.from, edit.move.to));
};

const withSections = (sections: readonly HomeSectionId[]): HomeArrangement => ({
  sections,
  discoverRows: DEFAULT_DISCOVER_ROWS.filter((id) => sections.includes(id)),
});

/** The catalogue's sections [arrangement] doesn't show, in catalogue order, [skip] left out. */
export const hiddenHomeSections = (
  arrangement: HomeArrangement,
  skip: readonly HomeSectionId[] = NO_SECTIONS,
): HomeSectionId[] =>
  DEFAULT_SECTIONS.filter((id) => !arrangement.sections.includes(id) && !skip.includes(id));

/** Missing row metadata predates editable rows. Unknown ids and duplicates are discarded. */
const parseDiscoverRows = (value: unknown): readonly DiscoverRowId[] => {
  if (typeof value !== "object" || value === null) return DEFAULT_DISCOVER_ROWS;
  const { shown, hidden } = value as { shown?: unknown; hidden?: unknown };
  if (!Array.isArray(shown)) return DEFAULT_DISCOVER_ROWS;
  const knownRows = (values: readonly unknown[]) => [
    ...new Set(
      values.filter((candidate): candidate is DiscoverRowId =>
        DISCOVER_ROWS.some(({ id }) => id === candidate),
      ),
    ),
  ];
  const rows = knownRows(shown);
  const known = new Set([...rows, ...knownRows(Array.isArray(hidden) ? hidden : [])]);
  for (const id of DEFAULT_DISCOVER_ROWS) {
    if (known.has(id)) continue;
    const before = DEFAULT_DISCOVER_ROWS.slice(0, DEFAULT_DISCOVER_ROWS.indexOf(id)).findLast(
      (earlier) => rows.includes(earlier),
    );
    rows.splice(before === undefined ? 0 : rows.indexOf(before) + 1, 0, id);
  }
  return rows.length === 0 ? DEFAULT_DISCOVER_ROWS : rows;
};

/**
 * Owner-shown mix rows build and rerank. An empty Library's shown Magic Queue
 * also needs Artist mixes, even with that section hidden.
 */
export const discoverMixRowsToBuild = (
  rows: readonly DiscoverRowId[],
  { empty }: { readonly empty: boolean },
): MixRowId[] =>
  (["artist-mixes", "genre-mixes"] as const).filter(
    (id) => rows.includes(id) || (id === "artist-mixes" && empty && rows.includes("magic-queue")),
  );
