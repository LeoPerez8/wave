/** Six horizontal cover bands with no gaps, used by Recognize's matched-cover reveal. */
export function recognizedCoverBands(size: number): readonly { top: number; height: number }[] {
  const count = 6;
  return Array.from({ length: count }, (_, index) => {
    const top = (size / count) * index;
    return { top, height: index === count - 1 ? size - top : size / count };
  });
}

/** The visual endpoints for DJ's selected and unselected tile artwork. */
export function djSelectionVisual(progress: number, size: number, inset: number) {
  "worklet";
  const value = Math.max(0, Math.min(1, progress));
  return {
    pictureScale: 1 + (size / (size - inset * 2) - 1) * (1 - value),
    ringOpacity: value,
    checkOpacity: value,
    checkScale: 0.7 + 0.3 * value,
  } as const;
}
