import { isExplicit, type ExplicitFlag } from "./explicit.ts";

export interface PartyLibraryTrack {
  readonly id: number;
  readonly path: string | null;
  readonly hidden: boolean;
  readonly explicit: ExplicitFlag;
  readonly title: string;
  readonly artist: string;
  readonly album: string;
  readonly durationMs: number;
}

export interface PartyCatalogueSong {
  readonly id: string;
  readonly title: string;
  readonly credit: string;
  readonly album: string;
  readonly durationMs: number;
}

/** Built once per party. The host supplies fresh opaque ids and serves only songs. */
export const partyCatalogue = (
  tracks: readonly PartyLibraryTrack[],
  blockExplicit: boolean,
  nextId: () => string,
): {
  readonly songs: readonly PartyCatalogueSong[];
  readonly sourceFor: (id: string) => number | undefined;
} => {
  const songs: PartyCatalogueSong[] = [];
  const sources = new Map<string, number>();
  for (const track of tracks) {
    if (!track.path || track.hidden || (blockExplicit && isExplicit(track.explicit))) continue;
    const id = nextId();
    if (id === "" || sources.has(id)) throw new Error("Invalid party song id");
    sources.set(id, track.id);
    songs.push({
      id,
      title: track.title,
      credit: track.artist,
      album: track.album,
      durationMs: track.durationMs,
    });
  }
  return { songs, sourceFor: (id) => sources.get(id) };
};
