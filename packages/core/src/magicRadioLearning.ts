/** Magic Queue keeps its seed in the lead while learning from liked-song radios. */
import { magicQueueTransitionOrder } from "./magicQueueTransitions.ts";
import type { TransitionSound } from "./magicQueueTransitions.ts";
import type { MagicSong } from "./magicQueue.ts";
import { filterSteps, finishSteps, mapSteps } from "./buildSteps.ts";
import {
  countArtistShares,
  fitsGenre,
  hasArtistRoom,
  radioRankingBatchSteps,
  songsWithinShares,
  type ArtistCounts,
  type RankedRadioSong,
} from "./radioRanking.ts";
import { djRoundGivenBack, type DjTurn } from "./djRounds.ts";
import { jamSharedBatchSteps, jamSongMembers, type JamMemberTaste } from "./jamBatch.ts";
import {
  countedMagicSignals,
  magicArtistKey,
  magicPickGenre,
  magicSongKeys,
  magicSessionIsJam,
  type MagicArtistKey,
  type MagicPick,
  type MagicSession,
} from "./magicQueue.ts";
import type { YtAlbumSong } from "./ytDiscover.ts";
import { hasVersionNote, recordingMatches, recordingMatchTitle, ytTrackId } from "./ytMusic.ts";

/** Automatic continuations stay with files offline or without YT Music consent. */
export const availableMagicSongs = (
  session: MagicSession,
  songs: readonly RankedRadioSong[],
  where: MagicSongsWhere,
): RankedRadioSong[] => finishSteps(availableMagicSongsSteps(session, songs, where));

/** Where a batch's songs can play from: online, with YT Music on, and the videos kept offline. */
export interface MagicSongsWhere {
  readonly online: boolean;
  readonly ytMusic: boolean;
  readonly cachedVideos: ReadonlySet<string> | null;
}

/** `availableMagicSongs`, a step per song, for a background slice (#1448). */
export const availableMagicSongsSteps = (
  session: MagicSession,
  songs: readonly RankedRadioSong[],
  { online, ytMusic, cachedVideos }: MagicSongsWhere,
): Generator<void, RankedRadioSong[]> =>
  filterSteps(
    songs,
    (song) =>
      song.source === "library" ||
      (ytMusic &&
        (online ||
          (!session.continuation &&
            song.song !== null &&
            cachedVideos?.has(song.song.videoId)))) === true,
  );

/** Keep learned recordings out even when a Library song's video id was unknown before its radio read. */
export const magicRadioExclusions = (
  session: MagicSession,
  songs: Iterable<YtAlbumSong>,
): ReadonlySet<string> => finishSteps(magicRadioExclusionsSteps(session, songs));

/** `magicRadioExclusions`, a step per song, for a background slice (#1448). */
export function* magicRadioExclusionsSteps(
  session: MagicSession,
  songs: Iterable<YtAlbumSong>,
): Generator<void, ReadonlySet<string>> {
  const exclude = yield* excludedIds(session);
  const keys = yield* sessionKeys(session);
  for (const song of songs) {
    if (magicSongKeys(song).some((key) => keys.has(key))) exclude.add(ytTrackId(song.videoId));
    yield;
  }
  return exclude;
}

function* excludedIds(session: MagicSession) {
  const exclude = new Set<string>();
  for (const id of session.used) {
    exclude.add(id);
    yield;
  }
  for (const id of session.seedVideoIds) exclude.add(ytTrackId(id));
  for (const radio of session.likedRadios ?? []) {
    if (radio.videoId !== undefined) exclude.add(ytTrackId(radio.videoId));
  }
  return exclude;
}

/**
 * The liked radios' songs a batch may take beside [seed]'s: a recording the
 * original radio brought belongs to its majority, even if a liked radio has it too.
 * A step per candidate.
 */
export function* magicLearnedExtrasSteps<S extends Pick<RankedRadioSong, "trackId" | "song">>(
  seed: readonly S[],
  liked: readonly S[],
): Generator<void, S[]> {
  const ids = new Set<string>();
  const recordings = new Map<string, NonNullable<RankedRadioSong["song"]>[]>();
  for (const candidate of seed) {
    ids.add(candidate.trackId);
    yield;
    const song = candidate.song;
    if (song === null) continue;
    const key = recordingMatchTitle(song.title);
    const bucket = recordings.get(key) ?? [];
    bucket.push(song);
    recordings.set(key, bucket);
  }
  return yield* filterSteps(liked, (candidate) => {
    if (ids.has(candidate.trackId)) return false;
    const song = candidate.song;
    return (
      song === null ||
      !(recordings.get(recordingMatchTitle(song.title)) ?? []).some(
        (other) =>
          other.videoId === song.videoId ||
          recordingMatches(
            {
              title: other.title,
              artist: other.artists.join(", "),
              durationMs: other.durationMs ?? 0,
            },
            song,
          ),
      )
    );
  });
}

function* sessionKeys(session: MagicSession) {
  const keys = new Set<string>();
  for (const key of session.usedSongs ?? []) {
    keys.add(key);
    yield;
  }
  const held = new Set<string>();
  if (session.seedSongs)
    for (const id of session.used) {
      held.add(id);
      yield;
    }
  for (const song of session.seedSongs ?? []) {
    if (held.has(song.id.replace(/^song:/, "")))
      for (const key of magicSongKeys(song)) keys.add(key);
    yield;
  }
  for (const radio of [session.radioSeed, ...(session.likedRadios ?? [])]) {
    if (radio && radio.kind !== "artist") for (const key of magicSongKeys(radio)) keys.add(key);
    yield;
  }
  return keys;
}

/**
 * Choose originals before versions, retaining the ranking within each group. A
 * song that fits, a version too, comes before a file of another genre; a
 * faithful session's fallback takes them alike.
 */
export function* magicRadioEligibleSteps<S extends RankedRadioSong>(
  session: MagicSession,
  candidates: Iterable<S>,
): Generator<void, (song: S) => boolean> {
  const used = yield* sessionKeys(session);
  const exclude = yield* excludedIds(session);
  const chosen = new Set<S>();
  const versions: S[] = [];
  const files: S[] = [];
  const fileVersions: S[] = [];
  const take = (candidate: S) => {
    const keys = magicSongKeys(candidate.song ?? candidate);
    if (keys.some((key) => used.has(key))) return;
    for (const key of keys) used.add(key);
    chosen.add(candidate);
  };
  for (const candidate of candidates) {
    yield;
    if (
      exclude.has(candidate.trackId) ||
      (candidate.song && exclude.has(ytTrackId(candidate.song.videoId)))
    )
      continue;
    const fits = session.faithful || fitsGenre(candidate);
    if (hasVersionNote(candidate.song?.title ?? candidate.title ?? ""))
      (fits ? versions : fileVersions).push(candidate);
    else if (fits) take(candidate);
    else files.push(candidate);
  }
  for (const candidate of [...versions, ...files, ...fileVersions]) {
    take(candidate);
    yield;
  }
  return (song) => chosen.has(song);
}

/** About a third from liked radios, filling shortages from the other pool. */
export const magicRadioBatch = (
  seed: readonly RankedRadioSong[],
  liked: readonly RankedRadioSong[],
  options: { readonly size: number; readonly newMusicShare: number },
): RankedRadioSong[] => finishSteps(magicRadioBatchSteps(seed, liked, options));

/** `magicRadioBatch`, a step per candidate. */
function* magicRadioBatchSteps(
  seed: readonly RankedRadioSong[],
  liked: readonly RankedRadioSong[],
  options: {
    readonly size: number;
    readonly newMusicShare: number;
    /** What the batch holds of each artist; null lets artists go past their shares. */
    readonly counts?: ArtistCounts | null;
  },
): Generator<void, RankedRadioSong[]> {
  const counts = options.counts === undefined ? new Map<string, number>() : options.counts;
  const extra = yield* magicLearnedExtrasSteps(seed, liked);
  const learned = yield* radioRankingBatchSteps(extra, {
    ...options,
    counts,
    size: Math.max(Math.round(options.size / 3), options.size - seed.length),
  });
  const remaining = options.size - learned.length;
  const streams = Math.round(options.size * Math.max(0, Math.min(1, options.newMusicShare)));
  const original = yield* radioRankingBatchSteps(seed, {
    size: remaining,
    counts,
    newMusicShare:
      remaining === 0
        ? 0
        : (streams - learned.filter((song) => song.source === "stream").length) / remaining,
  });
  if (original.length === 0) return learned;
  const result: RankedRadioSong[] = [];
  let at = 0;
  for (const [index, song] of original.entries()) {
    result.push(song);
    const due = Math.floor(((index + 1) * learned.length) / original.length);
    while (at < due) result.push(learned[at++]!);
  }
  return result;
}

/** Whether [song] is new to the owner: a stream, not in their Library (New music). */
const isStream = (song: RankedRadioSong): boolean => song.source === "stream";

/** A seed song plays ahead of a session's first batch, except a continued queue's and DJ's. */
const batchSize = (session: MagicSession): number =>
  session.batches === 0 && !session.continuation && session.seed.kind !== "dj"
    ? 9
    : session.seed.kind === "dj" && session.batches === 0 && session.used.length > 0
      ? 9
      : 10;

/** Whether each radio pool needs continuations to fill its batch and New music share. */
export const magicRadioReadPlan = (
  session: MagicSession,
  seed: readonly RankedRadioSong[],
  liked: readonly RankedRadioSong[],
  hasLikedRadios: boolean,
): {
  readonly size: number;
  readonly likedQuota: number;
  readonly seedLow: boolean;
  readonly likedLow: boolean;
} => {
  const size = batchSize(session);
  const likedQuota = hasLikedRadios ? Math.round(size / 3) : 0;
  // One artist's songs past their share don't make up for the others'.
  const low = (ranked: readonly RankedRadioSong[], target: number) =>
    songsWithinShares(ranked).length < target ||
    songsWithinShares(ranked.filter(isStream)).length < Math.round(target * session.ytShare);
  return {
    size,
    likedQuota,
    seedLow: low(seed, size - Math.min(likedQuota, liked.length)),
    likedLow: hasLikedRadios && low(liked, Math.max(likedQuota, size - seed.length)),
  };
};

/** Read the playable tail and already resident evidence only at the last slice. */
export interface MagicBatchTransitions {
  /** Omitted for the tail-only control. Null means the seed is unknown. */
  readonly seedSound?: TransitionSound | null;
  readonly shuffle: boolean;
  readonly faithfulness: number;
  readonly preceding: MagicSong;
  readonly featureOf?: (trackId: string) => TransitionSound | undefined;
}

function smoothBatch(
  selected: RankedRadioSong[],
  seed: readonly RankedRadioSong[],
  liked: readonly RankedRadioSong[],
  session: MagicSession,
  context: MagicBatchTransitions,
) {
  const { preceding, featureOf } = context;
  if (
    !preceding.artists.length ||
    countedMagicSignals(session.radioSignals ?? []).some(
      (signal) =>
        signal.song.trackId === preceding.trackId &&
        (signal.kind === "skip" || signal.kind === "removed"),
    )
  )
    return;
  const features = new Map<string, TransitionSound>();
  for (const song of [preceding, ...selected]) {
    const feature = featureOf?.(song.trackId);
    if (feature) features.set(song.trackId, feature);
  }
  const candidates = selected.map((song) => ({
    song,
    trackId: song.trackId,
    artists: song.artists,
    score: song.score,
    pool:
      (seed.includes(song) ? "seed" : liked.includes(song) ? "liked" : song.trackId) +
      ":" +
      song.source,
    priority: 0,
  }));
  const ordered = magicQueueTransitionOrder(candidates, {
    enabled: true,
    ...(context.seedSound !== undefined ? { seedSound: context.seedSound } : {}),
    precedingTrackId: preceding.trackId,
    precedingArtists: preceding.artists,
    features,
  });
  selected.splice(0, selected.length, ...ordered.map((row) => row.song));
}

/**
 * Selects and commits a ranked batch against the latest session, including
 * recording aliases. A short batch fills its missing places from [fallback]'s
 * ranking, which is only asked for then (ranking is the slow part), and then
 * from the files of another genre (`RankedRadioSong.outOfGenre`), which a
 * faithful session takes only from its fallback. The chosen songs come back
 * in order with their track ids.
 */
export const completeMagicRadioBatch = (
  session: MagicSession,
  seed: readonly RankedRadioSong[],
  liked: readonly RankedRadioSong[],
  fallback?: () => MagicRadioFallback,
  jam?: readonly JamMemberTaste[],
  transition?: () => MagicBatchTransitions | null,
): CompletedMagicRadioBatch =>
  finishSteps(completeMagicRadioBatchSteps(session, seed, liked, fallback, jam, transition));

/** The rankings a short faithful batch fills its missing places from. */
export interface MagicRadioFallback {
  readonly seed: readonly RankedRadioSong[];
  readonly liked: readonly RankedRadioSong[];
}

/** A completed batch: the session that took it, and its songs in order with their track ids. */
export interface CompletedMagicRadioBatch {
  readonly session: MagicSession;
  readonly trackIds: readonly string[];
  readonly songs: readonly RankedRadioSong[];
}

/**
 * `completeMagicRadioBatch`, a few candidates per step, for a background
 * slice (#1448): a batch weighs the whole playable Library. A Jam's batch,
 * given its members' tastes ([jam], `magicSessionMemberTastes`), shares its
 * places among them (`jamSharedBatchSteps`) before the ranking fills what's
 * left, and keeps each song's attribution (`MagicSession.jamAttribution`).
 */
export function* completeMagicRadioBatchSteps(
  session: MagicSession,
  seed: readonly RankedRadioSong[],
  liked: readonly RankedRadioSong[],
  fallback?: () => MagicRadioFallback,
  jam?: readonly JamMemberTaste[],
  transition?: () => MagicBatchTransitions | null,
  size = batchSize(session),
): Generator<void, CompletedMagicRadioBatch> {
  const fitting = {
    seed: yield* filterSteps(seed, fitsGenre),
    liked: yield* filterSteps(liked, fitsGenre),
  };
  // The files of another genre: a faithful session never takes them from its own ranking.
  const outside = session.faithful
    ? []
    : yield* filterSteps(both(seed, liked), (song) => !fitsGenre(song));
  const eligible = yield* magicRadioEligibleSteps(
    session,
    both(both(fitting.seed, fitting.liked), outside),
  );
  const eligibleSeed = yield* filterSteps(fitting.seed, eligible);
  const eligibleLiked = yield* filterSteps(fitting.liked, eligible);
  const files = yield* filterSteps(outside, eligible);
  let primary = yield* magicRadioBatchSteps(eligibleSeed, eligibleLiked, {
    size,
    newMusicShare: session.ytShare,
  });
  const turns = session.djTurns?.batch === session.batches ? session.djTurns.turns : null;
  let round = session.djRound;
  if (turns !== null) {
    const played = yield* djTurnsPlayedSteps(
      turns,
      (session.djArtistSeeds ?? []).map(magicArtistKey),
      [primary, eligibleSeed, eligibleLiked, files],
      size,
    );
    // Turns past the batch's places wait for the next one; one with no song is let go.
    if (round !== undefined) round = djRoundGivenBack(round, played.givenBack);
    // A batch with no turn played still plays what it can, so the queue goes on.
    if (played.songs.length > 0) primary = played.songs;
  }
  const tastes = magicSessionIsJam(session) && jam !== undefined && jam.length > 1 ? jam : null;
  // Everyone's share first, from the batch as ranked, then the rest of the ranking; a share
  // that can't be filled is given back below.
  // New music's places in the batch, which the shares and what fills them after keep.
  const newPlaces = Math.round(size * Math.max(0, Math.min(1, session.ytShare)));
  if (tastes !== null)
    primary = yield* jamSharedBatchSteps(
      both(primary, both(eligibleSeed, eligibleLiked)),
      files,
      tastes,
      size,
      session.batches,
      { places: newPlaces, isNew: isStream },
    );
  const selected = [...primary];
  const isNewRecording = (song: RankedRadioSong): boolean =>
    !selected.some((chosen) => {
      if (chosen.trackId === song.trackId) return true;
      if (chosen.song === null || song.song === null) return false;
      return (
        chosen.song.videoId === song.song.videoId ||
        recordingMatches(
          {
            title: chosen.song.title,
            artist: chosen.song.artists.join(", "),
            durationMs: chosen.song.durationMs ?? 0,
          },
          song.song,
        )
      );
    });
  // A Jam's shares, or the artists', took part of the batch: what fills the rest makes up New
  // music's share.
  const fillShare = (places: number, pastShares: boolean) =>
    tastes === null && !pastShares
      ? session.ytShare
      : Math.max(0, Math.min(1, (newPlaces - selected.filter(isStream).length) / places));
  /**
   * Fills the places still missing from [from], leaving out the recordings already selected. Within
   * the artists' shares it goes on until no song has room: a place one source or pool can't fill
   * goes to the other before an artist goes past their share.
   */
  function* fill(
    from: MagicRadioFallback,
    allowed: (song: RankedRadioSong) => boolean,
    pastShares = false,
  ): Generator<void> {
    for (;;) {
      const places = size - selected.length;
      if (places <= 0) return;
      const counts: ArtistCounts = new Map();
      countArtistShares(counts, selected);
      const isFill = (song: RankedRadioSong) =>
        (pastShares || hasArtistRoom(counts, song)) && allowed(song) && isNewRecording(song);
      const added = yield* magicRadioBatchSteps(
        yield* filterSteps(from.seed, isFill),
        yield* filterSteps(from.liked, isFill),
        {
          size: places,
          newMusicShare: fillShare(places, pastShares),
          counts: pastShares ? null : counts,
        },
      );
      selected.push(...added);
      if (added.length === 0 || pastShares) return;
    }
  }
  const original = { seed: eligibleSeed, liked: eligibleLiked };
  const all = () => true;
  yield* fill(original, all);
  const primaryCount = selected.length;
  if (selected.length < size) {
    const late = yield* lateSharesSteps(
      session.radioArtists,
      fallback?.() ?? { seed: [], liked: [] },
      original,
    );
    const eligibleLate = yield* magicRadioEligibleSteps(
      {
        ...session,
        usedSongs: [
          ...(session.usedSongs ?? []),
          ...selected.flatMap((s) => magicSongKeys(s.song ?? s)),
        ],
      },
      both(both(late.seed, late.liked), files),
    );
    // A faithful session's fallback, its ranking at Close, fills with every song left out alike.
    const fitsLate = (song: RankedRadioSong) =>
      eligibleLate(song) && (session.faithful === true || fitsGenre(song));
    // An artist goes past their share only when no other song can play. A mood's unknown songs
    // come before that; a faithful session's fallback, of looser genres, after.
    if (session.faithful !== true) yield* fill(late, fitsLate);
    yield* fill(original, all, true);
    yield* fill(late, fitsLate);
    yield* fill(late, fitsLate, true);
    yield* fill(
      { seed: [...files, ...late.seed, ...late.liked], liked: [] },
      (song) => eligibleLate(song) && !fitsGenre(song),
      true,
    );
  }
  if (selected.length === 0)
    return {
      session: round === undefined ? session : { ...session, djRound: round },
      trackIds: [],
      songs: selected,
    };
  const used = new Set<string>();
  for (const id of session.used) {
    used.add(id);
    yield;
  }
  // Fallback fills have their own tier. Keep the entire batch stable if one was needed.
  if (
    transition &&
    selected.length === primaryCount &&
    !session.faithful &&
    !session.plainPlay &&
    session.tasteMembers === undefined &&
    !session.dj &&
    session.seed.kind !== "dj"
  ) {
    const context = transition();
    if (context && !context.shuffle && context.faithfulness !== 5)
      smoothBatch(selected, eligibleSeed, eligibleLiked, session, context);
  }
  const trackIds = selected.map((song) => song.trackId);
  for (const song of selected) {
    used.add(song.trackId);
    if (song.song !== null) used.add(ytTrackId(song.song.videoId));
  }
  const batch = session.batches + 1;
  const picks: Record<string, MagicPick> = Object.create(null);
  for (const [index, song] of selected.entries()) {
    yield;
    picks[song.trackId] = {
      at: { batch, place: index + 1 },
      ...magicPickGenre(song, song.genreFit ?? "unknown"),
    };
  }
  const attribution: Record<string, readonly string[]> = { ...session.jamAttribution };
  if (tastes !== null)
    for (const song of selected) {
      const members = jamSongMembers(song, tastes);
      if (members.length > 0) attribution[song.trackId] = members;
      yield;
    }
  return {
    trackIds,
    songs: selected,
    session: {
      ...session,
      ...(tastes === null ? {} : { jamAttribution: attribution }),
      ...(round === undefined ? {} : { djRound: round }),
      picks: { ...session.picks, ...picks },
      used: [...used],
      usedSongs: [
        ...(session.usedSongs ?? []),
        ...selected.flatMap((candidate) => magicSongKeys(candidate.song ?? candidate)),
      ],
      batches: batch,
    },
  };
}

/**
 * [late], a fallback ranking Artist variety hasn't seen, with each song by an artist it limits in
 * [original] carrying the same share. The [selected] artists are limited even with no song there.
 */
function* lateSharesSteps(
  selected: readonly string[],
  late: MagicRadioFallback,
  original: MagicRadioFallback,
): Generator<void, MagicRadioFallback> {
  const shares = new Map<string, NonNullable<RankedRadioSong["artistShare"]>>();
  for (const { artistShare } of both(original.seed, original.liked)) {
    if (artistShare !== undefined) shares.set(artistShare.artist, artistShare);
    yield;
  }
  const [known] = shares.values();
  if (known === undefined) return late;
  const { selectedMost } = known;
  const chosen = new Set(selected.map(magicArtistKey));
  for (const artist of chosen) shares.set(artist, { artist, most: selectedMost, selectedMost });
  const marked = (song: RankedRadioSong): RankedRadioSong => {
    if (song.artistShare !== undefined) return song;
    const artist =
      song.artists.find((each) => chosen.has(each)) ??
      song.artists.find((each) => shares.has(each));
    return artist === undefined ? song : { ...song, artistShare: shares.get(artist)! };
  };
  return { seed: yield* mapSteps(late.seed, marked), liked: yield* mapSteps(late.liked, marked) };
}

/**
 * A DJ batch's [turns] played from the ranked [pools], the first of them
 * first: a selected artist's turn takes their best-ranked song, a
 * neighbour's the best-ranked song by an artist nobody selected (of the
 * [selected] keys), one no other neighbour of the batch credits while
 * there is one, and never a file of another genre. A song is
 * played once. Turns past [size] places are given back; a turn with no song
 * is let go.
 */
function* djTurnsPlayedSteps(
  turns: readonly DjTurn[],
  selected: readonly string[],
  pools: readonly (readonly RankedRadioSong[])[],
  size: number,
): Generator<void, { songs: RankedRadioSong[]; givenBack: DjTurn[] }> {
  const picked = new Set(selected);
  const songs: RankedRadioSong[] = [];
  const taken = new Set<string>();
  const neighbours = new Set<string>();
  const givenBack: DjTurn[] = [];
  for (const turn of turns) {
    if (songs.length >= size) {
      givenBack.push(turn);
      continue;
    }
    let found: RankedRadioSong | undefined;
    // A neighbour the batch hasn't played first; one it has only when no other is left.
    for (const fresh of turn === null ? [true, false] : [false]) {
      for (const pool of pools) {
        for (const song of pool) {
          yield;
          if (taken.has(song.trackId)) continue;
          if (
            turn === null
              ? !fitsGenre(song) ||
                song.artists.some(
                  (artist) => picked.has(artist) || (fresh && neighbours.has(artist)),
                )
              : !song.artists.includes(turn as MagicArtistKey)
          )
            continue;
          found = song;
          break;
        }
        if (found !== undefined) break;
      }
      if (found !== undefined) break;
    }
    if (found === undefined) continue;
    songs.push(found);
    taken.add(found.trackId);
    if (turn === null) for (const artist of found.artists) neighbours.add(artist);
  }
  return { songs, givenBack };
}

/** [first]'s values, then [second]'s, without copying either. */
function* both<A>(first: Iterable<A>, second: Iterable<A>): Generator<A> {
  yield* first;
  yield* second;
}
