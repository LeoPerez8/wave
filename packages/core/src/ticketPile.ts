/** Home's concert pile: tickets not seen yet on top, then the seen ones, each in the order given. */
export const ticketPile = <A extends { readonly id: string }>(
  shows: readonly A[],
  seen: ReadonlySet<string>,
): readonly A[] => [
  ...shows.filter((show) => !seen.has(show.id)),
  ...shows.filter((show) => seen.has(show.id)),
];
