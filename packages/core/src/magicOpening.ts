import { filterSteps } from "./buildSteps.ts";
import { completeMagicRadioBatchSteps, type MagicRadioFallback } from "./magicRadioLearning.ts";
import { isMagicQueue, magicSessionOrbit, magicSongKeys, type MagicSession } from "./magicQueue.ts";
import { reduceQueue, type QueueState } from "./queue.ts";
import type { RankedRadioSong } from "./radioRanking.ts";
import { ytTrackId } from "./ytMusic.ts";

/** In memory only. A displaced pick can win a slot again at a later checkpoint. */
export interface MagicOpening {
  readonly sessionId: string;
  readonly visible: ReadonlyMap<string, RankedRadioSong>;
  readonly displaced: readonly RankedRadioSong[];
}
export interface MagicOpeningInput extends MagicRadioFallback {
  readonly session: MagicSession;
  readonly state: QueueState;
  readonly fallback?: (() => MagicRadioFallback) | undefined;
  readonly previous?: MagicOpening | undefined;
  /** Additional entries the player has already prepared or played. */
  readonly protectedKeys?: ReadonlySet<string>;
  /** During the first publication, omit unchecked streams until playback needs them. */
  readonly checkedVideos?: ReadonlySet<string> | undefined;
}

/** Run against the full refreshed rankings, with the pre-opening exclusions and live signals.
 * The batch contains only the picks to install. Dispatch the command against the same queue.
 */
export function* magicOpeningSteps({
  session,
  state,
  seed,
  liked,
  fallback,
  previous,
  protectedKeys,
  checkedVideos,
}: MagicOpeningInput) {
  if (
    !isMagicQueue(session, state) ||
    (session.continuation
      ? previous !== undefined || state.repeat !== "off"
      : session.seed.kind !== "track" || state.shuffle) ||
    state.upNextCleared ||
    state.index < 0 ||
    (previous ? previous.sessionId !== session.id || session.batches !== 1 : session.batches !== 0)
  )
    return null;

  const replaceKeys = new Set<string>();
  const fixed = new Map<string, RankedRadioSong>();
  const played = new Set(
    (session.radioSignals ?? [])
      .filter((signal) => signal.kind === "skip" || signal.kind === "playedThrough")
      .map((signal) => signal.song.trackId),
  );
  const available = (previous?.displaced ?? []).filter((song) => !played.has(song.trackId));
  // Only an automatic entry with the same key and recording is ours. Manual duplicates
  // and a stream replaced by a download are outside this pass.
  const otherIds: string[] = [];
  for (const [index, entry] of state.entries.entries()) {
    yield;
    const pick = previous?.visible.get(entry.key);
    if (pick?.trackId === entry.trackId) {
      if (
        index <= state.index + 1 ||
        entry.magicMoved ||
        played.has(entry.trackId) ||
        protectedKeys?.has(entry.key)
      )
        fixed.set(entry.key, pick);
      else {
        replaceKeys.add(entry.key);
        available.push(pick);
        continue;
      }
    }
    if (index >= state.index) otherIds.push(entry.trackId);
  }
  // Reopen exactly this pass's replaceable picks and previously displaced alternatives.
  // A missing entry was removed by the listener. Its id and aliases remain excluded.
  const ids = new Set(available.flatMap(aliases));
  const keys = new Set(available.flatMap((s) => magicSongKeys(s.song ?? s)));
  // Single-pass openings take the normal first batch, including ten for a continuation.
  const size = previous
    ? 9 - fixed.size
    : session.continuation || magicSessionOrbit(session)
      ? undefined
      : 5;
  const streams = [...fixed.values()].filter((song) => song.source === "stream").length;
  const ytShare =
    previous && size !== undefined && size > 0
      ? Math.max(0, Math.min(1, (Math.round(9 * session.ytShare) - streams) / size))
      : session.ytShare;
  const ranking = {
    ...session,
    ytShare,
    batches: 0,
    used: [...session.used.filter((id) => !ids.has(id)), ...otherIds],
    usedSongs: (session.usedSongs ?? []).filter((key) => !keys.has(key)),
  };
  if (checkedVideos && !previous) {
    const eligible = (song: RankedRadioSong) =>
      song.source === "library" || (song.song !== null && checkedVideos.has(song.song.videoId));
    seed = yield* filterSteps(seed, eligible);
    liked = yield* filterSteps(liked, eligible);
    if (fallback) {
      const fill = fallback();
      const allowed = {
        seed: yield* filterSteps(fill.seed, eligible),
        liked: yield* filterSteps(fill.liked, eligible),
      };
      fallback = () => allowed;
    }
  }
  const batch = yield* completeMagicRadioBatchSteps(
    ranking,
    seed,
    liked,
    fallback,
    undefined,
    undefined,
    size,
  );
  const command = {
    type: "refineMagic" as const,
    from: state,
    replaceKeys,
    trackIds: batch.trackIds,
  };
  const selected = new Map(batch.songs.map((song) => [song.trackId, song]));
  const displaced = available.filter((pick) => !selected.has(pick.trackId));
  // Count actual places after interleaving hand-positioned picks. The same command
  // is applied by the player only if this snapshot still holds.
  const visible = new Map<string, RankedRadioSong>();
  const picks = { ...session.picks };
  for (const entry of reduceQueue(state, command).state.entries) {
    yield;
    if (entry.contextIndex === null) continue;
    const installed = replaceKeys.has(entry.key) || Number(entry.key) >= state.nextKey;
    const song = installed ? selected.get(entry.trackId) : fixed.get(entry.key);
    if (!song) continue;
    visible.set(entry.key, song);
    const pick = batch.session.picks?.[song.trackId];
    if (pick) picks[song.trackId] = { ...pick, at: { batch: 1, place: visible.size } };
  }
  const updated = {
    ...session,
    batches: previous || batch.songs.length > 0 ? 1 : 0,
    picks,
    used: [...new Set([...session.used, ...batch.songs.flatMap(aliases)])],
    usedSongs: [...new Set([...(session.usedSongs ?? []), ...(batch.session.usedSongs ?? [])])],
  };
  return {
    // Give the next reserve checks a chance before a mismatch becomes the player's fixed next item.
    needsAlternative: !!checkedVideos && !previous && batch.songs[0]?.outOfGenre === true,
    batch: { ...batch, session: updated },
    command,
    opening: { sessionId: session.id, visible, displaced },
  };
}

const aliases = (song: RankedRadioSong) =>
  song.song ? [song.trackId, ytTrackId(song.song.videoId)] : [song.trackId];
