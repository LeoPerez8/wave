import type { HomePlays, HomeSections } from "@wave/client/db/playHistory";
import { type HomeItem, type HomeSectionId } from "@wave/core";
import { CELL, grid, twoLineRowHeight } from "../catalog/grid.ts";

/** Unanswered slices stay undefined; an answered empty slice is content too. */
export type HomeContent = Partial<HomeSections>;

export const homeContent = (
  added: Pick<HomeSections, "recentlyAdded"> | undefined,
  plays: HomePlays | undefined,
  favorites: Pick<HomeSections, "favorites"> | undefined,
): HomeContent => ({ ...added, ...plays, ...favorites });

export const homeOpeningState = (home: HomeContent) => ({
  empty: home.recentlyAdded?.length === 0,
  rankedFavorites: Boolean(home.favorites?.length),
  nothingPlayed: home.recentlyPlayed?.length === 0 && home.mostPlayed?.length === 0,
  // Discover's due checks must not treat an unanswered query as "nothing played".
  played: home.mostPlayed === undefined ? undefined : home.mostPlayed.length > 0,
  ready:
    home.recentlyAdded !== undefined ||
    home.mostPlayed !== undefined ||
    home.favorites !== undefined,
  // All three local payloads have answered; ancillary sections keep their own read boundaries.
  settled:
    home.recentlyAdded !== undefined &&
    home.mostPlayed !== undefined &&
    home.favorites !== undefined,
});

export interface HomeFrames {
  readonly request: (run: () => void) => number;
  readonly cancel: (id: number) => void;
}

/** The first callback precedes paint. Mount read-backed children only on the next frame. */
export const afterHomeFrame = (start: () => void, frames: HomeFrames): (() => void) => {
  let frame = frames.request(() => {
    frame = frames.request(start);
  });
  return () => frames.cancel(frame);
};

/** The local slice a catalogue section needs; other sections have their own queries. */
export const homeSectionWaiting = (id: HomeSectionId, home: HomeContent): boolean => {
  switch (id) {
    case "recently-added":
      return home.recentlyAdded === undefined;
    case "recently-played":
      return home.recentlyPlayed === undefined;
    case "most-played":
      return home.mostPlayed === undefined && !home.favorites?.length;
    case "favorites":
      return home.favorites === undefined;
    default:
      return false;
  }
};

/**
 * The part of Home's lists the section [id] draws from: its own slice, or for
 * Magic Queue and Artist mixes only whether the Library is empty and anything was played. The
 * other sections read their own queries, so none of Home.
 */
const homeSectionReads = (id: HomeSectionId, home: HomeContent): readonly unknown[] => {
  switch (id) {
    case "recently-added":
      return [home.recentlyAdded];
    case "recently-played":
      return [home.recentlyPlayed];
    case "most-played":
      return [home.mostPlayed, home.favorites];
    case "favorites":
      return [home.favorites];
    case "discover":
    case "magic-queue":
    case "artist-mixes": {
      const { empty, played } = homeOpeningState(home);
      return [empty, played];
    }
    default:
      return [];
  }
};

/**
 * Whether the section [id] draws the same from [before] and [after], so a
 * change to another section's slice leaves it alone (#1440).
 */
export const sameHomeSection = (
  id: HomeSectionId,
  before: HomeContent,
  after: HomeContent,
): boolean => {
  const was = homeSectionReads(id, before);
  const is = homeSectionReads(id, after);
  return was.every((value, index) => Object.is(value, is[index]));
};

/** The room a playlist card's sleeves take above its cover (`SLEEVE_ROOM` in `PlaylistCard`). */
const PLAYLIST_SLEEVE_ROOM = 10;

export const MOST_PLAYED_PREVIEW = 5;

export const shortcutHeight = (fontScale: number, count: number) => {
  const rows = Math.min(3, Math.ceil(count / 2));
  return rows ? rows * Math.max(grid.rowCover, 36 * fontScale) + (rows - 1) * CELL : 0;
};

/**
 * The room a local section holds before its first read answers with no
 * snapshot to draw (`HomeSectionSpace`); answered sections use their
 * content's height. Only these reserve space; answered sections use their content's
 * height. [available] is the width inside the screen's margins, which In your
 * orbit's grid fills as the Magic Queue's does (`magicQueueGrid`).
 */
export const homePlaceholderHeight = (
  id: HomeSectionId,
  fontScale: number,
  available: number,
): number => {
  switch (id) {
    case "most-played":
      return twoLineRowHeight(fontScale) * MOST_PLAYED_PREVIEW;
    case "favorites":
      return twoLineRowHeight(fontScale) * 10;
    case "recently-added":
    case "most-played-albums":
      return CELL * 19 + CELL + 40 * Math.max(1, fontScale);
    case "artist-mixes":
    case "recently-played":
      return shortcutHeight(fontScale, 6);
    case "from-your-library":
    case "made-for-you":
      return PLAYLIST_SLEEVE_ROOM + CELL * 19 + CELL + 40 * Math.max(1, fontScale);
    case "most-played-artists":
      return CELL * 19 + CELL + 22 * Math.max(1, fontScale);
    case "in-your-orbit":
      return homeSongGrid(available, fontScale).height;
    case "stats":
      return CELL * 8 * Math.max(1, fontScale);
    default:
      return 0;
  }
};

/** Space above every section but the first on a screen: what `TitledSection` puts there. */
export const SECTION_GAP = CELL * 5;

/**
 * What sits over Home's sections in its scroll (`LargeTitleScreen`): 16 dp over the
 * large title, 16 dp more for the ⋯'s 48 dp target, the title's 32 dp line, and 16 dp under it. The
 * first section is then pulled up to a cell under the title, where its estimate
 * counts a section's gap.
 */
const HOME_TITLE = CELL * 2 + CELL * 6 + CELL * 2 + (CELL - SECTION_GAP);

/**
 * The room Home's first frame has for its sections (`StagedSections`'s viewport,
 * #1380): the window's [height] less the [statusBar] inset and Home's large title.
 * Erring short with a Recap card, whose height it leaves out, as it does at a
 * large text size, where the title grows.
 */
export const homeSectionsViewport = (height: number, statusBar: number): number =>
  height - statusBar - HOME_TITLE;

/** A shelf's title line: Title 3's 26dp (#1941). */
const SHELF_TITLE_LINE = 26;

/** A section's heading as `TitledSection` draws it: its top margin, its title line and the gap under it. */
const SECTION_HEADING = SECTION_GAP + SHELF_TITLE_LINE + CELL * 1.5;

/**
 * A Discover row's head (#1696) in the browsing rhythm (#1742), as `TitledSection`
 * draws a section's: [lead] over it, its 26dp title line (Refresh fits it, its
 * touch reaching past) and [gap] over the row's tiles.
 */
export const DISCOVER_ROW_HEAD = {
  lead: SECTION_GAP,
  line: SHELF_TITLE_LINE,
  gap: CELL * 1.5,
} as const;

/** Discover has no heading (#1696): its first row's head over its tiles. */
const DISCOVER_TOP = DISCOVER_ROW_HEAD.lead + DISCOVER_ROW_HEAD.line + DISCOVER_ROW_HEAD.gap;

/** DJ's card on Home (`DjCard`): its least height. */
const DJ_CARD = CELL * 21;

/**
 * Sections that often draw nothing (no followed artists, no shows, signed
 * out): their estimate is no height, so the sections after them still mount
 * in Home's first frame when they don't show.
 */
const MAY_DRAW_NOTHING: ReadonlySet<HomeSectionId> = new Set([
  "new-releases",
  "upcoming-shows",
  "community-playlists",
  "other-orbits",
]);

/**
 * How tall an item of Home is taken to be when its first frame decides what
 * to mount (`StagedSections`, Core's `stagedMounts`, #1380): erring short, so
 * the first frame never leaves the bottom of the screen empty. [width] is the
 * window's. Discover counts only the Magic Queue's grid under its label line;
 * DJ its card under the section gap, and nothing with YouTube Music off
 * ([ytMusic]), when it draws nothing. The lines between sections count nothing.
 */
export const homeItemEstimate = (
  item: HomeItem,
  fontScale: number,
  width: number,
  ytMusic: boolean,
  playlists?: { shared: boolean; personal: number | undefined; smart: number | undefined },
): number => {
  if (typeof item === "string") return 0;
  const { section } = item;
  if (MAY_DRAW_NOTHING.has(section)) return 0;
  const available = width - grid.margin * 2;
  if (section === "dj") return ytMusic ? SECTION_GAP + DJ_CARD : 0;
  if (section === "magic-queue")
    return ytMusic ? DISCOVER_TOP + homeSongGrid(available, fontScale).height + QUEUE_FOOTER : 0;
  // With both sources, the 48dp switch replaces the title. The initial mix page
  // has one row of controls below it. The editor uses measured heights after mount.
  if (section === "artist-mixes" && ytMusic && playlists?.personal)
    return SECTION_GAP + CELL * 6 + CELL + shortcutHeight(fontScale, 6) + CELL * 6;
  if (section === "artist-mixes" && !ytMusic) {
    const shortcuts = shortcutHeight(fontScale, playlists?.personal ?? 0);
    return shortcuts ? SECTION_HEADING + shortcuts : 0;
  }
  if (section === "made-for-you" && playlists) {
    const shortcuts = playlists.shared ? 0 : shortcutHeight(fontScale, playlists.personal ?? 0);
    const cards = playlists.smart === 0 ? 0 : homePlaceholderHeight(section, fontScale, available);
    if (!shortcuts && !cards) return 0;
    return SECTION_HEADING + shortcuts + (shortcuts && cards ? CELL * 1.5 : 0) + cards;
  }
  return SECTION_HEADING + homePlaceholderHeight(section, fontScale, available);
};

/**
 * Shared by the Magic Queue's tiles and placeholders, including large-text breakpoints.
 * [height] is that of [count] tiles, nine unless given.
 */
const tileGrid = (
  available: number,
  fontScale: number,
  count: number,
  gap: number,
  caption: number,
) => {
  const columns = Math.max(
    1,
    Math.min(
      fontScale >= 2 ? 1 : fontScale >= Math.fround(1.3) ? 2 : 3,
      Math.floor((available + gap) / (CELL * 6 + gap)),
    ),
  );
  // Yoga sums widths in float32. Round down to a binary fraction of a dp so
  // three tiles and their gaps cannot exceed the row by a rounding error.
  const tile = (available - gap * (columns - 1)) / columns;
  const size = Math.max(CELL * 6, Math.floor(tile * 1024) / 1024);
  const rows = Math.ceil(count / columns);
  return {
    available,
    columns,
    size,
    height: rows * (size + caption) + Math.max(0, rows - 1) * gap,
  };
};

/** DJ selection and the experimental native page still draw captions below artwork. */
export const magicQueueGrid = (available: number, fontScale: number, count = 9) =>
  tileGrid(available, fontScale, count, CELL, CELL + 40 * Math.max(1, fontScale));

export const SONG_GRID_GAP = CELL / 2;
export const QUEUE_FOOTER = CELL * 6;

/** The two Home grids put the title and credit inside square covers. */
export const homeSongGrid = (available: number, fontScale: number, count = 9) =>
  tileGrid(available, fontScale, count, SONG_GRID_GAP, 0);
