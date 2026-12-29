import {
  magicOpeningSteps,
  magicSessionOrbit,
  type MagicOpening,
  type MagicOpeningInput,
  type MagicSession,
  type QueueState,
  type YtAlbumSong,
  type StreamGenres,
} from "@wave/core";
import type { RadioGenreOptions, RadioGenreProgress } from "@wave/client/genreClassifier";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Queue from "effect/Queue";

export const opensWithGenres = (session: MagicSession) =>
  session.batches === 0 &&
  session.seed.kind === "track" &&
  !session.continuation &&
  (!session.tasteMembers || magicSessionOrbit(session) !== null) &&
  !session.dj;

const CHECKPOINTS = [10, 25];

/** Refill while there is still one song ahead, or hand off if that refill cannot help. */
export const openingNeedsRefill = (state: QueueState): boolean =>
  state.entries.length - state.index <= 2;

/** One read for both radio groups and both faithfulness levels. A missing row stays
 * unknown for this whole checkpoint, even when classification finishes mid-rank. */
export const openingGenreSnapshot = <P extends { readonly audio: readonly YtAlbumSong[] }>(
  seed: readonly P[],
  liked: readonly P[],
  streamId: string | undefined,
  read: (ids: readonly string[]) => Effect.Effect<ReadonlyMap<string, StreamGenres>, unknown>,
) =>
  Effect.gen(function* () {
    const ids = new Set<string>();
    if (streamId) ids.add(streamId);
    for (const group of [seed, liked])
      for (const radio of group) for (const song of radio.audio) ids.add(song.videoId);
    const genres = yield* read([...ids]).pipe(
      Effect.orElseSucceed(() => new Map<string, StreamGenres>()),
    );
    const knownVideos = new Set<string>();
    for (const [id, evidence] of genres)
      if (evidence.genres?.length || evidence.genreHints?.length) knownVideos.add(id);
    return { seed, liked, genres, knownVideos };
  });

type Steps = ReturnType<typeof magicOpeningSteps>;
type Update = NonNullable<Steps extends Generator<void, infer Result> ? Result : never>;
type Ranking = Pick<MagicOpeningInput, "seed" | "liked" | "fallback"> & {
  readonly knownVideos?: ReadonlySet<string>;
};
interface Snapshot {
  readonly session: MagicSession;
  readonly state: QueueState;
  readonly protectedKeys?: ReadonlySet<string>;
  readonly dislikes?: ReadonlySet<string>;
}

interface OpeningPass<E, R> {
  readonly initial: Ranking;
  readonly sessionId: string;
  readonly stream: YtAlbumSong | null;
  readonly pool: readonly YtAlbumSong[];
  readonly snapshot: () => Snapshot | null;
  readonly select: (steps: Steps) => Effect.Effect<Update | null, never, R>;
  readonly rank: (current: MagicSession) => Effect.Effect<Ranking, E, R>;
  readonly classify: (
    work: Pick<RadioGenreOptions, "opening" | "reserve" | "progress">,
  ) => Effect.Effect<RadioGenreProgress, unknown>;
  readonly urgent: Effect.Effect<void>;
  /** Commit only if the snapshot still holds in the queue's command lane. */
  readonly publish: (update: Update, current: Snapshot) => Effect.Effect<boolean, E, R>;
}

/** A single classifier pass, with a single consumer so checkpoints cannot overtake one another. */
export const runMagicOpening = <E, R>(pass: OpeningPass<E, R>) =>
  Effect.gen(function* () {
    const first = pass.snapshot();
    if (!first || first.session.id !== pass.sessionId) return null;
    const preview = yield* pass.select(magicOpeningSteps({ ...first, ...pass.initial }));
    if (!preview) return null;
    const seen = new Set<string>();
    const unique = ({ videoId }: YtAlbumSong) => {
      if (seen.has(videoId) || seen.size >= (pass.stream ? 50 : 49)) return false;
      seen.add(videoId);
      return true;
    };
    const orbit = magicSessionOrbit(first.session) !== null;
    const opening = [
      ...(pass.stream ? [pass.stream] : []),
      ...preview.batch.songs
        .slice(0, 5)
        .flatMap((p) => (p.source === "stream" && p.song ? [p.song] : [])),
    ].filter(unique);
    const reserve = orbit ? [] : pass.pool.filter(unique);
    const wake = yield* Queue.sliding<void>(1);
    let checked: RadioGenreProgress = {
      checked: 0,
      total: seen.size,
      requests: 0,
      failed: 0,
      openingDone: false,
    };
    let done = false;
    const checkedVideos = new Set(opening.map((song) => song.videoId));
    let seeking = false;
    let early = false;
    const notify = () => {
      Queue.offerUnsafe(wake, undefined);
    };
    const progress = (next: RadioGenreProgress, videoId?: string) => {
      if (videoId) checkedVideos.add(videoId);
      const boundary = !checked.openingDone && next.openingDone;
      checked = next;
      if (boundary || seeking || CHECKPOINTS.includes(next.checked)) notify();
    };
    yield* Effect.forkChild(
      pass.classify({ opening, reserve, progress }).pipe(
        Effect.match({
          onFailure: () => {
            checked = { ...checked, failed: checked.failed + 1 };
          },
          onSuccess: (last) => {
            checked = last;
          },
        }),
        Effect.map(() => {
          done = true;
          notify();
        }),
      ),
    );
    const deadline = yield* Effect.forkChild(
      Effect.raceFirst(pass.urgent, Effect.sleep(45_000)).pipe(
        Effect.map(() => {
          early = true;
          notify();
        }),
      ),
    );
    let previous: MagicOpening | undefined;
    let lastCount = 0;
    let firstAt = 0;
    let firstSongs = 0;
    let escaped = false;
    checkpoints: for (;;) {
      // Rearm on each publication. An urgent pass with no room left gives the
      // normal batch picker its turn instead of spinning on the same tail.
      const urgent = previous
        ? yield* Effect.raceFirst(Effect.as(Queue.take(wake), false), Effect.as(pass.urgent, true))
        : yield* Effect.as(Queue.take(wake), false);
      const final = done;
      const refining = previous !== undefined;
      const count = checked.checked;
      const beforeChecks = !checked.openingDone;
      if (previous && !final && !urgent && !CHECKPOINTS.some((n) => lastCount < n && count >= n))
        continue;
      if (!previous && !final && !early && !checked.openingDone) continue;
      for (;;) {
        const snapshot = pass.snapshot();
        if (!snapshot || snapshot.session.id !== pass.sessionId) return null;
        // A check finishing mid-rank may be newer than the genres that rank read.
        const eligible =
          !orbit && !previous && !final && !early ? new Set(checkedVideos) : undefined;
        const ranking = yield* pass.rank(snapshot.session);
        if (eligible && ranking.knownVideos) for (const id of ranking.knownVideos) eligible.add(id);
        const update = yield* pass.select(
          magicOpeningSteps({
            ...snapshot,
            ...ranking,
            previous,
            checkedVideos: eligible,
          }),
        );
        const live = pass.snapshot();
        if (!live || live.session.id !== pass.sessionId) return null;
        if (
          live.session !== snapshot.session ||
          live.state !== snapshot.state ||
          live.dislikes !== snapshot.dislikes
        )
          continue;
        if (!update) return null;
        // Edits or new evidence can rule out the entire priority group.
        if (update.needsAlternative || (!previous && update.batch.songs.length === 0)) {
          if (!eligible) return null;
          seeking = true;
          if (checked.checked > count) notify();
          continue checkpoints;
        }
        if (!(yield* pass.publish(update, snapshot))) continue;
        if (!previous) {
          yield* Fiber.interrupt(deadline);
          seeking = false;
          firstAt = Date.now();
          firstSongs = update.opening.visible.size;
          escaped = beforeChecks;
        }
        previous = update.opening;
        break;
      }
      const state = pass.snapshot()?.state;
      const exhausted = urgent && state && openingNeedsRefill(state);
      if (orbit || (final && refining) || exhausted)
        return { firstAt, firstSongs, escaped, songs: previous.visible.size, progress: checked };
      if (final) notify();
      lastCount = count;
    }
  });
