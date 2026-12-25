/**
 * Discover's Magic Queue row as three pages of nine (docs/spec.md, "Magic
 * Queue's carousel"), every page drawn by one rule from the row's pool
 * (`MagicQueuePool`: the Library's songs with a file and the playlists' YT
 * Music entries): Discover's New music level sets each page's share of songs
 * never played, and its Popularity slider leans the pick towards hits or deep
 * cuts. The taste profile leans it towards the songs the listener enjoys lately
 * and new ones by artists they like. No song comes twice across the pages, nor
 * an artist twice on one while others can fill it. A refresh draws one page
 * again and leaves the others as they are; Home pulled down draws them all.
 *
 * A draw runs in two steps, so the pool's songs are never all read: the pool's
 * ids give a shortlist of fixed size (`magicQueueShortlist`), and the pages are
 * picked from it once its songs' artists are read (`magicQueuePages`).
 */

import type { CatalogSong } from "./candidateCatalog.ts";
import { interleave, type DiscoverMixLevel } from "./discoverMixLevels.ts";
import { NO_DISLIKES, withoutDisliked, type DislikedSongs } from "./dislikes.ts";
import { CAROUSEL_PAGE_MIN_SONGS } from "./magicQueueCarousel.ts";
import { magicArtistKey, type MagicArtistKey } from "./magicQueue.ts";
import { MAGIC_QUEUE_PICKS } from "./magicQueueSection.ts";
import type { MixSliderStep } from "./mixSliders.ts";
import { popularityWanted } from "./radioPopularity.ts";
import type { MagicQueuePool, MagicQueueSeedId } from "./randomMagicQueuePicks.ts";
import { tasteLean, type TasteProfile } from "./tasteProfile.ts";
import type { RandomSource } from "./weightedPick.ts";
import type { YtAlbumSong } from "./ytDiscover.ts";
import { parseTrackId, ytTrackId } from "./ytMusic.ts";

/** How many pages the row draws. */
export const MAGIC_QUEUE_PAGES = 3;

/** What the pages are drawn from: the row's pool, with what tells its songs apart. */
export interface MagicQueuePagesPool extends MagicQueuePool {
  /** The songs with a counted play (a Library song's id, an entry's video id); absent: none. */
  readonly played?: ReadonlySet<MagicQueueSeedId>;
  /**
   * How much of a hit a song is, from 0 (unknown, or a deep cut) to 1 (every
   * radio carries it); absent: 0 for every song.
   */
  readonly popularityOf?: (id: MagicQueueSeedId) => number;
  /**
   * The playlists' other videos, when they aren't all listed in `videoIds`:
   * how many there are, and some of them drawn at random, each as likely, in
   * the order drawn (at least `MAGIC_QUEUE_SAMPLE`, or all when fewer). None
   * of them played, disliked, on a page shown or in `videoIds`
   * (`magicQueueSampleAsks`). Only for a draw `magicQueueDrawsEvenly` holds,
   * which weighs every song the same.
   */
  readonly videoSample?: MagicQueueVideoSample;
}

/** Some of the pool's videos standing for all of them (`MagicQueuePagesPool`'s `videoSample`). */
export interface MagicQueueVideoSample {
  readonly size: number;
  readonly videoIds: readonly string[];
}

/** What a draw follows: Discover's levels as they are when it runs, and its randomness. */
export interface MagicQueuePagesDraw {
  /** New music: level fifths of each page never played. */
  readonly level: DiscoverMixLevel;
  /** Popularity: 1 leans to hits, 3 picks evenly, 5 leans to deep cuts. */
  readonly popularity: MixSliderStep;
  readonly random: RandomSource;
}

/** How many levels New music has: level n makes n fifths of a page new. */
const LEVELS = 5;

/** How much more a hit weighs than a deep cut at each step away from the middle. */
const POPULARITY_LEAN = 4;

/**
 * How many songs a draw shortlists of each kind, never played and played:
 * four times what the pages can take, whatever the pool's size.
 */
export const MAGIC_QUEUE_SAMPLE = 4 * MAGIC_QUEUE_PAGES * MAGIC_QUEUE_PICKS;

/**
 * What the pages are drawn as: fresh, keeping the pages shown, or drawn again: the page at [index],
 * or all of them.
 */
export type MagicQueuePagesPlan =
  | { readonly kind: "fresh" }
  | { readonly kind: "keep"; readonly pages: readonly (readonly MagicQueueSeedId[])[] }
  | {
      readonly kind: "redraw";
      readonly pages: readonly (readonly MagicQueueSeedId[])[];
      readonly index: number | "all";
    };

/**
 * Whether a draw at Popularity [step] weighs every song the same: it then
 * reads no popularity, and can take its videos from a `videoSample`.
 */
export const magicQueueDrawsEvenly = (step: MixSliderStep): boolean => !popularityWanted(step);

const shownPages = (plan: MagicQueuePagesPlan): readonly (readonly MagicQueueSeedId[])[] =>
  plan.kind === "fresh" ? [] : plan.pages;

/**
 * What to ask the playlists before drawing from a `videoSample`: which of the
 * [played] videos and those on [plan]'s pages they hold ([among], to list them in
 * `videoIds`), and the videos the sample leaves out ([leftOut]: those and
 * the disliked).
 */
export const magicQueueSampleAsks = (input: {
  readonly played: ReadonlySet<MagicQueueSeedId>;
  readonly disliked: DislikedSongs;
  readonly plan: MagicQueuePagesPlan;
}): { readonly among: string[]; readonly leftOut: string[] } => {
  const among = new Set<string>();
  for (const id of input.played) if (typeof id === "string") among.add(id);
  for (const id of shownPages(input.plan).flat()) if (typeof id === "string") among.add(id);
  const leftOut = new Set(among);
  for (const key of input.disliked) {
    const ref = parseTrackId(key);
    if (ref?.kind === "yt") leftOut.add(ref.videoId);
  }
  return { among: [...among], leftOut: [...leftOut] };
};

/**
 * A shortlisted song and its turn: a draw takes the lowest turns first. A turn
 * is exponential at the rate the song weighs, which draws each song in
 * proportion to its weight; dividing it by a factor weighs the song that much
 * more, so the taste can count after the shortlist is made.
 */
interface Turn {
  readonly id: MagicQueueSeedId;
  readonly turn: number;
}

/** What a page is filled from: songs never played and played, in the order of their turns. */
interface Left {
  readonly fresh: readonly Turn[];
  readonly familiar: readonly Turn[];
}

/** What `magicQueuePages` picks from: a few songs of the pool, whatever its size. */
export interface MagicQueueShortlist {
  /** Every song it holds, the pages' included: `magicQueuePages` asks for their artists. */
  readonly ids: readonly MagicQueueSeedId[];
  readonly left: Left;
  /** The songs of the pages drawn again, taken back when [left] runs short. */
  readonly back: Left;
  /** The pages shown, null in the place of a song that left the pool. */
  readonly pages: readonly (readonly (MagicQueueSeedId | null)[])[];
  /** The page drawn again, or all of them; null when every place left empty is filled. */
  readonly index: number | "all" | null;
  readonly level: DiscoverMixLevel;
  readonly isNew: (id: MagicQueueSeedId) => boolean;
}

/** An exponential draw at rate 1. */
const exponential = (random: RandomSource): number => -Math.log(1 - random());

/**
 * The first `MAGIC_QUEUE_SAMPLE` turns of [ids] and [sample]'s videos, each
 * song as likely: by index, a listed one swapped with the last (a partial
 * Fisher-Yates), an unlisted one the sample's next. [ids] is used up.
 */
const evenTurns = (
  ids: MagicQueueSeedId[],
  sample: MagicQueueVideoSample | undefined,
  random: RandomSource,
): Turn[] => {
  const turns: Turn[] = [];
  let unlisted = sample?.size ?? 0;
  let next = 0;
  let turn = 0;
  while (turns.length < MAGIC_QUEUE_SAMPLE && ids.length + unlisted > 0) {
    const size = ids.length + unlisted;
    // The first of [size] turns still to come.
    turn += exponential(random) / size;
    const at = Math.floor(random() * size);
    if (at < ids.length) {
      turns.push({ id: ids[at]!, turn });
      ids[at] = ids[ids.length - 1]!;
      ids.pop();
      continue;
    }
    unlisted--;
    const video = sample?.videoIds[next++];
    // A sample shorter than it should be: what it lacks can't be drawn.
    if (video === undefined) unlisted = 0;
    else turns.push({ id: video, turn });
  }
  return turns;
};

/** The first `MAGIC_QUEUE_SAMPLE` turns of [ids], each song weighing [weight]. */
const weightedTurns = (
  ids: readonly MagicQueueSeedId[],
  weight: (id: MagicQueueSeedId) => number,
  random: RandomSource,
): Turn[] => {
  const turns = Float64Array.from(ids, (id) => exponential(random) / weight(id));
  const last = turns.slice().sort()[MAGIC_QUEUE_SAMPLE - 1] ?? Infinity;
  return ids
    .flatMap((id, at) => (turns[at]! <= last ? [{ id, turn: turns[at]! }] : []))
    .sort((a, b) => a.turn - b.turn);
};

const poolIds = (pool: MagicQueuePagesPool): MagicQueueSeedId[] => [
  ...new Set(
    withoutDisliked<MagicQueueSeedId>(
      [...pool.trackIds, ...pool.videoIds],
      pool.disliked ?? NO_DISLIKES,
      (id) => (typeof id === "number" ? { id } : { videoId: id }),
    ),
  ),
];

/**
 * Whether [plan] keeps three full pages of songs all still in [pool] (which
 * needs no `videoSample` to tell): they stand as they are, with nothing to draw.
 */
export const magicQueuePagesStand = (
  pool: MagicQueuePagesPool,
  plan: MagicQueuePagesPlan,
): plan is Extract<MagicQueuePagesPlan, { kind: "keep" }> => {
  if (plan.kind !== "keep") return false;
  const shown = new Set(plan.pages.flat());
  return (
    shown.size === MAGIC_QUEUE_PAGES * MAGIC_QUEUE_PICKS &&
    poolIds(pool).filter((id) => shown.has(id)).length === shown.size
  );
};

/**
 * The songs a draw picks the pages from (`magicQueuePages`): up to
 * `MAGIC_QUEUE_SAMPLE` never played and as many played, none on the pages
 * [plan] shows, each drawn as Popularity weighs it.
 */
export const magicQueueShortlist = (
  pool: MagicQueuePagesPool,
  draw: MagicQueuePagesDraw,
  plan: MagicQueuePagesPlan,
): MagicQueueShortlist => {
  const ids = poolIds(pool);
  const available = new Set(ids);
  const shown = new Set<MagicQueueSeedId>();
  const pages = shownPages(plan).map((page) =>
    page
      .slice(0, MAGIC_QUEUE_PICKS)
      .map((id) => (available.has(id) && !shown.has(id) ? (shown.add(id), id) : null)),
  );
  const isNew = (id: MagicQueueSeedId): boolean => !(pool.played?.has(id) ?? false);
  const lean = 3 - draw.popularity;
  const weight = (id: MagicQueueSeedId): number =>
    POPULARITY_LEAN ** (lean * (Math.min(1, Math.max(0, pool.popularityOf?.(id) ?? 0)) - 0.5));
  const leftOf = (from: readonly MagicQueueSeedId[], sample?: MagicQueueVideoSample): Left => {
    const fresh = from.filter(isNew);
    const familiar = from.filter((id) => !isNew(id));
    return magicQueueDrawsEvenly(draw.popularity)
      ? {
          fresh: evenTurns(fresh, sample, draw.random),
          familiar: evenTurns(familiar, undefined, draw.random),
        }
      : {
          fresh: weightedTurns(fresh, weight, draw.random),
          familiar: weightedTurns(familiar, weight, draw.random),
        };
  };
  const index = plan.kind === "redraw" ? plan.index : null;
  const left = leftOf(
    ids.filter((id) => !shown.has(id)),
    pool.videoSample,
  );
  const again = index === null ? [] : index === "all" ? pages.flat() : (pages[index] ?? []);
  const back = leftOf(again.filter((id) => id !== null));
  const drawn = [...left.fresh, ...left.familiar].map(({ id }) => id);
  return { ids: [...shown, ...drawn], left, back, pages, index, level: draw.level, isNew };
};

/** Whether the row leaves out the page at [place]: empty, or after the first and under three. */
const leftOut = (page: readonly MagicQueueSeedId[], place: number): boolean =>
  page.length === 0 || (place > 0 && page.length < CAROUSEL_PAGE_MIN_SONGS);

/**
 * [pages] (changed in place) with each page the row would leave out filled
 * up to nine from the ends of the pages after it, the last first, so only
 * the last pages can be short; then without the pages still left out. A page
 * the row shows keeps its place.
 */
const shown = (pages: MagicQueueSeedId[][]): MagicQueueSeedId[][] => {
  pages.forEach((page, place) => {
    if (!leftOut(page, place)) return;
    for (let from = pages.length - 1; from > place && page.length < MAGIC_QUEUE_PICKS; from--) {
      const donor = pages[from]!;
      page.push(...donor.splice(Math.max(0, donor.length - (MAGIC_QUEUE_PICKS - page.length))));
    }
  });
  return pages.filter((page, place) => !leftOut(page, place));
};

/** A shortlisted song as a page takes it. */
interface Candidate {
  readonly id: MagicQueueSeedId;
  readonly artists: readonly MagicArtistKey[];
}

/**
 * [count] of [from], taken out of it in order: the songs by artists not in
 * [onPage], which gains each one's, then the others.
 */
const takeApart = (
  from: Candidate[],
  count: number,
  onPage: Set<MagicArtistKey>,
): MagicQueueSeedId[] =>
  Array.from({ length: count }, () => {
    const apart = from.findIndex(({ artists }) => !artists.some((artist) => onPage.has(artist)));
    const [song] = from.splice(Math.max(0, apart), 1);
    for (const artist of song!.artists) onPage.add(artist);
    return song!.id;
  });

/**
 * The row's pages from [shortlist]: up to three of nine, no song twice, each
 * page as many never-played songs as New music's share of it (the level's
 * fifths, rounded), the played ones filling in when there are too few and the
 * other way round. No artist repeats among a page's never-played or played
 * songs while another of the shortlist can take the place. A pool too small for
 * three fills the pages in order, and a page after the first with fewer than
 * three songs is left out. The pages the row shows keep their songs still in
 * the pool in their places, the others refilled by the same rule. A kept page
 * the pool no longer fills takes the later pages' songs before any page is left
 * out, so the pages that stay keep their places. A page drawn again takes songs
 * no page shows, then its own back to stay full; the other pages stay as they
 * are. All pages drawn again take songs no page showed first, then the shown
 * ones of the same kind before the other kind fills in. [artistsOf] names the artists of the shortlist's songs (its `ids`); a
 * song it lacks couldn't be read and is on no page. [taste] leans the pick
 * (`tasteLean`); without one, a draw goes by Popularity alone.
 */
export const magicQueuePages = (
  { level, isNew, index, left, back, pages }: MagicQueueShortlist,
  artistsOf: ReadonlyMap<MagicQueueSeedId, readonly string[]>,
  taste: TasteProfile | null = null,
): MagicQueueSeedId[][] => {
  const keysOf = (id: MagicQueueSeedId) => (artistsOf.get(id) ?? []).map(magicArtistKey);
  const candidates = (from: Left) => {
    const inOrder = (turns: readonly Turn[], played: boolean): Candidate[] =>
      turns
        .flatMap(({ id, turn }) => {
          if (!artistsOf.has(id)) return [];
          const artists = keysOf(id);
          const trackId = typeof id === "number" ? String(id) : ytTrackId(id);
          const lean = taste === null ? 1 : tasteLean(taste, { trackId, artists }, played);
          return [{ id, artists, turn: turn / lean }];
        })
        .sort((a, b) => a.turn - b.turn);
    return { fresh: inOrder(from.fresh, false), familiar: inOrder(from.familiar, true) };
  };
  const others = candidates(left);
  /**
   * [before] with its empty places, and those up to nine, filled from [from], then from [reserve]
   * once [from] has no more of a kind. Both lose the songs taken.
   */
  const fill = (
    before: readonly (MagicQueueSeedId | null)[],
    from = others,
    reserve: typeof others = { fresh: [], familiar: [] },
  ): MagicQueueSeedId[] => {
    const left = (kind: keyof Left) => from[kind].length + reserve[kind].length;
    const held = before.map((id) => (id !== null && artistsOf.has(id) ? id : null));
    const kept = held.filter((id) => id !== null);
    const size = Math.min(MAGIC_QUEUE_PICKS, kept.length + left("fresh") + left("familiar"));
    const open = size - kept.length;
    const share = Math.round((size * level) / LEVELS) - kept.filter(isNew).length;
    const wanted = Math.min(Math.max(0, share), open, left("fresh"));
    const familiar = Math.min(open - wanted, left("familiar"));
    const counts = { fresh: open - familiar, familiar };
    const onPage = new Set(kept.flatMap(keysOf));
    const artists = (kind: keyof Left) =>
      new Set([...from[kind], ...reserve[kind]].flatMap((song) => song.artists)).size;
    // The kind with fewer artists picks first, before the other takes them.
    const order: readonly (keyof Left)[] =
      artists("fresh") < artists("familiar") ? ["fresh", "familiar"] : ["familiar", "fresh"];
    const took: Record<keyof Left, MagicQueueSeedId[]> = { fresh: [], familiar: [] };
    for (const kind of order) {
      const first = Math.min(counts[kind], from[kind].length);
      took[kind] = [
        ...takeApart(from[kind], first, onPage),
        ...takeApart(reserve[kind], counts[kind] - first, onPage),
      ];
    }
    const added = interleave(took.fresh, took.familiar);
    const placed = held.flatMap((id) => id ?? added.shift() ?? []);
    return [...placed, ...added];
  };
  if (index === null)
    return shown(Array.from({ length: MAGIC_QUEUE_PAGES }, (_, place) => fill(pages[place] ?? [])));
  const returned = candidates(back);
  // Each kind takes its own shown songs back first, so New music's share outlasts a shortfall.
  if (index === "all")
    return shown(Array.from({ length: MAGIC_QUEUE_PAGES }, () => fill([], others, returned)));
  // The songs taken back are filled after the others, so they only make up a shortfall.
  const again = fill(fill([]), returned);
  return pages.map((page, place) => (place === index ? again : page.filter((id) => id !== null)));
};

/**
 * How much of a hit each song of the pool is (`MagicQueuePagesPool`'s
 * `popularityOf`), from the candidate catalog: the more distinct radios carry
 * a song, the closer to 1 (one radio 0.5, two 0.75), as the radio ranking
 * weighs it. A playlist entry is found by its video, a Library song through
 * the catalog song it is ([inLibrary]), the highest when several are. A song
 * the catalog hasn't is 0.
 */
export function* magicQueuePopularitySteps(
  catalog: readonly CatalogSong[],
  inLibrary: (song: YtAlbumSong) => { readonly id: number } | null,
): Generator<void, (id: MagicQueueSeedId) => number> {
  const byVideo = new Map<string, number>();
  const byTrack = new Map<number, number>();
  for (const entry of catalog) {
    const popularity = 1 - 0.5 ** entry.radios.length;
    byVideo.set(entry.song.videoId, Math.max(popularity, byVideo.get(entry.song.videoId) ?? 0));
    const local = inLibrary(entry.song);
    if (local !== null) byTrack.set(local.id, Math.max(popularity, byTrack.get(local.id) ?? 0));
    yield;
  }
  return (id) => (typeof id === "number" ? byTrack.get(id) : byVideo.get(id)) ?? 0;
}
