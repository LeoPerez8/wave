/** Returns the fixed row height for each artist-page list slot. */
export const artistSlotSize = (
  type: string,
  section: number,
  similar: number,
  more: number,
  shelf: number,
): number | undefined => {
  if (type === "section") return section;
  if (type === "similar") return similar;
  if (type === "about") return undefined;
  if (type === "more") return more;
  return shelf;
};
