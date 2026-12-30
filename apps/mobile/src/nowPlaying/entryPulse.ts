export type EntryPulseState = {
  readonly entryKey: string | null;
  readonly pending: boolean;
  readonly playing: boolean;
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
  const started = !state.playing && playing;
  const pending =
    reduceMotion || !playing ? false : changed ? entryKey !== null : started || state.pending;
  const start = pending && ready;
  return {
    state: { entryKey, pending: pending && !start, playing },
    start,
  };
};
