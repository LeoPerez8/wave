/**
 * The Magic Queue's Library stand-in (docs/spec.md, DJ and Magic Queue):
 * while a batch is late (no network, a slow one, a radio that couldn't be
 * read) and the queue's last song is playing, a few Library songs ranked by
 * the session's mood and Artist variety join Up Next, with no network, so
 * the music doesn't stop. The batch joins after them once it lands.
 */
import type { ArtistGraph } from "./artistGraph.ts";
import { finishSteps, sortSteps } from "./buildSteps.ts";
import { isDisliked, NO_DISLIKES, type DislikedSongs } from "./dislikes.ts";
import { djMoodsFit, djMoodTurnsSteps, type DjAudioFeatures } from "./djMood.ts";
import type { DjMood } from "./djSettings.ts";
import { djArtistTile } from "./dj.ts";
import { keptOutAsNoise } from "./genreFit.ts";
import { songGenreWeights } from "./genreWeights.ts";
import { artistHopsFrom, REACH } from "./djVariety.ts";
import {
  magicArtistKey,
  magicSongKeys,
  wantsMagicBatch,
  type MagicPick,
  type MagicSession,
  type MagicSong,
  type MagicSongLength,
} from "./magicQueue.ts";
import type { QueueState } from "./queue.ts";
import { tasteWeight, type TasteProfile } from "./tasteProfile.ts";

/** How [magicStandIn] is asked: what it knows of the session's batch and of the Library. */
export interface MagicStandInOptions {
  /** Whether a pick of the session's batch is under way. */
  readonly picking: boolean;
  /** The songs' lengths, which say the ones that can't play now; without it, every song can. */
  readonly length?: MagicSongLength | null;
  /**
   * Library songs' features by Track id (`djMoodFit`), as a batch reads
   * them: their own video's stream features, else their file's ISRC tag's.
   */
  readonly moodFeatures?: ReadonlyMap<string, DjAudioFeatures>;
  /**
   * The moods the session goes by (`magicSessionMoods`): Magic Queue's own
   * for a session DJ didn't start. Without it, a DJ session's moods.
   */
  readonly moods?: readonly DjMood[];
  /** The disliked songs: none stands in. */
  readonly disliked?: DislikedSongs;
  /** The artist graph Artist variety reads, or null when it isn't built. */
  readonly graph?: ArtistGraph | null;
  /** What the owner likes, or null before it's read: among songs that rank alike, more liked first. */
  readonly taste?: TasteProfile | null;
}

/** Stand-in songs to append, and the session that holds them as queued. */
export interface MagicStandIn {
  readonly session: MagicSession;
  readonly trackIds: readonly string[];
}

/** A Library song that may stand in, and where it ranks. */
interface Candidate {
  readonly song: MagicSong;
  /**
   * 0 unused and known to fit the mood (or no mood), 1 unused of unknown
   * mood, 2 and 3 the same replayed, 4 off the mood (`magicStandInSteps`).
   */
  readonly tier: number;
  /** 0 inside the DJ selection (`selected`), else 1. */
  readonly outside: number;
  /** Its artists' hops from the selected ones, within reach counted as reach. */
  readonly distance: number;
  /** For a replay, when the session last queued it; -1 for an unused song. */
  readonly last: number;
  /** `tasteWeight`, 1 with no taste profile. */
  readonly weight: number;
  /** Its place in the Library's order. */
  readonly at: number;
  /** The session's moods it's known to fit. */
  readonly fits: readonly DjMood[];
}

/**
 * Whether a Library song is inside [session]'s selection, which a DJ
 * session's batches draw from first (`djLibraryCandidates`): a selected
 * album's song, a selected artist's song, a song of a selected genre
 * family (or hinted in one), or a family tile's artist's song in that family
 * or with no genre.
 */
const selected = (session: MagicSession): ((song: MagicSong) => boolean) => {
  const seedSongs = new Set((session.seedSongs ?? []).map((seed) => seed.id));
  const familyRadios = new Map(
    (session.djGenreRadios ?? []).map((radio) => [radio.id, radio.families] as const),
  );
  const families = new Set([...familyRadios.values()].flat());
  // Each selected artist, with the families it's held to when it came only from a family tile.
  const artists = new Map<string, readonly string[] | null>();
  for (const name of session.radioArtists) {
    const tile = djArtistTile(name)?.key;
    artists.set(magicArtistKey(name), (tile === undefined ? null : familyRadios.get(tile)) ?? null);
  }
  return (song) =>
    seedSongs.has(`song:${song.trackId}`) ||
    // A hint counts a song in, and never out: a family artist's hinted song still has no genre.
    songGenreWeights(song).some((genre) => families.has(genre.key)) ||
    song.artists.some((artist) => {
      const only = artists.get(artist);
      return only === null || (only !== undefined && song.genre === null);
    });
};

/** How many Library songs a stand-in appends at a time. */
export const MAGIC_STAND_IN_SONGS = 2;

/**
 * Whether [session]'s queue [state] wants Library songs to stand in for its
 * batch now: the last song that can play ([length]) is playing with Repeat off, and its batch
 * hasn't landed though it's still wanted (`wantsMagicBatch`). The first
 * batch (none followed the first song yet) gets its pick: a stand-in comes
 * only once that pick ended without songs, failed or found none. A later batch was asked for while a
 * few songs were left (`MAGIC_ASK_AHEAD`), so by the last song it's late,
 * even while its pick still runs ([picking]).
 */
export const magicStandInDue = (
  session: MagicSession,
  state: QueueState,
  { picking, length = null }: Pick<MagicStandInOptions, "picking" | "length">,
): boolean =>
  state.repeat === "off" &&
  state.index >= 0 &&
  state.entries.slice(state.index + 1).every(({ trackId }) => length?.(trackId) === "cantPlay") &&
  (session.batches > 0 || !picking) &&
  wantsMagicBatch(session, state, length);

/**
 * The Library songs of [library] (its playable songs) that stand in for
 * [session]'s late batch in [state], in order, and [session] holding them as
 * queued (`magicStandInHeld`); null when none is due or none can play.
 */
export const magicStandIn = (
  session: MagicSession,
  state: QueueState,
  library: readonly MagicSong[],
  options: MagicStandInOptions,
): MagicStandIn | null => finishSteps(magicStandInSteps(session, state, library, options));

/**
 * [session] placing [trackIds] as stand-ins for the app log, which tells them
 * from a batch's songs (`picks`). Nothing else changes, so it's safe to save
 * before they're queued, even if queuing them fails: one that starts at once
 * has its place already.
 */
export const magicStandInPlaced = (
  session: MagicSession,
  trackIds: readonly string[],
): MagicSession => ({
  ...session,
  picks: {
    ...session.picks,
    ...Object.fromEntries(
      trackIds.map((id): [string, MagicPick] => [id, { at: "stand-in", fit: "unknown" }]),
    ),
  },
});

/**
 * [session] holding [trackIds] as its latest queued songs: each id once in
 * `used`, a replayed one moved to the end. The queue saves the session it
 * holds once the stand-ins are appended, so a session saved meanwhile keeps
 * what it learned.
 */
export const magicStandInHeld = (
  session: MagicSession,
  trackIds: readonly string[],
): MagicSession => {
  const held = new Set(trackIds);
  return {
    ...magicStandInPlaced(session, trackIds),
    used: [...session.used.filter((id) => !held.has(id)), ...trackIds],
  };
};

/**
 * Whether Library stand-ins leave [song] out as sleep noise (`keptOutAsNoise`): it is neither
 * inside the selection nor in a [session] that started from noise.
 */
export const standInLeavesOut = (
  { session, inSelection }: Pick<LibraryStandInSeed, "session" | "inSelection">,
  song: MagicSong,
): boolean =>
  keptOutAsNoise(
    session?.seedProfile == null ? null : new Map(Object.entries(session.seedProfile)),
    song,
  ) && !inSelection(song);

/** `magicStandIn`, a step per Library song, for a background slice (#1448). */
export function* magicStandInSteps(
  session: MagicSession,
  state: QueueState,
  library: readonly MagicSong[],
  options: MagicStandInOptions,
): Generator<void, MagicStandIn | null> {
  if (!magicStandInDue(session, state, options)) return null;
  // Artist variety: a song inside the selection comes first; outside it, a
  // song counts by its closest artist's hops from the selected ones, every
  // hop within reach alike (`djVarietyCandidates`). A session that isn't a
  // DJ one reaches only its seed artists, so they lead.
  const trackIds = yield* libraryStandInSteps(
    {
      artists: session.radioArtists,
      inSelection: selected(session),
      reach: session.dj === undefined ? 0 : REACH[session.dj.variety],
      session,
      state,
      count: MAGIC_STAND_IN_SONGS,
    },
    library,
    options,
  );
  if (trackIds.length === 0) return null;
  // Later batches leave out other versions of the stand-ins too.
  const picked = new Set(trackIds);
  const keys = library.flatMap((song) => (picked.has(song.trackId) ? magicSongKeys(song) : []));
  const held = magicStandInHeld(session, trackIds);
  return {
    session: keys.length
      ? { ...held, usedSongs: [...new Set([...(session.usedSongs ?? []), ...keys])] }
      : held,
    trackIds,
  };
}

/** Who Library stand-ins grow from, for `libraryStandInSteps`. */
export interface LibraryStandInSeed {
  /** The artists (by name) whose songs lead, then their neighbours' by hops in the artist graph. */
  readonly artists: readonly string[];
  /** Whether a song is inside the selection, which comes before the artists' hops. */
  readonly inSelection: (song: MagicSong) => boolean;
  /** How many hops count alike (Artist variety's `REACH`). */
  readonly reach: number;
  /** The Magic Queue session under way, whose moods, variety and queued songs count; null without. */
  readonly session: MagicSession | null;
  /** The queue: its songs count as queued already. */
  readonly state: QueueState;
  /** How many songs to pick, at most. */
  readonly count: number;
}

/**
 * Up to [seed]'s count of [library]'s songs (its playable ones), ranked as
 * a Library stand-in ranks them: the session's moods, dislikes, the
 * artists' hops, the songs not queued yet first; no sleep noise
 * (`standInLeavesOut`). Empty when none can play.
 */
export function* libraryStandInSteps(
  seed: LibraryStandInSeed,
  library: readonly MagicSong[],
  options: Omit<MagicStandInOptions, "picking">,
): Generator<void, readonly string[]> {
  const { session, state, reach, inSelection } = seed;
  const {
    moodFeatures = new Map(),
    moods = session?.dj?.mood ?? [],
    disliked = NO_DISLIKES,
    graph = null,
    taste = null,
  } = options;
  const hopsOf = artistHopsFrom(seed.artists, graph);
  // When the session last queued each song: it played or queued it, or the
  // song is in Up Next or was played from it (added by hand too).
  const last = new Map<string, number>();
  const queuedIds = [...(session?.used ?? []), ...state.entries.map((entry) => entry.trackId)];
  for (const [at, id] of queuedIds.entries()) last.set(id, at);
  // Songs known to fit the mood come first; songs of unknown mood fill in
  // behind them, so a Library without features still keeps the session
  // playing. Once every unused one has played, the used ones replay the same
  // way, the longest ago first. A song every mood rules off plays only as
  // the last resort: the music stops only when the Library has no song to
  // play. A disliked song never plays. With several moods, the songs known
  // to fit them take turns among them, the first mood picked first.
  const candidates: Candidate[] = [];
  for (const [at, song] of library.entries()) {
    yield;
    if (isDisliked(disliked, { id: song.trackId }) || standInLeavesOut(seed, song)) continue;
    const { fit, fits } =
      moods.length === 0
        ? { fit: "matched", fits: [] }
        : djMoodsFit(moods, moodFeatures.get(song.trackId) ?? null, null, song.style);
    const queuedAt = last.get(song.trackId) ?? -1;
    const tier = fit === "off" ? 4 : (fit === "matched" ? 0 : 1) + (queuedAt >= 0 ? 2 : 0);
    candidates.push({
      song,
      tier,
      outside: inSelection(song) ? 0 : 1,
      distance: Math.max(reach, hopsOf(song.artists)),
      last: queuedAt,
      weight: taste === null ? 1 : tasteWeight(taste, song),
      at,
      fits,
    });
  }
  // Within a tier: the unused songs before the replays, the longest ago
  // first; then the selection, the nearest artists, and the owner's taste.
  const sorted = yield* sortSteps(
    candidates,
    (a, b) =>
      a.tier - b.tier ||
      a.last - b.last ||
      a.outside - b.outside ||
      a.distance - b.distance ||
      b.weight - a.weight ||
      a.at - b.at,
  );
  const ranked = yield* djMoodTurnsSteps(
    sorted,
    moods,
    (candidate) => candidate.fits,
    (candidate) => candidate.tier,
  );
  // High credits no artist twice, unless nothing else is left.
  const picked = new Set<Candidate>();
  const held = new Set<string>();
  for (const unique of session?.dj?.variety === "high" ? [true, false] : [false])
    for (const candidate of ranked) {
      if (picked.size >= seed.count) break;
      yield;
      if (picked.has(candidate)) continue;
      if (unique && candidate.song.artists.some((artist) => held.has(artist))) continue;
      picked.add(candidate);
      for (const artist of candidate.song.artists) held.add(artist);
    }
  return ranked.filter((each) => picked.has(each)).map((each) => each.song.trackId);
}
