import type { CatalogSong, DjAudioFeatures } from "@wave/core";
import * as Effect from "effect/Effect";

interface MagicQueueMoodReader {
  readonly djCatalogMoodFeatures: () => Effect.Effect<
    ReadonlyMap<string, DjAudioFeatures>,
    unknown
  >;
  readonly djLibraryMoodFeatures: () => Effect.Effect<
    ReadonlyMap<string, DjAudioFeatures>,
    unknown
  >;
  readonly songGenres: (
    ids: readonly string[],
  ) => Effect.Effect<
    readonly { readonly id: string | number; readonly genre: string | null }[],
    unknown
  >;
}

/** The cached mood data Magic Queue's library and radio rankings use. */
export const magicQueueMoodInputs = (
  store: MagicQueueMoodReader,
  catalog: readonly CatalogSong[],
  mood: readonly string[],
) =>
  Effect.gen(function* () {
    const moodFeatures =
      mood.length === 0
        ? new Map<string, DjAudioFeatures>()
        : yield* store.djCatalogMoodFeatures().pipe(Effect.orElseSucceed(() => new Map()));
    const libraryMoodFeatures =
      mood.length === 0
        ? new Map<string, DjAudioFeatures>()
        : yield* store.djLibraryMoodFeatures().pipe(Effect.orElseSucceed(() => new Map()));
    const genreRows =
      mood.length === 0
        ? []
        : yield* store
            .songGenres(catalog.map(({ song }) => song.videoId))
            .pipe(Effect.orElseSucceed(() => []));
    const moodGenres = new Map(genreRows.map(({ id, genre }) => [String(id), genre] as const));
    return { moodFeatures, libraryMoodFeatures, moodGenres };
  });
