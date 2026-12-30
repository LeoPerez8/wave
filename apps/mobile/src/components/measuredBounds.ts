export type MeasuredBound = { x: number; width: number };

/** Updates one measured child without publishing an unchanged bounds array. */
export const measuredBounds = <A extends MeasuredBound | undefined>(
  previous: readonly A[],
  index: number,
  x: number,
  width: number,
): readonly A[] => {
  if (previous[index]?.x === x && previous[index]?.width === width) return previous;
  const next = [...previous];
  next[index] = { x, width } as A;
  return next;
};
