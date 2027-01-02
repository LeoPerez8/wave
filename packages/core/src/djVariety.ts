/**
 * Artist variety (docs/spec.md, DJ): who a batch of a DJ session may hold,
 * by how far their artists are from the selected ones in the artist graph.
 */
import { artistNeighbourhoodSteps, type ArtistGraph } from "./artistGraph.ts";
import { djRadioSongAllowed } from "./dj.ts";
import { djMoodTurnsSteps, type DjMoodFit } from "./djMood.ts";
import { DJ_VARIETIES, type DjMood, type DjVariety } from "./djSettings.ts";
import { isDisliked, NO_DISLIKES, type DislikedSongs } from "./dislikes.ts";
import type { GenreProfileOf } from "./genreAffinity.ts";
import { magicArtistKey, type MagicSession } from "./magicQueue.ts";
import type { MixSliders } from "./mixSliders.ts";
import { filterSteps, finishSteps, mapSteps, sortSteps } from "./buildSteps.ts";
import {
  magicLearnedExtrasSteps,
  magicRadioEligibleSteps,
  magicRadioExclusions,
} from "./magicRadioLearning.ts";
import { fitsGenre, type ArtistShare, type RankedRadioSong } from "./radioRanking.ts";
import type { YtAlbumSong } from "./ytDiscover.ts";
import { ytTrackId } from "./ytMusic.ts";

/** The candidates a batch is picked from: the seed's radios' and the learned radios'. */
export interface DjCandidatePools<S> {
  readonly seed: readonly S[];
  readonly liked: readonly S[];
}

/**
 * How many hops from the selected artists each step reaches for a DJ queue's
 * first song and a Library stand-in, which pick a song rather than a batch.
 */
export const REACH: { readonly [K in DjVariety]: number } = {
  low: 0,
  close: 0.5,
  medium: 1,
  wide: 1.5,
  high: 2,
};

/**
 * How many artists a batch of each step holds, at least and at most (#2057):
 * Same artists two, each step after one or two more than the one below.
 */
const VARIETY_ARTISTS: {
  readonly [K in DjVariety]: { readonly least: number; readonly most: number };
} = {
  low: { least: 2, most: 2 },
  close: { least: 3, most: 4 },
  medium: { least: 5, most: 6 },
  wide: { least: 7, most: 8 },
  high: { least: 9, most: 10 },
};

/** Where an artist the graph doesn't reach within two hops stands. */
const OUTSIDE = 3;

/**
 * How far the closest of [artists] (Magic Queue keys) is from [session]'s
 * selected artists in [graph]: 0 for a selected one, `OUTSIDE` for one the
 * graph doesn't reach within two hops.
 */
const djArtistHops = (
  session: MagicSession,
  graph: ArtistGraph | null,
): ((artists: readonly string[]) => number) => artistHopsFrom(session.radioArtists, graph);

/**
 * How far the closest of [artists] (Magic Queue keys) is from the [seeds]
 * (artist names) in [graph]: 0 for a seed, `OUTSIDE` for one the graph
 * doesn't reach within two hops.
 */
export const artistHopsFrom = (
  seeds: readonly string[],
  graph: ArtistGraph | null,
): ((artists: readonly string[]) => number) => finishSteps(artistHopsFromSteps(seeds, graph));

/** `artistHopsFrom`, a step per edge the walk follows and per artist it reaches. */
export function* artistHopsFromSteps(
  seeds: readonly string[],
  graph: ArtistGraph | null,
): Generator<void, (artists: readonly string[]) => number> {
  const hops = new Map<string, number>();
  for (const name of seeds) hops.set(magicArtistKey(name), 0);
  if (graph !== null)
    for (const neighbour of yield* artistNeighbourhoodSteps(graph, seeds)) {
      yield;
      const key = magicArtistKey(neighbour.name);
      if (!hops.has(key)) hops.set(key, neighbour.hops);
    }
  return (artists) => Math.min(OUTSIDE, ...artists.map((artist) => hops.get(artist) ?? OUTSIDE));
}

/**
 * The session Artist variety measures [session] by: a DJ session's own, and any other at the step
 * of Discover's Artist variety slider ([sliders]'s `faithfulness`), so a Magic Queue's batches
 * keep to it as a DJ session's do (#1753). Both apps pass it to `djVarietyCandidates`.
 */
export const magicVarietySession = (
  session: MagicSession,
  sliders: MixSliders,
  /** Magic Queue's moods (`magicSessionMoods`), which a batch's matched songs take turns among. */
  moods: readonly DjMood[] = [],
): MagicSession =>
  session.dj !== undefined
    ? session
    : {
        ...session,
        dj: {
          variety: DJ_VARIETIES[sliders.faithfulness - 1]!,
          newMusic: 3,
          faithfulness: sliders.faithfulness,
          popularity: sliders.popularity,
          mood: moods,
        },
      };

/**
 * The candidates a batch of [session] may hold, each pool in its ranked
 * order. Any session but a DJ one keeps [pools] as they are (a Magic Queue
 * gets one from `magicVarietySession`). Artist variety sets how many artists
 * a batch holds (`VARIETY_ARTISTS`, #2057): its most on the session's first
 * batch and every other one after, its least on the rest, so a queue plays
 * both counts.
 *
 * A song counts by the closest artist it credits. Every selected artist
 * (the session's radio artists) is in, however many; the others come in by
 * their hops from the selected ones in [graph], then by their best song's
 * rank, until the batch holds the step's count.
 * Given a [size], an artist with nothing for New music's familiar places (or
 * its new ones) gives way to the next one that has, while those places need it.
 * Each of them leads with their best song, then their songs come in ranked
 * order up to their share, then their remaining ones. A share is a batch's
 * songs over the step's least count, rounded up (10 over 3 artists: 4), and
 * rounded down for a selected artist, whose song often opened the queue (10
 * over 9: 1). Songs carry it (`RankedRadioSong.artistShare`), so New music's
 * share can't fill a batch with one artist's files (#2708). Same artists has
 * no such limit. Only an artist with a song a batch can take counts: not
 * played or learned from yet, and in the liked pool not a recording the
 * seed's radios brought too.
 *
 * With fewer songs within those shares than [size], the rest is filled with
 * the other artists' songs, nearest first: the next hop out, then the one
 * after, then artists outside the neighbourhood. A filled song ranks behind
 * the others, and a farther fill behind a nearer one. So a graph that knows
 * few artists, or none (null), doesn't leave a batch short. With no [size],
 * nothing is filled.
 *
 * The files of another genre (`RankedRadioSong.outOfGenre`) count towards none of it: with a
 * [size] they all come last, for the places no other song fills; a faithful session has none.
 */
export const djVarietyCandidates = <S extends RankedRadioSong>(
  session: MagicSession,
  graph: ArtistGraph | null,
  pools: DjCandidatePools<S>,
  size = 0,
): DjCandidatePools<S> => finishSteps(djVarietyCandidatesSteps(session, graph, pools, size));

/** A pool's songs, each one's artist and hops, whether a batch can take it, and the pass that took it. */
interface VarietyPool<S> {
  readonly songs: readonly S[];
  /** The closest artist each song credits, and their hops. */
  readonly artists: readonly string[];
  readonly distances: readonly number[];
  readonly usable: readonly boolean[];
  /** The pass that took each song, by its place in [songs]. */
  readonly taken: Map<number, number>;
}

/** The songs a batch holds, for an artist's share of it when no size is asked. */
const BATCH_SONGS = 10;

/** `djVarietyCandidates`, a step per candidate and pass, for a background slice (#1448). */
export function* djVarietyCandidatesSteps<S extends RankedRadioSong>(
  session: MagicSession,
  graph: ArtistGraph | null,
  pools: DjCandidatePools<S>,
  size = 0,
): Generator<void, DjCandidatePools<S>> {
  const shares: SongShares<S> = new Map();
  const varied = yield* varietySteps(session, graph, pools, size, [], shares);
  return yield* withSharesSteps(varied, shares);
}

/** The share each song counts towards, by the song as it was ranked. */
type SongShares<S> = Map<S, ArtistShare>;

/** [pools] with each song carrying its share, a step per song. */
function* withSharesSteps<S extends RankedRadioSong>(
  pools: DjCandidatePools<S>,
  shares: SongShares<S>,
): Generator<void, DjCandidatePools<S>> {
  if (shares.size === 0) return pools;
  const marked = (song: S): S => {
    const artistShare = shares.get(song);
    return artistShare === undefined ? song : { ...song, artistShare };
  };
  return { seed: yield* mapSteps(pools.seed, marked), liked: yield* mapSteps(pools.liked, marked) };
}

/** A mood's matched and unknown candidates, each as the pools a batch is picked from. */
export interface DjVarietyMoodPools<S> {
  readonly matched: DjCandidatePools<S>;
  readonly unknown: DjCandidatePools<S>;
}

/**
 * `djVarietyCandidates` over a mood's [matched] candidates and then its
 * [unknown] ones (`djMoodFiltered`) in one pass: the unknown ones fill a
 * batch behind the matched ones, and the matched songs' artists count
 * towards the step's artists among them. Each is filled to [size].
 * With several moods, the matched songs then take turns among them again
 * by the moods each one [fits] (`djMoodFiltered`'s), since the fill moves
 * the songs from farther out behind the others: a mood whose songs come
 * from farther out still gets its turns.
 */
export const djVarietyMoodPools = <S extends RankedRadioSong>(
  session: MagicSession,
  graph: ArtistGraph | null,
  matched: DjCandidatePools<S>,
  unknown: DjCandidatePools<S>,
  size = 0,
  fits: ReadonlyMap<S, readonly DjMood[]> = new Map(),
): DjVarietyMoodPools<S> =>
  finishSteps(djVarietyMoodPoolsSteps(session, graph, matched, unknown, size, fits));

/** `djVarietyMoodPools`, a step per candidate and pass, for a background slice (#1448). */
export function* djVarietyMoodPoolsSteps<S extends RankedRadioSong>(
  session: MagicSession,
  graph: ArtistGraph | null,
  matched: DjCandidatePools<S>,
  unknown: DjCandidatePools<S>,
  size = 0,
  fits: ReadonlyMap<S, readonly DjMood[]> = new Map(),
): Generator<void, DjVarietyMoodPools<S>> {
  const held: string[] = [];
  const shares: SongShares<S> = new Map();
  const varied = yield* varietySteps(session, graph, matched, size, held, shares);
  const unknownPools =
    unknown.seed.length + unknown.liked.length === 0
      ? unknown
      : yield* varietySteps(session, graph, unknown, size, held, shares);
  const moods = session.dj?.mood ?? [];
  const turns = (songs: readonly S[]) =>
    djMoodTurnsSteps(
      songs,
      moods,
      (song) => fits.get(song),
      (song) => song.source,
    );
  const matchedPools =
    moods.length < 2
      ? varied
      : { seed: yield* turns(varied.seed), liked: yield* turns(varied.liked) };
  return {
    matched: yield* withSharesSteps(matchedPools, shares),
    unknown: yield* withSharesSteps(unknownPools, shares),
  };
}

/**
 * `djVarietyCandidatesSteps`, counting the artists in [held] as already in
 * the batch; the artists it picks join [held], and its songs' limits [shares].
 */
function* varietySteps<S extends RankedRadioSong>(
  session: MagicSession,
  graph: ArtistGraph | null,
  all: DjCandidatePools<S>,
  size: number,
  held: string[],
  shares: SongShares<S>,
): Generator<void, DjCandidatePools<S>> {
  if (session.dj === undefined) return all;
  // A radio can know a mismatch from the artist alone. It must not stop a song
  // queue reading on, even when the first page already meets New music's share.
  const strictSong = session.seed.kind === "track" && session.dj.faithfulness <= 3;
  const fits = (song: S) => fitsGenre(song) && !(strictSong && song.genreFit === "differs");
  const pools = {
    seed: yield* filterSteps(all.seed, fits),
    liked: yield* filterSteps(all.liked, fits),
  };
  const hopsOf = yield* artistHopsFromSteps(session.radioArtists, graph);
  const eligible = yield* magicRadioEligibleSteps(session, [...pools.seed, ...pools.liked]);
  const extras = new Set(yield* magicLearnedExtrasSteps(pools.seed, pools.liked));
  const { least, most } = VARIETY_ARTISTS[session.dj.variety];
  const wanted = session.batches % 2 === 0 ? most : least;
  const places = size > 0 ? size : BATCH_SONGS;
  const share = Math.ceil(places / least);
  const selectedShare = Math.max(1, Math.floor(places / least));
  // Same artists is asked for the selected artists' songs: it limits none of them.
  const limited = session.dj.variety !== "low";
  const shareOf = (hops: number): number => (limited && hops === 0 ? selectedShare : share);
  function* pool(
    songs: readonly S[],
    usable: (song: S) => boolean,
  ): Generator<void, VarietyPool<S>> {
    const artists: string[] = [];
    const distances: number[] = [];
    const usables: boolean[] = [];
    for (const song of songs) {
      let closest = song.artists[0] ?? "";
      let hops = OUTSIDE;
      for (const artist of song.artists) {
        const each = hopsOf([artist]);
        if (each < hops) [closest, hops] = [artist, each];
      }
      artists.push(closest);
      distances.push(hops);
      usables.push(usable(song));
      yield;
    }
    return { songs, artists, distances, usable: usables, taken: new Map() };
  }
  const seed = yield* pool(pools.seed, eligible);
  const liked = yield* pool(pools.liked, (song) => eligible(song) && extras.has(song));
  // The artists with a song a batch can take, nearest first, then by their best song's rank.
  const best = new Map<string, { readonly hops: number; readonly at: number }>();
  let at = 0;
  for (const each of [seed, liked])
    for (const [index, artist] of each.artists.entries()) {
      yield;
      if (each.usable[index] && !best.has(artist))
        best.set(artist, { hops: each.distances[index]!, at });
      at++;
    }
  const ordered = yield* sortSteps(
    [...best.entries()],
    ([, a], [, b]) => a.hops - b.hops || a.at - b.at,
  );
  // Every selected artist is in; the others join, nearest first, up to the step's count.
  const picked = new Set(held);
  for (const [artist, { hops }] of ordered) {
    if (hops > 0 && picked.size >= wanted) break;
    picked.add(artist);
  }
  if (limited && size > 0) {
    // How many songs of each source an artist can give the batch without going past their share.
    const gives = { library: new Map<string, number>(), stream: new Map<string, number>() };
    for (const each of [seed, liked])
      for (const [index, artist] of each.artists.entries()) {
        yield;
        if (!each.usable[index]) continue;
        const from = gives[each.songs[index]!.source];
        from.set(artist, Math.min(selectedShare, (from.get(artist) ?? 0) + 1));
      }
    const streams = Math.round(size * Math.max(0, Math.min(1, session.ytShare)));
    const wantedOf = { library: size - streams, stream: streams };
    const given = { library: 0, stream: 0 };
    const count = (artist: string, by: 1 | -1) => {
      for (const source of ["library", "stream"] as const)
        given[source] += by * (gives[source].get(artist) ?? 0);
    };
    for (const artist of picked) count(artist, 1);
    for (const [source, other] of [
      ["library", "stream"],
      ["stream", "library"],
    ] as const) {
      // The farthest first; each leaves at most once.
      const leaving = ordered
        .filter(
          ([artist, { hops }]) =>
            hops > 0 && picked.has(artist) && !held.includes(artist) && !gives[source].has(artist),
        )
        .map(([artist, { hops }]) => ({ artist, hops }));
      for (const [artist, { hops }] of ordered) {
        yield;
        if (given[source] >= wantedOf[source]) break;
        if (picked.has(artist) || !gives[source].has(artist)) continue;
        const last = leaving.pop();
        // An artist outside the neighbourhood only takes the place of another one outside it.
        if (last === undefined || (hops === OUTSIDE && last.hops < OUTSIDE)) break;
        const out = last.artist;
        const left = given[other] - gives[other].get(out)! + (gives[other].get(artist) ?? 0);
        if (left < wantedOf[other]) break;
        picked.delete(out);
        count(out, -1);
        picked.add(artist);
        count(artist, 1);
      }
    }
  }
  for (const artist of picked) if (!held.includes(artist)) held.push(artist);
  let pass = 0;
  let count = 0;
  const counts = new Map<string, number>();
  /** Takes, in ranked order, each song [admits] while fewer than [limit] usable ones are taken. */
  function* take(
    admits: (artist: string, hops: number, usable: boolean) => boolean,
    limit = Infinity,
  ): Generator<void> {
    pass++;
    for (const each of [seed, liked])
      for (const [index, artist] of each.artists.entries()) {
        if (count >= limit) return;
        yield;
        const usable = each.usable[index]!;
        if (each.taken.has(index) || !admits(artist, each.distances[index]!, usable)) continue;
        each.taken.set(index, pass);
        if (!usable) continue;
        count++;
        counts.set(artist, (counts.get(artist) ?? 0) + 1);
      }
  }
  // Each picked artist's best song, then their songs up to a batch's share each, then the rest.
  yield* take((artist, _, usable) => usable && picked.has(artist) && !counts.has(artist));
  yield* take(
    (artist, hops, usable) =>
      picked.has(artist) && (!usable || counts.get(artist)! < shareOf(hops)),
  );
  // Other artists come in before a picked one goes past their share.
  if (limited)
    for (let hop = 1; hop <= OUTSIDE; hop++)
      yield* take(
        (artist, hops, usable) =>
          hops === hop && usable && (counts.get(artist) ?? 0) < shareOf(hops),
        size,
      );
  yield* take((artist) => picked.has(artist));
  for (let hop = 0; hop <= OUTSIDE; hop++) yield* take((_, hops) => hops === hop, size);
  function* kept(each: VarietyPool<S>): Generator<void, S[]> {
    const order = yield* sortSteps(
      [...each.taken.entries()],
      ([a, passA], [b, passB]) => passA - passB || a - b,
    );
    return order.map(([index]) => each.songs[index]!);
  }
  // Unfilled pools decide whether to read a radio on: when every artist's songs together fill a
  // batch within the shares, the picked ones' limits are no reason to.
  if (limited && (size > 0 || !(yield* fillsWithinShares())))
    for (const each of [seed, liked])
      for (const index of each.taken.keys()) {
        yield;
        shares.set(each.songs[index]!, {
          artist: each.artists[index]!,
          most: shareOf(each.distances[index]!),
          selectedMost: selectedShare,
        });
      }
  function* fillsWithinShares(): Generator<void, boolean> {
    const songs = new Map<string, number>();
    const streams = new Map<string, number>();
    let [all, fresh] = [0, 0];
    for (const each of [seed, liked])
      for (const [index, artist] of each.artists.entries()) {
        yield;
        if (!each.usable[index]) continue;
        const most = shareOf(each.distances[index]!);
        const held = songs.get(artist) ?? 0;
        if (held < most) all++;
        songs.set(artist, held + 1);
        if (each.songs[index]!.source !== "stream") continue;
        const heldStreams = streams.get(artist) ?? 0;
        if (heldStreams < most) fresh++;
        streams.set(artist, heldStreams + 1);
      }
    return all >= places && fresh >= Math.round(places * Math.max(0, Math.min(1, session.ytShare)));
  }
  const varied = { seed: yield* kept(seed), liked: yield* kept(liked) };
  // Only a final batch can spend the reserve, after both radio pools run short.
  if (size === 0 || session.faithful) return varied;
  for (const pool of ["seed", "liked"] as const) {
    for (const song of all[pool]) {
      yield;
      if (!fits(song)) varied[pool].push(song.outOfGenre ? song : { ...song, outOfGenre: true });
    }
  }
  return varied;
}

/**
 * The song of the radio [radioId]'s page [songs] that starts a DJ queue
 * before its first batch is read: the first one that batch could take. Not a
 * video, not [disliked], not played or learned from yet
 * (`magicRadioEligibleSteps`), on a family tile's radio of its family
 * (`djRadioSongAllowed`), and within the Artist variety's reach of the
 * selected artists in [graph] (Low: a selected artist's song). With none in
 * reach, the nearest, as the batch fills (`djVarietyCandidates`). With a
 * mood, [moodFit] (`djMoodFit`) picks among the songs it matches first, and
 * among the ones it can't tell only when the page has no match; it never
 * picks an off song. Null when the page has no song the batch could take.
 */
export const djFirstRadioSong = <S extends YtAlbumSong & { readonly video?: boolean }>(
  session: MagicSession,
  radioId: string,
  songs: readonly S[],
  {
    profileOf,
    graph = null,
    disliked = NO_DISLIKES,
    moodFit = () => "matched",
  }: {
    readonly profileOf: GenreProfileOf;
    readonly graph?: ArtistGraph | null;
    readonly disliked?: DislikedSongs;
    /** The session's mood's verdict on a song; every song matches with no mood. */
    readonly moodFit?: (song: S) => DjMoodFit;
  },
): S | null => {
  const exclude = magicRadioExclusions(session, songs);
  const reach = session.dj === undefined ? OUTSIDE : REACH[session.dj.variety];
  const hopsOf = djArtistHops(session, graph);
  /** The best song for each verdict: the first in reach, else the nearest. */
  const best = new Map<DjMoodFit, { readonly song: S; readonly hops: number }>();
  for (const song of songs) {
    if (
      song.video === true ||
      exclude.has(ytTrackId(song.videoId)) ||
      isDisliked(disliked, { videoId: song.videoId }) ||
      !djRadioSongAllowed(session, radioId, song.artists, profileOf, graph)
    )
      continue;
    const fit = moodFit(song);
    if (fit === "off") continue;
    const hops = Math.max(Math.floor(reach), hopsOf(song.artists.map(magicArtistKey)));
    const held = best.get(fit);
    if (held === undefined || hops < held.hops) best.set(fit, { song, hops });
    if (fit === "matched" && hops === Math.floor(reach)) return song;
  }
  return (best.get("matched") ?? best.get("unknown"))?.song ?? null;
};

/**
 * How long a DJ session with a mood waits for a radio song the cached
 * features say matches it before it starts with one they can't tell.
 */
export const DJ_FIRST_UNKNOWN_WAIT_MS = 1500;

/**
 * Which song starts a DJ session with a mood while its radios load
 * (`djFirstRadioSong` picks each radio's): the first [matched] one at once.
 * With none yet, the first song of [unknown] mood starts once
 * `DJ_FIRST_UNKNOWN_WAIT_MS` has passed ([waitedMs]), a radio has [answered]
 * from the network, or every radio has ([settled]), so a cold features cache
 * doesn't hold the music back. Null once every radio answered with no song to
 * start; undefined while it should wait.
 */
export const djFirstSongPick = <S>({
  matched,
  unknown,
  waitedMs,
  answered,
  settled,
}: {
  readonly matched: S | null;
  readonly unknown: S | null;
  readonly waitedMs: number;
  readonly answered: boolean;
  readonly settled: boolean;
}): S | null | undefined => {
  if (matched !== null) return matched;
  if (unknown !== null && (settled || answered || waitedMs >= DJ_FIRST_UNKNOWN_WAIT_MS))
    return unknown;
  return settled ? null : undefined;
};
