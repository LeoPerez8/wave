/**
 * The genre sources the pilot may read, from the source review in
 * `docs/research/genre-sources.md` (#2083). Only `used` sources feed decisions;
 * the rest are listed so the report can name the gap.
 */

/** What a source's claim is about. */
export type SourceScope = "recording" | "albumEdition" | "artist" | "none";

/** The sources the review covers. */
export type GenreSourceId =
  | "library-label"
  | "file-tags"
  | "deezer"
  | "musicbrainz-core"
  | "musicbrainz-tags"
  | "acoustic-or-co-listening";

export interface GenreSource {
  readonly id: GenreSourceId;
  /** The widest thing one claim can describe; a recording claim is the strongest. */
  readonly scope: SourceScope;
  /** Claims with the same origin count once, however many copies repeat them. */
  readonly origin: string;
  readonly version: string;
  /** The published terms the rights come from, if any. */
  readonly terms: string | null;
  /** The rights a claim is read under; each decision's evidence records it. */
  readonly rights: string;
  readonly pilot: "used" | "excluded";
  readonly reason: string;
}

export const GENRE_SOURCES: readonly GenreSource[] = [
  {
    id: "library-label",
    scope: "albumEdition",
    origin: "deezer-album",
    version: "sync snapshot 2026-12-11",
    terms: "https://developers.deezer.com/termsofuse",
    rights:
      "Deezer's API Terms of Use, those of its origin: unclear for a shared catalogue. Read locally under the sample's authorization.",
    pilot: "used",
    reason:
      "The one exception to unclear rights: used only as the local baseline (kept, never published) and as provisional-at-most evidence inside this private run, never to confirm a genre or for a shared catalogue.",
  },
  {
    id: "file-tags",
    scope: "albumEdition",
    origin: "unknown",
    version: "file on disk",
    terms: null,
    rights: "The listener's own files: not read by the pilot.",
    pilot: "excluded",
    reason: "Files are not in the sample; only the synced first value is (library-label).",
  },
  {
    id: "deezer",
    scope: "albumEdition",
    origin: "deezer-album",
    version: "live API, unversioned",
    terms: "https://developers.deezer.com/termsofuse",
    rights: "Deezer API Terms of Use: no separate database, non-commercial use only.",
    pilot: "excluded",
    reason: "Offline run, and the terms forbid building a database from its content.",
  },
  {
    id: "musicbrainz-core",
    scope: "recording",
    origin: "musicbrainz",
    version: "none taken",
    terms: "https://musicbrainz.org/doc/About/Data_License",
    rights: "CC0.",
    pilot: "excluded",
    reason: "CC0 and cleared for identity, but no MBID or ISRC in the sample. Gives no genre.",
  },
  {
    id: "musicbrainz-tags",
    scope: "recording",
    origin: "musicbrainz-folksonomy",
    version: "none taken",
    terms: "https://musicbrainz.org/doc/About/Data_License",
    rights: "CC BY-NC-SA 3.0: unclear for commercial use.",
    pilot: "excluded",
    reason: "Supplementary data under CC BY-NC-SA; commercial use unclear. Not in the sample.",
  },
  {
    id: "acoustic-or-co-listening",
    scope: "none",
    origin: "n/a",
    version: "n/a",
    terms: null,
    rights: "Not reviewed: no genre to read.",
    pilot: "excluded",
    reason: "Resemblance and co-listening cannot confirm a genre on their own. Not in the sample.",
  },
];

/** The source whose labels the fill step reads as evidence. */
export const LABEL_SOURCE: GenreSourceId = "library-label";

/** The ids of the sources the pilot reads. */
export const PILOT_SOURCES: readonly GenreSourceId[] = GENRE_SOURCES.filter(
  (source) => source.pilot === "used",
).map((source) => source.id);
