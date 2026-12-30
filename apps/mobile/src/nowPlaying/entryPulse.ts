export type EntryPulseState = {
  readonly entryKey: string | null;
  readonly pending: boolean;
};

/** Observe queue changes without treating the entry already present at mount as a new song. */
export const nextEntryPulse = (
  state: EntryPulseState,
  entryKey: string | null,
  playing: boolean,
  ready: boolean,
  reduceMotion: boolean,
): { readonly state: EntryPulseState; readonly start: boolean } => {
  const changed = state.entryKey !== entryKey;
  const pending = reduceMotion ? false : changed ? playing && entryKey !== null : state.pending;
  const start = pending && playing && ready && !reduceMotion;
  return {
    state: { entryKey, pending: pending && !start },
    start,
  };
};
