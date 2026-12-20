/** A phrase favors a playable timed match. Keep an equally good existing top result. */
export const searchLeadSong = <K>(
  top: K | null,
  phrase: boolean,
  matches: readonly { readonly id: K; readonly timed: boolean }[],
): K | null => {
  if (!phrase || matches.some((match) => match.timed && match.id === top)) return top;
  return matches.find((match) => match.timed)?.id ?? top;
};
