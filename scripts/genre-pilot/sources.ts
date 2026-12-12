/**
 * The genre sources the pilot may read, from the source review in
 * `docs/research/genre-sources.md` (#2083). Only `used` sources feed decisions;
 * the rest are listed so the report can name the gap.
 */

/** What a source's claim is about. */
export type SourceScope = "recording" | "albumEdition" | "artist" | "none";

export interface GenreSource {
  readonly id: string;
  /** The widest thing one claim can describe; a recording claim is the strongest. */
  readonly scope: SourceScope;
  /** Claims with the same origin count once, however many copies repeat them. */
  readonly origin: string;
  readonly version: string;
  readonly terms: string | null;
  readonly pilot: "used" | "excluded";
  readonly reason: string;
}

export const GENRE_SOURCES: readonly GenreSource[] = [
  {
    id: "library-label",
    scope: "albumEdition",
    origin: "deezer-album",
    version: "sync snapshot 2026-12-11",
    terms: null,
    pilot: "used",
    reason:
      "Baseline, never overwritten. Mostly Deezer album genres written at download or by Fix Song, so at most provisional for another recording.",
  },
  {
    id: "file-tags",
    scope: "albumEdition",
    origin: "unknown",
    version: "file on disk",
    terms: null,
    pilot: "excluded",
    reason: "Files are not in the sample; only the synced first value is (library-label).",
  },
  {
    id: "deezer",
    scope: "albumEdition",
    origin: "deezer-album",
    version: "live API, unversioned",
    terms: "https://developers.deezer.com/termsofuse",
    pilot: "excluded",
    reason: "Offline run, and the terms forbid building a database from its content.",
  },
  {
    id: "musicbrainz-core",
    scope: "recording",
    origin: "musicbrainz",
    version: "none taken",
    terms: "https://musicbrainz.org/doc/About/Data_License",
    pilot: "excluded",
    reason: "CC0 and cleared for identity, but no MBID or ISRC in the sample. Gives no genre.",
  },
  {
    id: "musicbrainz-tags",
    scope: "recording",
    origin: "musicbrainz-folksonomy",
    version: "none taken",
    terms: "https://musicbrainz.org/doc/About/Data_License",
    pilot: "excluded",
    reason: "Supplementary data under CC BY-NC-SA; commercial use unclear. Not in the sample.",
  },
  {
    id: "acoustic-or-co-listening",
    scope: "none",
    origin: "n/a",
    version: "n/a",
    terms: null,
    pilot: "excluded",
    reason: "Resemblance and co-listening cannot confirm a genre on their own. Not in the sample.",
  },
];

/** The ids of the sources the pilot reads. */
export const PILOT_SOURCES: readonly string[] = GENRE_SOURCES.filter(
  (source) => source.pilot === "used",
).map((source) => source.id);
