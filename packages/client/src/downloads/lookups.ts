/**
 * Fix Song's online lookups, shared by the phone and desktop: a
 * song's lyrics on LRCLIB (synced preferred) and, on Deezer, its album's genre and year, its
 * track number and whether it's explicit, from the same recording as Core's matcher tells it
 * (`pickDeezerRecording`). Only the title, artist, album and
 * length are sent. Each service settles on its own (Core's `settledTags`).
 */
import {
  LRCLIB_HEADERS,
  deezerAlbum,
  deezerAlbumTracks,
  deezerAlbumTracksUrl,
  deezerAlbumUrl,
  deezerFollowUps,
  deezerTags,
  deezerTrackCandidates,
  deezerTrackSearchUrl,
  fixLookups,
  healthSearch,
  healthRecording,
  healthGenreRecording,
  healthCreditCandidate,
  healthCreditConfirmed,
  healthAlbumMatch,
  songLacks,
  withGenreDecided,
  sourceGenreLabels,
  lrclibCandidates,
  lrclibSearchUrl,
  pickDeezerRecording,
  pickDeezerVideoAlbum,
  pickFoundLyrics,
  settledTags,
  type DeezerAlbum,
  type DeezerAlbumTrack,
  type DeezerTags,
  type FoundTags,
  type FoundLyrics,
  type IndexedTags,
  type SongLookup,
  type TagLookup,
} from "@wave/core";

/** A lookup (every request it makes) that takes longer than this has failed. */
const LOOKUP_TIMEOUT_MS = 30_000;

/** An HTTP failure keeps its status and URL for the phone's existing lookup log. */
class HttpStatusError extends Error {
  readonly status: number;
  constructor(status: number, url: string) {
    super(`HTTP ${status} for ${url}`);
    this.name = "HttpStatusError";
    this.status = status;
  }
}

/** A song with nothing yet (a download being tagged): everything is looked up. */
const HAS_NOTHING: IndexedTags = {
  hasLyrics: false,
  genre: null,
  trackNumber: null,
  year: null,
  explicit: "unknown",
};

type Search = "health" | "fallback";

export interface Lookups {
  readonly findLyrics: (
    song: SongLookup,
    signal: AbortSignal,
    search?: Search,
  ) => Promise<FoundLyrics | null>;
  readonly findDeezerTags: (
    song: SongLookup,
    has: IndexedTags,
    signal: AbortSignal,
    search?: Search | "album",
  ) => Promise<DeezerTags | null>;
  /**
   * What [song] lacks, given what it [has]: null when no service asked answered (or none had to
   * be asked and nothing was found). Never rejects.
   */
  readonly lookUp: (song: SongLookup, has?: IndexedTags) => Promise<FoundTags | null>;
}

export const createLookups = (
  fetch: typeof globalThis.fetch = globalThis.fetch,
  tracklistFailed: (cause: unknown) => void = () => {},
): Lookups => {
  const albums = new Map<number, DeezerAlbum>();
  const tracklists = new Map<number, readonly DeezerAlbumTrack[]>();
  const getJson = async (url: string, signal: AbortSignal, headers?: Record<string, string>) => {
    const response = await fetch(url, { signal, ...(headers === undefined ? {} : { headers }) });
    if (!response.ok) throw new HttpStatusError(response.status, url);
    return (await response.json()) as unknown;
  };
  const findAlbum = async (albumId: number, signal: AbortSignal) => {
    const known = albums.get(albumId);
    if (known !== undefined) return known;
    const album = deezerAlbum(await getJson(deezerAlbumUrl(albumId), signal));
    if (album === null) throw new Error("Deezer didn't answer with an album");
    albums.set(albumId, album);
    return album;
  };
  const findTracklist = async (albumId: number, signal: AbortSignal) => {
    const known = tracklists.get(albumId);
    if (known !== undefined) return known;
    try {
      const tracklist = deezerAlbumTracks(await getJson(deezerAlbumTracksUrl(albumId), signal));
      if (tracklist !== null) tracklists.set(albumId, tracklist);
      return tracklist;
    } catch (cause) {
      if (signal.aborted) throw cause;
      tracklistFailed(cause);
      // The genre and year still count.
      return null;
    }
  };
  const findDeezerTags = async (
    song: SongLookup,
    has: IndexedTags,
    signal: AbortSignal,
    search?: Search | "album",
  ): Promise<DeezerTags | null> => {
    const albumForTags = async (id: number) => {
      const album = await findAlbum(id, signal);
      if (!search) return album;
      const { genres } = sourceGenreLabels(album.genres);
      return { ...album, genres, genre: genres[0] ?? null };
    };
    const query = search === "fallback" || search === "album" ? healthSearch(song) : song;
    const terms =
      search === "album" ? { ...query, artist: query.artist + " " + song.album } : query;
    const tracks = deezerTrackCandidates(
      await getJson(
        deezerTrackSearchUrl(terms, search === "fallback" || search === "album"),
        signal,
      ),
    );
    if (tracks === null) throw new Error("Deezer didn't answer with search results");
    // A music video downloaded as a song takes the album of the track it's the video of.
    // Without a video album the next run uses the ordinary recording matcher. Use the
    // same response now. Only the video matcher can supply a replacement album.
    const candidates = search
      ? tracks.filter(
          (track) =>
            healthRecording(song, track) && (search !== "album" || healthAlbumMatch(song, track)),
        )
      : tracks;
    const video =
      has.albumless === "video" && (!search || search === "health")
        ? pickDeezerVideoAlbum(song, candidates)
        : null;
    const match = video ?? pickDeezerRecording(song, candidates);
    if (search === "fallback" && !match && songLacks(has).genre) {
      let variant = tracks.find((track) => healthGenreRecording(song, track));
      if (!variant) {
        const lead = healthCreditCandidate(song, tracks);
        if (!lead) return null;
        const detail = await getJson("https://api.deezer.com/track/" + lead.trackId, signal);
        if (!healthCreditConfirmed(song, lead, detail)) return null;
        variant = lead;
      }
      const album = await albumForTags(variant.albumId);
      return album.genre
        ? {
            genre: album.genre,
            genres: album.genres,
            year: null,
            trackNumber: null,
            discNumber: null,
            explicit: "unknown",
          }
        : null;
    }
    if (match === null) return null;
    const next = deezerFollowUps(has, match);
    const album = next.album ? await albumForTags(match.albumId) : null;
    const tracklist = next.tracklist ? await findTracklist(match.albumId, signal) : null;
    const tags = deezerTags(match, album, tracklist);
    if (search === "fallback" && songLacks(has).genre && !tags.genre) {
      const other = candidates.find((track) => track.albumId !== match.albumId);
      if (other) {
        const alternate = await albumForTags(other.albumId).catch((cause: unknown) => {
          if (signal.aborted) throw cause;
          return null;
        });
        if (alternate?.genre) return { ...tags, genre: alternate.genre, genres: alternate.genres };
      }
    }
    return tags;
  };
  const findLyrics = async (song: SongLookup, signal: AbortSignal, search?: Search) => {
    const query = search === "fallback" ? healthSearch(song) : song;
    const candidates = lrclibCandidates(
      await getJson(
        lrclibSearchUrl(
          query,
          search === "fallback" && query.title === song.title && query.artist === song.artist,
        ),
        signal,
        LRCLIB_HEADERS,
      ),
    );
    if (candidates === null) throw new Error("LRCLIB didn't answer with search results");
    return pickFoundLyrics(song, candidates, search !== undefined);
  };
  const settle = async <A>(find: (signal: AbortSignal) => Promise<A>): Promise<TagLookup<A>> => {
    try {
      return { ok: true, value: await find(AbortSignal.timeout(LOOKUP_TIMEOUT_MS)) };
    } catch {
      return { ok: false };
    }
  };
  return {
    findLyrics,
    findDeezerTags,
    lookUp: async (song, given = HAS_NOTHING) => {
      const has = withGenreDecided(given);
      const ask = fixLookups(has);
      const [lyrics, deezer] = await Promise.all([
        ask.lyrics ? settle((signal) => findLyrics(song, signal)) : null,
        ask.deezer ? settle((signal) => findDeezerTags(song, has, signal)) : null,
      ]);
      return settledTags(lyrics, deezer);
    },
  };
};
