/** What a Text says about font scaling, itself or inherited from its parent Text. */
export interface TextScaling {
  readonly allowFontScaling?: boolean | undefined;
  readonly maxFontSizeMultiplier?: number | undefined;
}

/**
 * The factor Android applies to a Text's font size at [fontScale]: none when the Text opts out,
 * capped by a `maxFontSizeMultiplier` of 1 or more (0 and smaller values set no cap).
 */
export const textScale = (fontScale: number, text: TextScaling): number => {
  if (text.allowFontScaling === false) return 1;
  const cap = text.maxFontSizeMultiplier;
  return cap !== undefined && cap >= 1 ? Math.min(fontScale, cap) : fontScale;
};
