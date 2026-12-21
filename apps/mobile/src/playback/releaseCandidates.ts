import type { MagicSession, YtAlbumSong } from "@wave/core";

// The last completed smart playlist, without importing its screens or starting a lookup.
let current: () => readonly YtAlbumSong[] = () => [];

export const shareReleaseCandidates = (
  songs: readonly YtAlbumSong[],
  stillCurrent: () => boolean,
): void => {
  current = () => (stillCurrent() ? songs : []);
};

export const releaseCandidates = (session: Pick<MagicSession, "tasteMembers">) =>
  session.tasteMembers === undefined ? current() : [];
