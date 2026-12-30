interface PlayerExpansionRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface PlayerExpansionTransform {
  readonly translateX: number;
  readonly translateY: number;
  readonly scaleX: number;
  readonly scaleY: number;
}

/** A part in its own place in the open player. */
export const PLAYER_PART_AT_REST: PlayerExpansionTransform = {
  translateX: 0,
  translateY: 0,
  scaleX: 1,
  scaleY: 1,
};

/** Maps the destination part from the mini player's measured bounds into its resting bounds. */
export const playerExpansionTransform = (
  source: PlayerExpansionRect | null,
  target: PlayerExpansionRect | null,
  progress: number,
  sheetTravel: number,
): PlayerExpansionTransform | null => {
  "worklet";
  if (
    source === null ||
    target === null ||
    source.width <= 0 ||
    source.height <= 0 ||
    target.width <= 0 ||
    target.height <= 0
  )
    return null;
  const amount = Math.min(1, Math.max(0, progress));
  const sourceX = source.x + source.width / 2;
  const sourceY = source.y + source.height / 2;
  const targetX = target.x + target.width / 2;
  const targetY = target.y + target.height / 2;
  const settled = amount === 1 && sheetTravel === 0;
  return {
    translateX: settled ? 0 : (sourceX - targetX) * (1 - amount),
    translateY: settled ? 0 : (sourceY - targetY) * (1 - amount) - sheetTravel,
    scaleX: source.width / target.width + (1 - source.width / target.width) * amount,
    scaleY: source.height / target.height + (1 - source.height / target.height) * amount,
  };
};
