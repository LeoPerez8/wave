/** The radios a Magic Queue reads, one reader per session and radio (docs/spec.md, Magic Queue). */
import * as Effect from "effect/Effect";

import type { SongRadioPage, SongRadioSeed } from "./songRadioSession.ts";

/** One radio's reader, as `createSongRadioSession` makes it. */
export interface SongRadioReader<R> {
  readonly current: () => SongRadioPage | null;
  readonly read: (when: {
    readonly online: boolean;
    readonly low: boolean | Effect.Effect<boolean>;
    readonly deadlineAt?: number;
  }) => Effect.Effect<SongRadioPage | null, never, R>;
}

/** A radio with the page its reader holds (null before one arrives). */
export interface SongRadioRead {
  readonly seed: SongRadioSeed;
  readonly page: SongRadioPage | null;
}

/** How many sessions keep their readers: the latest ones, by last use. */
const SESSIONS = 20;

/**
 * Readers by session id, then by radio (`SongRadioSeed.id`), made by
 * [create] the first time a session asks for a radio, with the page the
 * radio cache keeps for it: [cached] reads every new radio's page at once. A
 * radio drawn again in the same session reuses its reader, so its live first
 * page is read once a session and its continuation only when low.
 */
export const createSongRadioReaders = <R>(
  create: (seed: SongRadioSeed, cached: SongRadioPage | null) => SongRadioReader<R>,
  cached: (ids: readonly string[]) => Effect.Effect<ReadonlyMap<string, SongRadioPage>> = () =>
    Effect.succeed(new Map()),
) => {
  const sessions = new Map<string, Map<string, SongRadioReader<R>>>();
  const readersOf = (sessionId: string, seeds: readonly SongRadioSeed[]) =>
    Effect.gen(function* () {
      const radios = sessions.get(sessionId) ?? new Map<string, SongRadioReader<R>>();
      sessions.delete(sessionId);
      sessions.set(sessionId, radios);
      if (sessions.size > SESSIONS) sessions.delete(sessions.keys().next().value!);
      const missing = seeds.filter((seed) => !radios.has(seed.id)).map((seed) => seed.id);
      const pages = missing.length === 0 ? new Map() : yield* cached(missing);
      return seeds.map((seed) => {
        let reader = radios.get(seed.id);
        if (reader === undefined) {
          reader = create(seed, pages.get(seed.id) ?? null);
          radios.set(seed.id, reader);
        }
        return { seed, reader };
      });
    });
  return {
    /**
     * What [seeds]' radios hold for session [sessionId] now (a new reader its
     * cached page), in [seeds]' order, without reading the network.
     */
    current: (sessionId: string, seeds: readonly SongRadioSeed[]): Effect.Effect<SongRadioRead[]> =>
      Effect.map(readersOf(sessionId, seeds), (readers) =>
        readers.map(({ seed, reader }) => ({ seed, page: reader.current() })),
      ),
    /** Reads concurrently; a partial cache answers immediately while missing pages load. */
    read: (
      sessionId: string,
      seeds: readonly SongRadioSeed[],
      when: {
        readonly online: boolean;
        readonly low: boolean | ((seed: SongRadioSeed) => boolean | Effect.Effect<boolean>);
        /** When the reads waited for stop (epoch ms), a deadline shared with what came before them. */
        readonly deadlineAt?: number;
        /** Notifies as each radio answers, without waiting for the other radios. */
        readonly onPage?: (read: SongRadioRead) => Effect.Effect<void>;
      },
    ): Effect.Effect<SongRadioRead[], never, R> =>
      Effect.gen(function* () {
        const readers = yield* readersOf(sessionId, seeds);
        const cached = readers.map(({ seed, reader }) => ({ seed, page: reader.current() }));
        if (when.onPage !== undefined)
          yield* Effect.forEach(
            cached.filter(({ page }) => page !== null),
            (entry) => when.onPage!(entry),
            { concurrency: "unbounded" },
          );
        const read = Effect.forEach(
          readers,
          ({ seed, reader }) =>
            Effect.flatMap(
              reader.read({
                online: when.online,
                low: typeof when.low === "boolean" ? when.low : when.low(seed),
                ...(when.deadlineAt === undefined ? {} : { deadlineAt: when.deadlineAt }),
              }),
              (page) => {
                const result = { seed, page };
                return when.onPage === undefined
                  ? Effect.succeed(result)
                  : Effect.as(when.onPage(result), result);
              },
            ),
          { concurrency: "unbounded" },
        );
        if (cached.some(({ page }) => page !== null) && cached.some(({ page }) => page === null)) {
          if (when.onPage === undefined) {
            yield* Effect.forkDetach(read);
            return cached;
          }
        }
        return yield* read;
      }),
  };
};
