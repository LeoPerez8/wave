import { type YtSong, ytSongArtist } from "./ytMusic.ts";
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

/** Recent search results share opaque ids across browsers so a second guest can vote.
 * Keep the same 4,000 most recently offered tracks as the phone's stream resolver. */
export const partyStreams = () => {
  const tokens = new Map<string, string>();
  const sources = new Map<string, YtSong>();
  return {
    offer(
      songs: readonly YtSong[],
      blockExplicit: boolean,
      fresh: readonly string[],
    ): PartyCatalogueSong[] {
      const page = new Map<string, PartyCatalogueSong>();
      for (const [index, song] of songs.entries()) {
        if (blockExplicit && isExplicit(song.explicit)) continue;
        const prior = tokens.get(song.videoId);
        const id = prior ?? fresh[index];
        if (!id || (!prior && sources.has(id))) throw new Error("Invalid party stream id");
        tokens.delete(song.videoId);
        tokens.set(song.videoId, id);
        sources.set(id, song);
        if (tokens.size > 4000) {
          const oldest = tokens.keys().next().value!;
          sources.delete(tokens.get(oldest)!);
          tokens.delete(oldest);
        }
        page.set(id, {
          id,
          title: song.title,
          credit: ytSongArtist(song),
          album: song.album ?? "",
          durationMs: song.durationMs ?? 0,
        });
      }
      return [...page.values()];
    },
    sourceFor: (token: string) => sources.get(token),
    tokenFor: (videoId: string) => tokens.get(videoId),
    clear: () => {
      tokens.clear();
      sources.clear();
    },
  };
};
