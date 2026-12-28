import {
  magicOpeningSteps,
  type MagicOpening,
  type MagicOpeningInput,
  type MagicSession,
  type QueueState,
  type YtAlbumSong,
} from "@wave/core";
import type { RadioGenreOptions, RadioGenreProgress } from "@wave/client/genreClassifier";
import * as Effect from "effect/Effect";
import * as Queue from "effect/Queue";

type Steps = ReturnType<typeof magicOpeningSteps>;
type Update = NonNullable<Steps extends Generator<void, infer Result> ? Result : never>;
type Ranking = Pick<MagicOpeningInput, "seed" | "liked" | "fallback">;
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
    const opening = [
      ...(pass.stream ? [pass.stream] : []),
      ...preview.batch.songs.flatMap((p) => (p.source === "stream" && p.song ? [p.song] : [])),
    ].filter(unique);
    const reserve = pass.pool.filter(unique);
    const wake = yield* Queue.sliding<void>(1);
    let checked: RadioGenreProgress = {
      checked: 0,
      total: seen.size,
      requests: 0,
      failed: 0,
      openingDone: false,
    };
    let done = false;
    let early = false;
    const notify = () => {
      Queue.offerUnsafe(wake, undefined);
    };
    const progress = (next: RadioGenreProgress) => {
      const boundary = !checked.openingDone && next.openingDone;
      checked = next;
      if (boundary || next.checked === 10 || next.checked === 25) notify();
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
    yield* Effect.forkChild(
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
      yield* Queue.take(wake);
      const final = done;
      const refining = previous !== undefined;
      const count = checked.checked;
      const beforeChecks = !checked.openingDone;
      if (previous && !final && ![10, 25].some((n) => lastCount < n && count >= n)) continue;
      if (!previous && !final && !early && !checked.openingDone) continue;
      for (;;) {
        const snapshot = pass.snapshot();
        if (!snapshot || snapshot.session.id !== pass.sessionId) return null;
        const ranking = yield* pass.rank(snapshot.session);
        // The first frame only takes songs that had their turn in the high priority group.
        const eligible = (songs: Ranking["seed"]) =>
          songs.filter(
            (song) =>
              song.source === "library" || opening.some((s) => s.videoId === song.song?.videoId),
          );
        const choices =
          previous || final || early
            ? ranking
            : {
                seed: eligible(ranking.seed),
                liked: eligible(ranking.liked),
                fallback:
                  ranking.fallback &&
                  (() => {
                    const fill = ranking.fallback!();
                    return { seed: eligible(fill.seed), liked: eligible(fill.liked) };
                  }),
              };
        const update = yield* pass.select(magicOpeningSteps({ ...snapshot, ...choices, previous }));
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
        if (!previous && update.batch.songs.length === 0) {
          if (final || early) return null;
          continue checkpoints;
        }
        if (!(yield* pass.publish(update, snapshot))) continue;
        if (!previous) {
          firstAt = Date.now();
          firstSongs = update.opening.visible.size;
          escaped = beforeChecks;
        }
        previous = update.opening;
        break;
      }
      if (final && refining)
        return { firstAt, firstSongs, escaped, songs: previous.visible.size, progress: checked };
      if (final) notify();
      lastCount = count;
    }
  });
