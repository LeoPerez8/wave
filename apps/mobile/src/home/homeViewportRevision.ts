export interface HomeViewportPublication {
  readonly signature: string;
  readonly revision: number;
}

/** Give changed snapshots the next revision while preserving identity for unchanged data. */
export const reviseHomeViewportPublication = (
  previous: HomeViewportPublication,
  signature: string,
): HomeViewportPublication =>
  previous.signature === signature ? previous : { signature, revision: previous.revision + 1 };
