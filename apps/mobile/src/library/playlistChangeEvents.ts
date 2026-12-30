export type PlaylistChangeEvent = {
  readonly playlistIds: readonly number[];
  readonly burst: boolean;
};

const listeners = new Set<(event: PlaylistChangeEvent) => void>();

/** Announces playlist changes without coupling a settlement writer to the playlist module. */
export const announcePlaylistChange = (event: PlaylistChangeEvent): void => {
  for (const listener of listeners) listener(event);
};

/** Follows playlist changes; returns the subscription's cleanup. */
export const onPlaylistChange = (listener: (event: PlaylistChangeEvent) => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
