/**
 * A candidate song's popularity: how many radios brought it, saturating
 * (1 - 0.5 ** radios). Mixes, the Magic Queue and its Home row weigh it only
 * when the Popularity slider leans away from the default, so only then do
 * they ask the library database for the radios' counts, grouped there for
 * the songs they rank (#1582), not as a Map over the whole catalog.
 */
import type { MixSliderStep } from "./mixSliders.ts";

/** The Popularity slider's weight on popularity: zero at the default (3). */
export const popularityLean = (step: MixSliderStep | undefined): number => 3 - (step ?? 3);

/** Whether a ranking at Popularity [step] reads popularity at all. */
export const popularityWanted = (step: MixSliderStep | undefined): boolean =>
  popularityLean(step) !== 0;

/** One song's count of the radios that brought it, as the library database groups it. */
export interface RadioCount {
  readonly videoId: string;
  readonly radios: number;
}

/** The popularity of a song a radio brought, from [radios] distinct radios. */
export const radioPopularity = (radios: number): number => 1 - 0.5 ** radios;

/** A ranking's `popularityOf` from [counts]; a song with no count has none. */
export const radioCountPopularity = (
  counts: Iterable<RadioCount>,
): ((videoId: string) => number) => {
  const popularity = new Map<string, number>();
  for (const { videoId, radios } of counts) popularity.set(videoId, radioPopularity(radios));
  return (videoId) => popularity.get(videoId) ?? 0;
};
