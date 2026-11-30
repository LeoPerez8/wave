/**
 * Picking a few things at random, the heavier ones more often: the seeds of
 * Home's mixes, which change from build to build but lean towards what the
 * owner plays most.
 */

/** A random source as `Math.random` is one: each call a number from 0 up to (not including) 1. */
export type RandomSource = () => number;

/**
 * Up to [count] of [items], each once, picked one after another at random
 * from [random], each with a chance in proportion to its [weight] among those
 * not picked yet. In the order they were picked. Weights must be above 0.
 */
export const pickWeighted = <T>(
  items: readonly T[],
  count: number,
  weight: (item: T) => number,
  random: RandomSource,
): T[] => {
  // One typed array of weights and a bitmap of the picked: no object per
  // item and no splice. The total is summed again per pick in the same order,
  // so the draws equal those of an object per item to the last bit.
  const weights = new Float64Array(items.length);
  for (let at = 0; at < items.length; at++) weights[at] = weight(items[at]!);
  const taken = new Uint8Array(items.length);
  const picked: T[] = [];
  while (picked.length < count && picked.length < items.length) {
    let total = 0;
    for (let at = 0; at < weights.length; at++) if (taken[at] === 0) total += weights[at]!;
    let left = random() * total;
    let index = -1;
    for (let at = 0; at < weights.length; at++) {
      if (taken[at] === 1) continue;
      // Rounding can leave a sliver past the last one: that's the last one.
      index = at;
      if ((left -= weights[at]!) < 0) break;
    }
    taken[index] = 1;
    picked.push(items[index]!);
  }
  return picked;
};

/**
 * How heavily a seed with [countedPlays] weighs in a pick: more plays weigh
 * more, but less than in proportion (the square root), so the few most
 * played don't take every pick. One with no plays still has a chance.
 */
export const playsWeight = (countedPlays: number): number =>
  Math.sqrt(Math.max(0, countedPlays) + 1);

/**
 * A random source that gives the same numbers for the same [key] every
 * time (mulberry32, seeded with the key's FNV-1a hash): a build's variety
 * made again, for a re-rank.
 */
export const seededRandom = (key: string): RandomSource => {
  let state = 0x81_1c_9d_c5;
  for (let index = 0; index < key.length; index++)
    state = Math.imul(state ^ key.charCodeAt(index), 0x01_00_01_93);
  return () => {
    state = (state + 0x6d_2b_79_f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
};

/** Same draws and floating point accumulation as pickWeighted, without an unbounded scan. */
export function* pickWeightedSteps<T>(
  items: readonly T[],
  count: number,
  weight: (item: T) => number,
  random: RandomSource,
): Generator<void, T[]> {
  const left: { item: T; weight: number; picked: boolean }[] = [];
  for (const item of items) {
    left.push({ item, weight: weight(item), picked: false });
    yield;
  }
  const picked: T[] = [];
  while (picked.length < count && picked.length < left.length) {
    let total = 0;
    for (const entry of left) {
      if (!entry.picked) total += entry.weight;
      yield;
    }
    let at = random() * total;
    let selected: (typeof left)[number] | undefined;
    for (const entry of left) {
      if (!entry.picked) {
        selected = entry;
        at -= entry.weight;
        if (at < 0) break;
      }
      yield;
    }
    if (selected === undefined) break;
    selected.picked = true;
    picked.push(selected.item);
    yield;
  }
  return picked;
}
