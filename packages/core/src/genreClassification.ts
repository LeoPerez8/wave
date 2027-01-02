/**
 * A recording's genre classification on a device (spec #2100, ticket #2104): the pure parts.
 * Each source's answer is cached per recording with the version of the source it came from;
 * the classification decides from every cached answer (`decideGenre`), so a later pass asks only
 * the sources whose answer is missing or older, and a change of rules decides again offline.
 *
 * A source is one module that turns a recording into an answer (the network part, outside Core)
 * and here, its answer into claims (`genreClaimsOf`). Adding a source adds a case to
 * `GenreSourceAnswer` and to `genreClaimsOf`; nothing else changes shape.
 */

import { artistSupportsGenre } from "./artistGenreSupport.ts";
import { appleGenreClaims, appleSplitClaim, type AppleGenreFinding } from "./appleGenreSearch.ts";
import { isBroadGenre, isSameGenreLabel } from "./broadGenres.ts";
import { splitCredit } from "./credits.ts";
import {
  GENRE_EVIDENCE_RULES,
  decideGenre,
  firstPreciseGenre,
  type GenreClaim,
  type GenreDecision,
  type PreciseGenre,
} from "./genreEvidence.ts";
import {
  artistLabelsOf,
  artistLeansToBrazilianFunk,
  derivedGenreClaims,
  guardedArtistClaim,
  librarySongsClaim,
  mcFunkClaim,
  type KnownSong,
} from "./genreHintClaims.ts";
import { BRAZILIAN_FUNK_FAMILY, NOISE_FAMILY, genreFamily, isAmbiguousFunk } from "./genreMixes.ts";
import { sourceGenreLabels, type BrazilianFunkSignals } from "./genreSourceNames.ts";
import { deezerAlbumGenreClaim } from "./lyricsAndGenre.ts";
import { isNoiseRecording } from "./noiseRecordings.ts";
import { recordingKeyOf, type RecordingMatchSide } from "./recordingMatch.ts";
import {
  genreArtistKey,
  provenArtistIds,
  supportedStyles,
  wikidataGenreLabels,
  wikidataStatedGenres,
  type CatalogueArtist,
  type MatchedArtist,
  type ProvenArtist,
  type WikidataArtistGenres,
} from "./wikidataGenres.ts";

/** A recording as its classification sees it: what Core's matcher compares. */
export type GenreRecording = RecordingMatchSide;

/**
 * The version of the classification's rules: the evidence rules and how source names are read.
 * A stored classification of another version is decided again from its cached answers.
 */
export const GENRE_CLASSIFICATION_RULES = `${GENRE_EVIDENCE_RULES}.11`;

/** What Deezer said about a recording (`deezer` source). */
export interface DeezerGenreFinding {
  /** The matched track's album; null when no track is the recording (Core's matcher). */
  readonly albumId: number | null;
  /** Every genre of that album, as Deezer names them. */
  readonly albumGenres: readonly string[];
  /**
   * The genres of each of the first credited artist's albums, as Deezer names them, read when
   * the album gave none; empty otherwise.
   */
  readonly artistAlbumGenres: readonly (readonly string[])[];
  /**
   * The titles of that artist's top songs on Deezer, read with their albums, for the homonym
   * guard (`genreHintClaims.ts`); absent from an answer older than `deezer/2`, which can't tell.
   */
  readonly artistTitles?: readonly string[] | undefined;
  /**
   * The recording's lead artist on Deezer, proven by the matched track (`catalogueArtistOf`); null
   * when no track matched or it credits someone else, absent from an answer older than `deezer/3`.
   */
  readonly artist?: MatchedArtist | null | undefined;
}

/** What Apple said about a recording's first credited artist (`apple-artist` source). */
export interface AppleArtistGenreFinding {
  /** The Apple artist of that name; null when none (or the credit is an uploader's). */
  readonly artistId: number | null;
  /** The artist's primary genre, as Apple names it; null without one. */
  readonly genre: string | null;
  /** The titles of the artist's songs on Apple, for the homonym guard. */
  readonly titles: readonly string[];
}

/** One source's cached answer for one recording, with the source version it came from. */
export type GenreSourceAnswer =
  | {
      readonly source: "deezer";
      readonly version: string;
      /** When it was asked (ms). */
      readonly checkedAt: number;
      readonly finding: DeezerGenreFinding;
    }
  | {
      readonly source: "apple";
      readonly version: string;
      /** When it was asked (ms). */
      readonly checkedAt: number;
      readonly finding: AppleGenreFinding;
    }
  | {
      readonly source: "apple-artist";
      readonly version: string;
      readonly checkedAt: number;
      readonly finding: AppleArtistGenreFinding;
    }
  | {
      /** About the recording's artist: one answer serves all their songs (`genreArtistStep`). */
      readonly source: "wikidata";
      readonly version: string;
      readonly checkedAt: number;
      readonly finding: WikidataArtistGenres;
    };

/** A source as the classification asks it: its name and the version of what it answers. */
export interface GenreSourceVersion {
  readonly source: GenreSourceAnswer["source"];
  readonly version: string;
  /**
   * The source answers about an artist by a catalogue id (`genreArtistIds`): its answer is kept
   * per artist, and it isn't asked for a recording without one.
   */
  readonly artist?: boolean | undefined;
  /** The source only tells who the artist is: its genres are left out (`withoutGenres`). */
  readonly identityOnly?: boolean | undefined;
}

/** [source] asked only for who the artist is, at a version of its own. */
export const withoutGenres = (source: GenreSourceVersion): GenreSourceVersion => ({
  ...source,
  identityOnly: true,
});

/** The Deezer source's current version: bump it when what it asks or keeps changes. */
export const DEEZER_GENRE_SOURCE: GenreSourceVersion = { source: "deezer", version: "deezer/3" };

/** Apple's artist genre (ticket #2108): a provisional hint about the recording's artist. */
export const APPLE_ARTIST_GENRE_SOURCE: GenreSourceVersion = {
  source: "apple-artist",
  version: "apple-artist/1",
};

/** The Apple source's current version (iTunes Search API, BR storefront). */
export const APPLE_GENRE_SOURCE: GenreSourceVersion = { source: "apple", version: "apple/3" };

/** Wikidata (ticket #2809): the genre stated on the song, and the artist's genres as a hint. */
export const WIKIDATA_GENRE_SOURCE: GenreSourceVersion = {
  source: "wikidata",
  version: "wikidata/1",
  artist: true,
};

/**
 * The sources the classification asks, in the order it asks them: Deezer first, for the artist's
 * id. Which answer counts more is another order (`claimsInOrder`).
 */
export const GENRE_SOURCES: readonly GenreSourceVersion[] = [
  DEEZER_GENRE_SOURCE,
  WIKIDATA_GENRE_SOURCE,
  APPLE_GENRE_SOURCE,
  APPLE_ARTIST_GENRE_SOURCE,
];

/**
 * The version a stored classification is current at: the rules and every source's version. A
 * classification of another one is decided again from its cached answers (`classifyGenre`).
 */
export const genreClassificationVersion = (
  sources: readonly GenreSourceVersion[] = GENRE_SOURCES,
): string =>
  [
    GENRE_CLASSIFICATION_RULES,
    ...sources.map(({ version, identityOnly }) => (identityOnly ? `${version}/id` : version)),
  ].join(" ");

const DEEZER_RIGHTS = "Deezer API Terms of Use, read on the listener's own device.";
const APPLE_RIGHTS = "iTunes Search API terms, read on the listener's own device.";

const WIKIDATA_RIGHTS = "Wikidata, CC0.";

/** An artist's genre takes at least this share of their albums; rarer ones are dropped. */
const ARTIST_SHARE = 0.5;

/** The credited artists of [recording], for the Brazilian funk signals. */
const artistsOf = (recording: GenreRecording): string[] => splitCredit(recording.credit);

/**
 * The genres most of an artist's albums carry ([albums], each a list of labels): those on at
 * least half of the albums with any, each once, in the order met.
 */
const artistGenres = (albums: readonly (readonly string[])[]): string[] => {
  const tagged = albums.filter((genres) => genres.length > 0);
  const counts = new Map<string, { label: string; albums: number }>();
  for (const genres of tagged)
    for (const label of new Set(genres)) {
      const key = label.toLowerCase();
      const entry = counts.get(key) ?? { label, albums: 0 };
      entry.albums += 1;
      counts.set(key, entry);
    }
  return [...counts.values()]
    .filter((entry) => entry.albums >= tagged.length * ARTIST_SHARE)
    .map((entry) => entry.label);
};

/** The genre names [answer] gives about the recording itself (not its artist). */
const recordingNamesOf = (
  answer: GenreSourceAnswer,
  recording: GenreRecording,
): readonly string[] => {
  switch (answer.source) {
    case "deezer":
      return answer.finding.albumId === null ? [] : answer.finding.albumGenres;
    case "apple":
      return answer.finding.genreNames;
    case "apple-artist":
      return [];
    case "wikidata":
      return wikidataStatedGenres(answer.finding.songs, recording);
  }
};

/** Whether [names] name Brazilian funk outright ("Baile Funk", "Funk Carioca"). */
const namesBrazilianFunk = (names: readonly string[]): boolean =>
  names.some((name) => genreFamily(name)?.key === BRAZILIAN_FUNK_FAMILY.key);

/**
 * The Brazilian funk signals (`BrazilianFunkSignals`) for [recording]: its credits, and the name
 * the catalogues' matches ([answers]) give its artist ("Menor do Chapa" is Apple's "Mc Menor do
 * Chapa"), its artist's lean in the Library, and whether an answer of [others] names Brazilian funk.
 */
const funkSignalsOf = (
  recording: GenreRecording,
  library: readonly KnownSong[],
  others: readonly GenreSourceAnswer[],
  answers: readonly GenreSourceAnswer[] = others,
): BrazilianFunkSignals => ({
  artists: [
    ...artistsOf(recording),
    ...answers.flatMap((answer) =>
      answer.source === "deezer" || answer.source === "apple"
        ? (answer.finding.artist?.name ?? [])
        : [],
    ),
  ],
  artistLean: artistLeansToBrazilianFunk(recording, library),
  otherSource: others.some((other) => namesBrazilianFunk(recordingNamesOf(other, recording))),
});

const deezerClaims = (
  finding: DeezerGenreFinding,
  version: string,
  recording: GenreRecording,
  library: readonly KnownSong[],
  signals: BrazilianFunkSignals,
): readonly GenreClaim[] => {
  const claims: GenreClaim[] = [];
  if (finding.albumId !== null) {
    const album = sourceGenreLabels(finding.albumGenres, signals);
    const claim = deezerAlbumGenreClaim(finding.albumId, album, version);
    if (claim !== null) claims.push(claim);
    if (album.hints.length > 0)
      claims.push({
        source: "deezer",
        origin: "deezer-album",
        version,
        rights: DEEZER_RIGHTS,
        scope: "albumEdition",
        edition: null,
        genres: album.hints,
      });
  }
  const artist = artistGenres(
    finding.artistAlbumGenres.map((names) => {
      const labels = sourceGenreLabels(names, signals);
      return artistLabelsOf(labels.genres.length > 0 ? labels.genres : labels.hints);
    }),
  );
  const [credited] = artistsOf(recording);
  const artistClaim = guardedArtistClaim(
    { source: "deezer", origin: "deezer-artist", version, rights: DEEZER_RIGHTS, genres: artist },
    credited ?? recording.credit,
    finding.artistTitles,
    recording,
    library,
  );
  if (artistClaim !== null) claims.push(artistClaim);
  return claims;
};

const appleArtistClaims = (
  finding: AppleArtistGenreFinding,
  version: string,
  recording: GenreRecording,
  library: readonly KnownSong[],
  signals: BrazilianFunkSignals,
): readonly GenreClaim[] => {
  if (finding.genre === null) return [];
  const labels = sourceGenreLabels([finding.genre], signals);
  const [credited] = artistsOf(recording);
  const claim = guardedArtistClaim(
    {
      source: "apple-artist",
      origin: "apple-artist",
      version,
      rights: APPLE_RIGHTS,
      genres: artistLabelsOf(labels.genres.length > 0 ? labels.genres : labels.hints),
    },
    credited ?? recording.credit,
    finding.titles,
    recording,
    library,
  );
  return claim === null ? [] : [claim];
};

/** What the ranking of an artist's styles reads (`supportedStyles`). */
type StyleSupport = Pick<GenreClassificationInput, "lastFm" | "fileTag">;

const wikidataClaims = (
  finding: WikidataArtistGenres,
  version: string,
  recording: GenreRecording,
  library: readonly KnownSong[],
  signals: BrazilianFunkSignals,
  support: StyleSupport,
): readonly GenreClaim[] => {
  const base = { source: "wikidata", version, rights: WIKIDATA_RIGHTS } as const;
  const stated = sourceGenreLabels(
    wikidataGenreLabels(wikidataStatedGenres(finding.songs, recording)),
    signals,
  );
  const styles = sourceGenreLabels(wikidataGenreLabels(finding.genres), signals);
  // The artist's id is proven by a match, so no catalogue titles are needed to tell a homonym.
  const style = guardedArtistClaim(
    {
      ...base,
      origin: "wikidata-artist",
      genres: supportedStyles(
        styles.genres.length > 0 ? styles.genres : styles.hints,
        support.lastFm?.others ?? [],
        support.fileTag ?? [],
      ),
    },
    recording.credit,
    null,
    recording,
    library,
  );
  const song = { ...base, origin: "wikidata-song", scope: "recording" } as const;
  return [
    ...(stated.genres.length > 0 ? [{ ...song, reliable: true, genres: stated.genres }] : []),
    ...(stated.hints.length > 0 ? [{ ...song, genres: stated.hints }] : []),
    ...(style === null ? [] : [style]),
  ];
};

/**
 * The claims [answer] makes about [recording]'s genres, its names read as Wave's labels
 * (`sourceGenreLabels`). Deezer: every genre of the matched album edition (a provisional hint
 * when only a funk name with one signal gives one), and, when the album gave none, the genres
 * most of the artist's albums carry, about the artist. Apple: a strict match's primary genre,
 * a reliable recording claim (`appleGenreClaims`). Apple's artist: its primary genre, about the
 * artist, asked only while nothing confirms the recording. Wikidata: the genre stated on the song
 * itself, a reliable recording claim, and the artist's genres that have [support]
 * (`supportedStyles`), about the artist. An artist claim is dropped for an
 * uploader's credit or a homonym, judged against the listener's songs in [library]
 * (`genreHintClaims.ts`), which also say whether the artist leans to Brazilian funk; the
 * recording's answers from [others] (other sources) say whether another source names it.
 */
export const genreClaimsOf = (
  answer: GenreSourceAnswer,
  recording: GenreRecording,
  library: readonly KnownSong[] = [],
  others: readonly GenreSourceAnswer[] = [],
  support: StyleSupport = {},
): readonly GenreClaim[] => {
  const signals = funkSignalsOf(recording, library, others, [answer, ...others]);
  switch (answer.source) {
    case "deezer":
      return deezerClaims(answer.finding, answer.version, recording, library, signals);
    case "apple":
      return appleGenreClaims(answer.finding.genreNames, signals, answer.version);
    case "apple-artist":
      return appleArtistClaims(answer.finding, answer.version, recording, library, signals);
    case "wikidata":
      return wikidataClaims(answer.finding, answer.version, recording, library, signals, support);
  }
};

/** Everything a device knows about one recording's genre. */
export interface GenreClassificationInput {
  readonly recording: GenreRecording;
  /** The genre the listener picked by hand. */
  readonly manualPrimary?: string | null | undefined;
  /** The values of the file's genre tag (a Library copy's own genre). */
  readonly fileTag?: readonly string[] | null | undefined;
  /** Each source's cached answer. */
  readonly answers: readonly GenreSourceAnswer[];
  /**
   * The listener's songs by the recording's credited artists and, for a derived work, by the
   * artists its title names (`genreLibraryArtists`), with the genres the Library files them under.
   */
  readonly library?: readonly KnownSong[] | undefined;
  /** What the Last.fm 2020 index has; absent when it wasn't read. */
  readonly lastFm?: LastFmSong | null | undefined;
  /** A catalogue id proves who the artist is (`genreArtistIds`). */
  readonly artistKnown?: boolean | undefined;
  /** The artist an `artist` source is still to be asked about (`genreArtistStep`). */
  readonly askArtist?: CatalogueArtist | null | undefined;
}

/** The last year the Last.fm index covers: it gives no label to a song known to be later. */
export const LAST_FM_YEAR = 2020;

/** What the Last.fm 2020 index has about a recording. */
export interface LastFmSong {
  /** The label of that exact song; null without one, or for a song after `LAST_FM_YEAR`. */
  readonly label: string | null;
  /** The label of each of the artist's other songs. */
  readonly others: readonly string[];
  /** The song is known to be from the years the index covers: only then may its label be offered. */
  readonly dated?: boolean;
}

/**
 * The ids to ask an `artist` source about [recording]'s artist by, in order: the ones its own
 * Deezer and Apple answers ([answers]) proved, else the ones the listener's other songs by that
 * artist proved ([others]). None from a name alone, nor when [others] hold two homonyms.
 */
export const genreArtistIds = (
  recording: GenreRecording,
  answers: readonly GenreSourceAnswer[],
  others: readonly ProvenArtist[] = [],
): CatalogueArtist[] =>
  provenArtistIds(
    recording,
    answers.flatMap((answer): ProvenArtist[] => {
      if (answer.source !== "deezer" && answer.source !== "apple") return [];
      const { artist } = answer.finding;
      return artist == null ? [] : [{ ...artist, catalogue: answer.source }];
    }),
    others,
  );

/**
 * What an `artist` [source] says by the first of [ids] it knows somebody by, and the id to ask it
 * next: one without an answer ([answerOf]) at its version, while the ones before found nobody.
 */
export const genreArtistStep = (
  ids: readonly CatalogueArtist[],
  source: GenreSourceVersion,
  answerOf: (artist: CatalogueArtist) => GenreSourceAnswer | null,
): { readonly answer: GenreSourceAnswer | null; readonly ask: CatalogueArtist | null } => {
  for (const id of ids) {
    const answer = answerOf(id);
    if (answer === null || answer.version !== source.version) return { answer, ask: id };
    if (answer.source === "wikidata" && answer.finding.known) return { answer, ask: null };
  }
  return { answer: null, ask: null };
};

/** What to do for one recording: its decision now, and the sources still to ask. */
export interface GenreClassificationStep {
  readonly decision: GenreDecision;
  /**
   * The one genre the song has beside its own (a broad tag, or a broad confirmed genre), or the
   * probable one of a song without any. Kept apart from the song's genre, on this device only.
   */
  readonly beside: PreciseGenre | null;
  /** [beside] is the confirmed genre of a song whose file tag is a refused Last.fm label. */
  readonly replacesTag: boolean;
  /**
   * What Library Health offers in the place of the song's tag: [beside] when it [replacesTag], else
   * the Last.fm label that fits the artist when the song has another tag. Null for none.
   */
  readonly offer: string | null;
  /**
   * The song's Last.fm label still waits for the artist's genres on Wikidata. A song with a precise
   * tag doesn't ask for them: another song of the artist's does.
   */
  readonly unsettled: boolean;
  /** The sources to ask next, in order; none once no answer could change more. */
  readonly ask: readonly GenreSourceVersion[];
}

/** Sleep noise, confirmed by the names alone: a fill on this device, as a catalogue's is. */
const NOISE_DECISION: GenreDecision = {
  outcome: "confirmed",
  genres: [NOISE_FAMILY.name],
  evidence: [
    { source: "names", origin: "names", version: null, rights: "listener", scope: "recording" },
  ],
  reason: "noise",
  local: false,
};

const LAST_FM_RIGHTS = "Last.fm 2020 dataset, shipped with Wave.";

/** The artist's genres on Wikidata, as Wave's labels. */
const artistLabels = (answers: readonly GenreSourceAnswer[]): string[] =>
  answers.flatMap((answer) =>
    answer.source === "wikidata" ? wikidataGenreLabels(answer.finding.genres) : [],
  );

/** Whether [source] could still tell who the artist of [input]'s recording is, or its genre. */
const couldTell = (input: GenreClassificationInput, source: GenreSourceVersion): boolean => {
  const answer = input.answers.find((it) => it.source === source.source);
  return answer === undefined || (answer.version !== source.version && !input.artistKnown);
};

/**
 * What is left to ask to know the artist's genres on Wikidata: them, or first the catalogues whose
 * match tells who the artist is. None once they are known, or nobody there is the artist.
 */
const artistGenresToAsk = (
  input: GenreClassificationInput,
  sources: readonly GenreSourceVersion[],
): readonly GenreSourceVersion[] => {
  const genres = sources.filter((source) => source.artist === true);
  if (genres.length === 0 || genreArtistKey(input.recording) === null) return [];
  if (input.askArtist != null) return genres;
  if (input.artistKnown || input.answers.some((answer) => answer.source === "wikidata")) return [];
  return sources.filter(
    (source) =>
      (source.source === "deezer" || source.source === "apple") && couldTell(input, source),
  );
};

/** The label the Last.fm index gives a song. */
interface LastFmLabel {
  readonly label: string;
  /** The artist's songs or genres support it: a tag that equals it is the listener's. */
  readonly supported: boolean;
  /**
   * It is the song's genre: it fits the artist's genres on Wikidata or, without any, is supported.
   * Listeners' labels on the artist's other songs can repeat one mistake.
   */
  readonly fits: boolean;
  /** What to ask before [fits] is certain (`artistGenresToAsk`); a broad label needs nothing. */
  readonly settling: readonly GenreSourceVersion[];
}

const lastFmLabel = (
  input: GenreClassificationInput,
  sources: readonly GenreSourceVersion[],
): LastFmLabel | null => {
  const { lastFm, answers } = input;
  if (lastFm?.label == null) return null;
  const { label, others } = lastFm;
  const known = artistLabels(answers);
  const supported = artistSupportsGenre(label, others, known);
  return {
    label,
    supported,
    fits: known.length === 0 ? supported : artistSupportsGenre(label, [], known),
    settling: isBroadGenre(label) ? [] : artistGenresToAsk(input, sources),
  };
};

/** The sources whose answers count first (after the Last.fm index); Deezer is the last. */
const CLAIM_ORDER = ["wikidata", "apple", "apple-artist", "deezer"] as const;

/**
 * Every claim about [input]'s recording, the strongest first: the ones that confirm (the Last.fm
 * label that fits the artist, only probable until their genres are known, the genre Wikidata states on the song, Apple's), the probable ones
 * about the recording itself (the known song a derived work names, a funk name's hint), then
 * those about its artist or album, in `CLAIM_ORDER`.
 */
const claimsInOrder = (
  input: GenreClassificationInput,
  sources: readonly GenreSourceVersion[],
): GenreClaim[] => {
  const { recording, answers, library = [] } = input;
  const label = lastFmLabel(input, sources);
  const lastFm: GenreClaim[] =
    label === null || !label.fits
      ? []
      : [
          {
            source: "last.fm",
            origin: "last.fm",
            version: String(LAST_FM_YEAR),
            rights: LAST_FM_RIGHTS,
            scope: "recording",
            reliable: label.settling.length === 0,
            genres: sourceGenreLabels([label.label], funkSignalsOf(recording, library, answers))
              .genres,
          },
        ];
  const given = CLAIM_ORDER.flatMap((name) => {
    if (sources.some((source) => source.source === name && source.identityOnly)) return [];
    const answer = answers.find((it) => it.source === name);
    if (answer === undefined) return [];
    const others = answers.filter((other) => other !== answer);
    return genreClaimsOf(answer, recording, library, others, input);
  });
  const rank = (claim: GenreClaim) => (claim.reliable ? 0 : claim.scope === "recording" ? 1 : 2);
  return [...lastFm, ...derivedGenreClaims(recording, library), ...given].sort(
    (a, b) => rank(a) - rank(b),
  );
};

/**
 * What tells [input]'s genre only when no source does, and never beside a tag: the listener's other
 * songs by the artist, Apple's best match when its matches disagree, and an MC's or DJ's credit.
 */
const lastClaims = ({
  recording,
  answers,
  library = [],
}: GenreClassificationInput): GenreClaim[] => {
  const signals = funkSignalsOf(recording, library, answers);
  const apple = answers.find((answer) => answer.source === "apple");
  const names = answers.flatMap((answer) =>
    answer.source === "apple-artist"
      ? (answer.finding.genre ?? [])
      : recordingNamesOf(answer, recording),
  );
  return [
    librarySongsClaim(recording, library, signals),
    apple === undefined ? null : appleSplitClaim(apple.finding.genreNames, signals, apple.version),
    mcFunkClaim(recording, names, signals.artistLean === true),
  ].filter((claim) => claim !== null);
};

/**
 * The confirmed genre to offer in place of [tag], a label Last.fm gave the song that doesn't fit
 * its artist: null when [catalogue] confirms none, or only the tag again or its broad family.
 */
const replacementOf = (tag: string, catalogue: GenreDecision): PreciseGenre | null => {
  const genre = catalogue.outcome === "confirmed" ? catalogue.genres[0] : undefined;
  if (genre === undefined || catalogue.genres.some((it) => isSameGenreLabel(it, tag))) return null;
  if (isBroadGenre(genre) && genreFamily(genre)?.key === genreFamily(tag)?.key) return null;
  return { genre, confirmed: true, origin: catalogue.evidence[0]!.origin };
};

/**
 * The Last.fm [label] to offer a song tagged [tag]: it differs from every value, is certain to fit
 * the artist, and isn't broad beside a precise one.
 */
const offeredLabel = (tag: readonly string[], label: LastFmLabel | null): string | null =>
  label === null ||
  !label.fits ||
  label.settling.length > 0 ||
  tag.some((it) => isSameGenreLabel(it, label.label)) ||
  (isBroadGenre(label.label) && !tag.every(isBroadGenre))
    ? null
    : label.label;

/**
 * The precise genre beside a song's broad [genres] that hold "Soul & Funk", the stores' name for
 * American and Brazilian funk alike: the first of [claims] that isn't another such name, else
 * Brazilian funk, probable, when the song's own signals say so.
 */
const besideSoulAndFunk = (
  { recording, library = [], answers }: GenreClassificationInput,
  genres: readonly string[],
  claims: readonly GenreClaim[],
): PreciseGenre | null => {
  const telling = claims.map((claim) => ({
    ...claim,
    genres: claim.genres.filter((genre) => !isAmbiguousFunk(genre)),
  }));
  const given = firstPreciseGenre(telling.filter((claim) => claim.genres.length > 0));
  if (given !== null) return given;
  const read = sourceGenreLabels(
    genres.filter(isAmbiguousFunk),
    funkSignalsOf(recording, library, answers),
  );
  return namesBrazilianFunk([...read.genres, ...read.hints])
    ? { genre: BRAZILIAN_FUNK_FAMILY.name, confirmed: false, origin: "names" }
    : null;
};

/**
 * [input]'s classification, and which of [sources] to ask next. It doesn't depend on which answer
 * came first: a specific Last.fm label is only probable until the artist's genres are known.
 *
 * The listener's choice and a file tag are the song's genre whatever the sources say. A precise
 * one asks nothing. Beside a broad one goes the first precise genre the claims give, confirmed or
 * probable. A tag that equals a Last.fm label the artist doesn't support isn't protected: the
 * genre another source confirms is offered in its place. Beside "Soul & Funk", "Funk" says nothing
 * new, and a sign of Brazilian funk makes that probable before any answer (`besideSoulAndFunk`).
 * Without a tag, sleep noise
 * (`isNoiseRecording`) is Noise and asks nothing; else the claims decide in order (`claimsInOrder`).
 */
export const classifyGenre = (
  input: GenreClassificationInput,
  sources: readonly GenreSourceVersion[] = GENRE_SOURCES,
): GenreClassificationStep => {
  const own = decideGenre({
    manualPrimary: input.manualPrimary,
    fileTag: input.fileTag,
    claims: [],
  });
  const lastFm = lastFmLabel(input, sources);
  const tagged = own.reason === "fileTag";
  const offer = tagged && input.lastFm?.dated === true ? offeredLabel(own.genres, lastFm) : null;
  const settling = lastFm?.settling ?? [];
  const done = (decision: GenreDecision): GenreClassificationStep => ({
    decision,
    beside: null,
    replacesTag: false,
    offer: decision === own ? offer : null,
    unsettled:
      tagged &&
      settling.length > 0 &&
      !own.genres.some((genre) => isSameGenreLabel(genre, lastFm!.label)),
    ask: [],
  });
  const refused =
    tagged &&
    own.genres.length === 1 &&
    lastFm?.supported === false &&
    isSameGenreLabel(own.genres[0]!, lastFm.label);
  if (own.local && !refused && (own.reason === "manualPrimary" || !own.genres.every(isBroadGenre)))
    return done(own);
  if (isNoiseRecording(input.recording, input.library ?? []))
    return { ...done(own.local ? own : NOISE_DECISION), offer: null, unsettled: false };

  let claims = claimsInOrder(input, sources);
  const sourced = own.local ? own : decideGenre({ claims });
  const catalogue = decideGenre({ claims: [...claims, ...lastClaims(input)] });
  const decision = own.local ? own : catalogue;
  // A confirmed broad genre supports the artist's styles as the song's own tag does.
  if (!own.local && catalogue.outcome === "confirmed")
    claims = claimsInOrder({ ...input, fileTag: catalogue.genres }, sources);

  const replacement =
    refused && settling.length === 0 ? replacementOf(own.genres[0]!, catalogue) : null;
  const broad = decision.genres.length > 0 && decision.genres.every(isBroadGenre);
  const beside = ((): PreciseGenre | null => {
    if (replacement !== null) return replacement;
    if (decision.outcome === "confirmed") {
      if (!broad) return null;
      return decision.genres.some(isAmbiguousFunk)
        ? besideSoulAndFunk(input, decision.genres, claims)
        : firstPreciseGenre(claims);
    }
    const genre = decision.outcome === "provisional" ? decision.genres[0] : undefined;
    return genre === undefined
      ? null
      : { genre, confirmed: false, origin: decision.evidence[0]!.origin };
  })();
  const hasPrecise = refused
    ? replacement !== null
    : decision.outcome === "confirmed" && (!broad || beside?.confirmed === true);
  const rest = hasPrecise ? [] : sourcesToAsk(input, sources, sourced, beside, refused);
  return {
    decision,
    beside,
    replacesTag: replacement !== null,
    offer: replacement?.genre ?? offer,
    unsettled: settling.length > 0,
    ask: [...settling, ...rest.filter((source) => !settling.includes(source))],
  };
};

/**
 * Which of [sources] to ask next about a song without a confirmed precise genre, [decision] being
 * what the sources alone say. An answer is
 * asked again at a newer version only while no catalogue id says who the artist is. While a song
 * has a genre ([decision] confirmed), Apple waits for Deezer's artist and Wikidata, and isn't asked
 * once they gave a precise one ([beside]); a match on Deezer for its genre alone comes last.
 */
const sourcesToAsk = (
  input: GenreClassificationInput,
  sources: readonly GenreSourceVersion[],
  decision: GenreDecision,
  beside: PreciseGenre | null,
  refused: boolean,
): readonly GenreSourceVersion[] => {
  const hasGenre = decision.outcome === "confirmed";
  const answerOf = (name: string) => input.answers.find((answer) => answer.source === name);
  const wants = (source: GenreSourceVersion): boolean => {
    if (source.artist === true) return input.askArtist != null;
    const answer = answerOf(source.source);
    const tells = couldTell(input, source);
    switch (source.source) {
      case "deezer":
        // With the artist known, a match still tells a homonym apart or gives a last genre.
        return input.artistKnown
          ? answer === undefined && (!hasGenre || (beside === null && !source.identityOnly))
          : tells;
      case "apple":
        return tells && (!hasGenre || refused || beside === null);
      default:
        // Only Deezer's genre and the listener's own songs count less than the artist's on Apple.
        return (
          answer === undefined &&
          !hasGenre &&
          decision.evidence.every((used) => used.source === "deezer" || used.source === "library")
        );
    }
  };
  const wanted = sources.filter(wants);
  if (!hasGenre) return wanted;
  const identity = wanted.filter(
    (it) => it.artist === true || (it.source === "deezer" && !input.artistKnown),
  );
  if (identity.length > 0) return identity;
  const apple = wanted.filter((it) => it.source === "apple");
  return apple.length > 0 ? apple : wanted;
};

/**
 * The genres a classification gives the places Wave reads a genre (Library genres, Stats, Genre
 * mixes, Magic Queue): a confirmed catalogue decision's genres, else none. A provisional one is
 * a hint and stays out; the listener's choice and a file tag are already the recording's own.
 */
export const shownGenresOf = (decision: GenreDecision): readonly string[] =>
  decision.outcome === "confirmed" && !decision.local ? decision.genres : [];

/** The key one recording's copies share (`recordingKeyOf`); null when it can't be keyed. */
export const genreRecordingKey = (recording: GenreRecording): string | null =>
  recordingKeyOf(recording);

/** A recording the background pass may classify. */
export interface GenrePassCandidate {
  /** Counted plays over its history. */
  readonly countedPlays: number;
  /** When its latest counted play started (ms); null without one. */
  readonly lastCountedAt: number | null;
  /** A Library song's own genres. */
  readonly ownGenres?: readonly string[];
}

/**
 * Whether a song's [own] genres may be wrong as they stand: a precise one can be a Last.fm label
 * Wave wrote wrongly, and "Soul & Funk" can be either funk. Most need no request to be decided.
 */
const mayMislead = (own: readonly string[] = []): boolean =>
  own.length > 0 && (!own.every(isBroadGenre) || own.some(isAmbiguousFunk));

/**
 * [candidates] in the order the background pass classifies them: the songs whose own genres may
 * be wrong first, since the listener sees those and few wait for a request; then most counted
 * plays first, then the most recently played, then as given.
 */
export const genrePassOrder = <C extends GenrePassCandidate>(candidates: readonly C[]): C[] =>
  candidates
    .map((candidate, at) => ({ candidate, at, first: mayMislead(candidate.ownGenres) }))
    .sort(
      (a, b) =>
        Number(b.first) - Number(a.first) ||
        b.candidate.countedPlays - a.candidate.countedPlays ||
        (b.candidate.lastCountedAt ?? -1) - (a.candidate.lastCountedAt ?? -1) ||
        a.at - b.at,
    )
    .map(({ candidate }) => candidate);

/** Failed lookups in a row on one host that pause it. */
export const GENRE_HOST_FAILURES_TO_PAUSE = 3;

/** How long a paused host is left alone. */
export const GENRE_HOST_PAUSE_MS = 10 * 60_000;

/**
 * How long a lookup that failed [failures] times in a row is left alone: past its host's pause, so
 * one that always fails doesn't hold up the lookups after it, then twice as long each time, up to
 * a day.
 */
export const genreLookupRetryMs = (failures: number): number =>
  Math.min(24 * 60 * 60_000, GENRE_HOST_PAUSE_MS * 2 ** failures);

/** One host's lookups as the queue tracks them. */
export interface GenreHostState {
  readonly failures: number;
  /** Until when the host is paused (ms); null when it isn't. */
  readonly pausedUntil: number | null;
}

export const GENRE_HOST_READY: GenreHostState = { failures: 0, pausedUntil: null };

/**
 * A host's state once a lookup at [now] [succeeded] or failed: an answer resets the failures,
 * and the third failure in a row pauses the host for `GENRE_HOST_PAUSE_MS`. A host that reopened
 * is on trial until it answers: one failure of a background lookup ([probing]) pauses it again,
 * while the listener's own lookups keep their three.
 */
export const genreHostAfter = (
  state: GenreHostState,
  succeeded: boolean,
  now: number,
  probing = false,
): GenreHostState => {
  if (succeeded) return GENRE_HOST_READY;
  const failures = state.failures + 1;
  return failures >= GENRE_HOST_FAILURES_TO_PAUSE || (probing && state.pausedUntil !== null)
    ? { failures: 0, pausedUntil: now + GENRE_HOST_PAUSE_MS }
    : { failures, pausedUntil: state.pausedUntil };
};

/** Whether an HTTP [status] is a host turning lookups away (403, 429), which pauses it at once. */
export const genreHostRefusal = (status: number): boolean => status === 403 || status === 429;

/** A host's state once it turned a lookup away at [now] (`genreHostRefusal`): paused at once. */
export const genreHostRefused = (now: number): GenreHostState => ({
  failures: 0,
  pausedUntil: now + GENRE_HOST_PAUSE_MS,
});

/** Whether a host in [state] may be asked at [now]. */
export const genreHostOpen = (state: GenreHostState, now: number): boolean =>
  state.pausedUntil === null || now >= state.pausedUntil;
