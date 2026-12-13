/**
 * Popularity for a ranking, as mixes and the Magic Queue ask for it (Core's
 * `radioPopularity`): none at the default Popularity slider, which weighs it
 * zero, unless the ranking records it (a Magic Queue batch, for the
 * early-skip report, #2115); otherwise the radios' counts for just the songs
 * being ranked, grouped in one read (#1582), so no ranking waits for or
 * reads the catalog.
 */
import {
  popularityWanted,
  radioCountPopularity,
  type MixSliderStep,
  type YtAlbumSong,
} from "@wave/core";
import * as Effect from "effect/Effect";

import { LibraryStore } from "./LibraryStore";

/**
 * A ranking's `popularityOf` at Popularity [step] for [songs]; undefined when it isn't weighed,
 * unless [recorded].
 */
export const rankingPopularity = (
  step: MixSliderStep | undefined,
  songs: Iterable<Pick<YtAlbumSong, "videoId">>,
  { recorded = false }: { readonly recorded?: boolean } = {},
) =>
  Effect.gen(function* () {
    if (!recorded && !popularityWanted(step)) return undefined;
    const ids = new Set<string>();
    for (const song of songs) ids.add(song.videoId);
    const store = yield* LibraryStore;
    return radioCountPopularity(yield* store.candidateRadioCounts([...ids]));
  });
