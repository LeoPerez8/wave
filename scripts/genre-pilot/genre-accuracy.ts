/**
 * How far songs' genres reach and how well they fit (#2805, Testing Decisions): songs with any
 * genre, specific genres a second source supports, and genres that contradict the song's own on
 * Wikidata; and the split of the songs into two halves that share no artist. See README.md.
 */
import { genreFamily, identityKey, splitCredit } from "../../packages/core/src/index.ts";
import type { ReplayedOutcome, SampleSong } from "./genre-replay.ts";

/** What Wikidata says about one artist, asked apart from the classifier under measure. */
export interface ReferenceArtist {
  /** The name Deezer gives the artist, which the Last.fm index is read by. */
  readonly name: string;
  readonly genres: readonly string[];
  /** Their songs with a stated genre, each under every title Wikidata gives it. */
  readonly songs: readonly {
    readonly titles: readonly string[];
    readonly genres: readonly string[];
  }[];
}

/** The reference artists, by Deezer artist id. */
export type Reference = Readonly<Record<string, ReferenceArtist>>;

const memo = <T>(read: (text: string) => T): ((text: string) => T) => {
  const known = new Map<string, T>();
  return (text) => {
    if (!known.has(text)) known.set(text, read(text));
    return known.get(text)!;
  };
};

/** A name as the Last.fm index keys it. */
const indexKey = (name: string): string =>
  name.normalize("NFKC").toLowerCase().replace(/’/g, "'").replace(/\s+/gu, " ").trim();

/** A genre as compared between sources. */
const labelKey = memo((genre) =>
  indexKey(genre)
    .replace(/ music$/, "")
    .replace("rhythm and blues", "r&b")
    .replace("eletrônica", "electronic")
    .replace(/[^\p{L}\p{N}&]/gu, ""),
);

/** Labels too wide to say a style, or that name a use, a language or a country. */
const BROAD = new Set(
  [
    ..."Pop|Rock|Alternativo|Alternative|Alternative Rock|Dance|Electro|Electronic".split("|"),
    ..."Electronic/Dance|Hip-Hop|Rap/Hip Hop|Hip-Hop/Rap|Rap|R&B|R&B/Soul".split("|"),
    ..."Contemporary R&B|Electropop|Dance Pop|Metal|Heavy Metal|Música Asiática".split("|"),
    ..."Filmes/Games|Trilha Sonora|Trilhas de Filmes|Soundtrack|Música Latina|Latina".split("|"),
    ..."Latin|Soul & Funk|Indie|Punk|Pop Rock|Indie Pop/Rock|Música Religiosa".split("|"),
    ..."Singer & Songwriter|Singer-Songwriter|Anime|Black Comedy|Comedy|Comédia".split("|"),
    ..."Sketch Comedy|Adult Contemporary|Experimental|Vocal|World|Música do Mundo".split("|"),
    ..."Brasileira|Infantil|Música|Music|Outros|Other|YouTube|Teen Pop".split("|"),
    ..."Música Africana|Popular|Vocal Music|Pop em Espanhol".split("|"),
  ].map(labelKey),
);

/** Whether [genre] says a style, not only a wide genre. */
export const isSpecific = (genre: string): boolean => {
  const key = labelKey(genre);
  return key !== "" && !BROAD.has(key);
};

const familyOf = memo(
  (genre) => (genreFamily(genre.replace(/ music$/i, "")) ?? genreFamily(genre))?.key ?? null,
);

const sameFamily = (a: string, b: string): boolean =>
  familyOf(a) !== null && familyOf(a) === familyOf(b);

/** Wide kinds of music. Two genres of one kind are related even in different families. */
const KINDS: readonly RegExp[] = [
  /rock|metal|punk|grunge|hardcore|emo\b|screamo|grindcore|britpop|altern(?!ative (hip|r&b|pop))|shoegaze|new wave|indie(?! pop)/,
  /hip.?hop|\brap\b|trap|drill|r&b|rhythm and blues|soul|funk|crunk|phonk/,
  /pop(?!ular)|disco|asiática|schlager|bubblegum/,
  /electro|dance|house|techno|trance|edm|dubstep|drum and bass|trip.?hop|ambient|disco|synth|eletr|garage/,
  /samba|pagode|mpb|popular brasileira|brazilian|bossa|sertanejo|forró|axé|baile|funk (carioca|brasileiro|ostenta|melody)|piseiro/,
  /reggae(?!ton)|ska|dub\b|dancehall/,
  /reggaeton|latin|salsa|bachata|cumbia/,
  /folk|country|blues|singer|americana|rock and roll/,
  /jazz|swing|big band|bossa/,
  /classical|clássica|opera|orchestra/,
];

const kindsOf = memo((genre) => {
  const text = indexKey(genre);
  return KINDS.flatMap((kind, at) => (kind.test(text) ? [at] : []));
});

export type Fit = "exact" | "related" | "contradicts";

/** How [genre] fits [stated], the genres Wikidata states for the song. */
export const fitOf = (genre: string, stated: readonly string[]): Fit => {
  if (stated.some((it) => labelKey(it) === labelKey(genre))) return "exact";
  const kinds = kindsOf(genre);
  return stated.some(
    (it) => sameFamily(it, genre) || kindsOf(it).some((kind) => kinds.includes(kind)),
  )
    ? "related"
    : "contradicts";
};

const bare = (text: string): string =>
  text
    .replace(/\$/g, "s")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");

/** The spellings of [title]: whole, without its brackets, and each script it is written in. */
const spellings = (title: string): string[] => {
  const main = title.replace(/\s*[([]?\s*\b(?:feat|ft|part)\b\.?.*$/i, "");
  const forms = [main, main.replace(/\s*[([（《].*?[)\]）》]/g, "")];
  if (/[\p{Script=Hangul}\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}]/u.test(main))
    for (const note of main.matchAll(/[(（]([^)）]+)[)）]/g)) forms.push(note[1]!);
  if (/[^\p{Script=Latin}\p{P}\p{N}\p{S}\s]/u.test(main))
    forms.push(
      main.replace(/[^\p{Script=Latin}\p{N}]/gu, ""),
      main.replace(/[\p{Script=Latin}\p{N}\p{P}]/gu, ""),
    );
  const whole = bare(main);
  return [...new Set(forms.map(bare))].filter(
    (form) => form.length > 1 || (form === whole && form !== ""),
  );
};

/** A remix, a live take or another version isn't the song Wikidata states a genre for. */
const OTHER_VERSION =
  /\b(?:remix|mix|live|ao vivo|acoustic|acústico|instrumental|karaoke|cover|edit|sped|slowed|version|versão)\b/i;

interface KnownArtist {
  /** The artist's rows in the Last.fm index: title and genre. */
  readonly rows: ReadonlyMap<string, string>;
  /** The genres Wikidata states, by each spelling of the song's title. */
  readonly stated: ReadonlyMap<string, readonly string[]>;
  readonly genres: readonly string[];
}

const NOBODY: KnownArtist = { rows: new Map(), stated: new Map(), genres: [] };

/** The Last.fm index as artist → title → genre, from the blocks the app ships. */
const lastFmRows = (blocks: readonly string[]): Map<string, Map<string, string>> => {
  const artists = new Map<string, Map<string, string>>();
  for (const block of blocks)
    for (const row of block.split("\n")) {
      const [artist = "", title = "", genre = ""] = row.split("\t");
      let rows = artists.get(artist);
      if (rows === undefined) artists.set(artist, (rows = new Map()));
      rows.set(title, genre);
    }
  return artists;
};

/** A Last.fm label counts from this many of the artist's other songs, and this share of them. */
const LASTFM_SONGS = 2;
const LASTFM_SHARE = 0.2;
/** Or, for a style of the artist's, when this share of their songs is in its family. */
const LASTFM_FAMILY_SHARE = 0.3;

/** One of a song's genres and where the claims behind it were first made (`GenreClaim.origin`). */
export interface GivenGenre {
  readonly genre: string;
  readonly origins: readonly string[];
}

/**
 * What stands behind a supported genre: a source other than the one that gave it, or only the
 * giver again. Last.fm gave it and only the artist's other Last.fm labels carry it; or Wikidata
 * gave it and only its other statement (the artist's for the song's, the song's for the artist's)
 * or that same statement on the song agrees.
 */
export type Backing = (typeof BACKINGS)[number];

/** Every backing, the best first. */
const BACKINGS = ["independent", "lastFmAlone", "wikidataAlone", "ownStatement"] as const;

export interface Judgement {
  readonly any: boolean;
  readonly specific: boolean;
  /** What backs its best backed specific genre; null when nothing supports one. */
  readonly backing: Backing | null;
  /** How its genre fits the song's own on Wikidata; null without a genre or a stated one. */
  readonly fit: Fit | null;
}

/** A judge of songs' genres against [reference] and the Last.fm index in [blocks]. */
export const genreJudge = (reference: Reference, blocks: readonly string[]) => {
  const index = lastFmRows(blocks);
  const artists = new Map(
    Object.entries(reference).map(([id, artist]): [string, KnownArtist] => {
      const stated = new Map<string, string[]>();
      for (const song of artist.songs)
        for (const title of song.titles)
          for (const form of spellings(title.replace(/\s*\((?:song|canção).*$/i, "")))
            stated.set(form, [...(stated.get(form) ?? []), ...song.genres]);
      return [
        id,
        { rows: index.get(indexKey(artist.name)) ?? new Map(), stated, genres: artist.genres },
      ];
    }),
  );

  const artistOf = (song: SampleSong): KnownArtist => {
    const known = song.artistId === null ? undefined : artists.get(song.artistId);
    if (known !== undefined) return known;
    const [lead = ""] = splitCredit(song.credit);
    return { ...NOBODY, rows: index.get(indexKey(lead)) ?? NOBODY.rows };
  };

  /** The genres Wikidata states for [song] itself, whatever the title's script. */
  const statedFor = (song: SampleSong, artist: KnownArtist): readonly string[] =>
    OTHER_VERSION.test(song.title)
      ? []
      : [...new Set(spellings(song.title).flatMap((form) => artist.stated.get(form) ?? []))];

  /** What supports [given] for [song]; null when nothing does. */
  const backingOf = (
    song: SampleSong,
    artist: KnownArtist,
    stated: readonly string[],
    { genre, origins }: GivenGenre,
  ): Backing | null => {
    // The song's own row never counts.
    const others = [...artist.rows].filter(([title]) => title !== indexKey(song.title));
    const same = others.filter(([, label]) => labelKey(label) === labelKey(genre)).length;
    const family = others.filter(([, label]) => sameFamily(label, genre)).length;
    const inSongs = same >= LASTFM_SONGS && same >= others.length * LASTFM_SHARE;
    const inStatement = stated.length > 0 && fitOf(genre, stated) !== "contradicts";
    const inArtist = artist.genres.some(
      (it) => labelKey(it) === labelKey(genre) || sameFamily(it, genre),
    );
    /** What supports a genre Wikidata gave, beside the artist's songs that carry it. */
    const leans =
      (song.genre !== null && sameFamily(song.genre, genre)) ||
      (family > 0 && family >= others.length * LASTFM_FAMILY_SHARE);

    const fromArtist = origins.includes("wikidata-artist");
    if (!inStatement && !inSongs && !(fromArtist ? leans : inArtist)) return null;
    const fromWikidata = fromArtist || origins.includes("wikidata-song");
    const fromLastFm = origins.some(
      (origin) => origin === "last.fm" || origin === "last.fm-artist",
    );
    if (!fromLastFm && (inSongs || (fromWikidata && leans))) return "independent";
    if (!fromWikidata && (inStatement || inArtist)) return "independent";
    if (fromLastFm && inSongs) return "lastFmAlone";
    return fromArtist || inArtist ? "wikidataAlone" : "ownStatement";
  };

  const judge = (song: SampleSong, genres: readonly GivenGenre[]): Judgement => {
    const artist = artistOf(song);
    const stated = statedFor(song, artist);
    const specific = genres.filter(({ genre }) => isSpecific(genre));
    const backings = specific.map((given) => backingOf(song, artist, stated, given));
    // A precise genre is the claim to check; a broad one beside it can't hide that it is wrong.
    const [judged] = specific.length > 0 ? specific : genres;
    return {
      any: genres.length > 0,
      specific: specific.length > 0,
      backing: BACKINGS.find((backing) => backings.includes(backing)) ?? null,
      fit: judged === undefined || stated.length === 0 ? null : fitOf(judged.genre, stated),
    };
  };
  return {
    judge,
    /** Whether Wikidata states a genre for [song], which `Judgement.fit` compares with. */
    isCompared: (song: SampleSong): boolean => statedFor(song, artistOf(song)).length > 0,
  };
};

/** The genre [song] had when the sample was frozen. */
export const todaysGenres = (song: SampleSong): GivenGenre[] =>
  song.genre === null || song.genre.trim() === ""
    ? []
    : [{ genre: song.genre.trim(), origins: ["listener"] }];

/**
 * The genres a listener finds [song] under as [outcome] has it: its own (a file tag, compared as
 * tagged as `todaysGenres` does, or the confirmed ones) and the one stored beside them, confirmed
 * or probable. The songs whose tag Library Health offers to replace keep it until then.
 */
export const branchGenres = (
  song: SampleSong,
  { decision, beside }: ReplayedOutcome,
): GivenGenre[] => {
  // A decision doesn't say which of its sources gave which genre, so none of them backs one.
  const origins = decision.evidence.map((used) => used.origin);
  const own =
    decision.reason === "fileTag"
      ? todaysGenres(song)
      : decision.outcome === "confirmed"
        ? decision.genres.map((genre) => ({ genre, origins }))
        : [];
  return beside === null ? own : [...own, { genre: beside.genre, origins: [beside.origin] }];
};

export type Half = "tuning" | "heldOut";

/**
 * Which half each song of [sample] is in, by position. Songs that share a credited artist, or
 * whose artists do through other songs, go together, so no artist is in both halves. The largest
 * groups are placed first, each in the half with fewer songs.
 */
export const splitByArtist = (sample: readonly SampleSong[]): Half[] => {
  const parent = new Map<string, string>();
  const rootOf = (key: string): string => {
    let root = key;
    while ((parent.get(root) ?? root) !== root) root = parent.get(root)!;
    parent.set(key, root);
    return root;
  };
  const keys = sample.map((song) => [
    ...splitCredit(song.credit).map((name) => `name:${identityKey(name)}`),
    // Two spellings of one artist share the id.
    ...(song.artistId === null ? [] : [`id:${song.artistId}`]),
  ]);
  for (const [first = "", ...rest] of keys)
    for (const key of rest) parent.set(rootOf(key), rootOf(first));
  const groups = [...Map.groupBy(keys.keys(), (at) => rootOf(keys[at]![0]!)).values()].sort(
    (a, b) => b.length - a.length || a[0]! - b[0]!,
  );
  const halves: Half[] = [];
  const songs = { tuning: 0, heldOut: 0 };
  for (const group of groups) {
    const half = songs.tuning <= songs.heldOut ? "tuning" : "heldOut";
    songs[half] += group.length;
    for (const at of group) halves[at] = half;
  }
  return halves;
};

/** One rule's figures over some songs. */
export interface GenreTotals {
  songs: number;
  any: number;
  specific: number;
  /** Songs with a supported specific genre, by what backs it. */
  backing: Record<Backing, number>;
  /** Songs with a genre and a stated one on Wikidata, each video once, and how they fit. */
  fit: Record<Fit, number>;
  /** The same for the songs with a specific genre. */
  specificFit: Record<Fit, number>;
  /** `fit` and `specificFit` with the song's own statement hidden from the classifier. */
  hiddenFit: Record<Fit, number>;
  hiddenSpecificFit: Record<Fit, number>;
}

/** One song's genres as judged. */
export interface JudgedSong {
  readonly song: SampleSong;
  readonly judgement: Judgement;
  /** Judged with the song's own statement hidden; absent when hiding it changes nothing. */
  readonly hidden?: Judgement | undefined;
}

const NO_FIT: Readonly<Record<Fit, number>> = { exact: 0, related: 0, contradicts: 0 };

/** How the genres of [judged] fit the stated ones, a song in several Libraries counted once. */
const fitTotals = (
  judged: readonly Pick<JudgedSong, "song" | "judgement">[],
): { readonly all: Record<Fit, number>; readonly specific: Record<Fit, number> } => {
  const totals = { all: { ...NO_FIT }, specific: { ...NO_FIT } };
  const seen = { all: new Set<string>(), specific: new Set<string>() };
  for (const { song, judgement } of judged) {
    if (judgement.fit === null) continue;
    const key =
      song.videoId ?? JSON.stringify([song.title, song.credit, Math.round(song.durationMs / 2000)]);
    for (const kind of judgement.specific ? (["all", "specific"] as const) : (["all"] as const)) {
      if (!seen[kind].has(key)) totals[kind][judgement.fit] += 1;
      seen[kind].add(key);
    }
  }
  return totals;
};

/** [judged] added up. */
export const genreTotals = (judged: readonly JudgedSong[]): GenreTotals => {
  const plain = fitTotals(judged);
  const hidden = fitTotals(
    judged.map((it) => ({ song: it.song, judgement: it.hidden ?? it.judgement })),
  );
  const totals: GenreTotals = {
    songs: judged.length,
    any: 0,
    specific: 0,
    backing: { independent: 0, lastFmAlone: 0, wikidataAlone: 0, ownStatement: 0 },
    fit: plain.all,
    specificFit: plain.specific,
    hiddenFit: hidden.all,
    hiddenSpecificFit: hidden.specific,
  };
  for (const { judgement } of judged) {
    if (judgement.any) totals.any += 1;
    if (judgement.specific) totals.specific += 1;
    if (judgement.backing !== null) totals.backing[judgement.backing] += 1;
  }
  return totals;
};

/** Songs with a specific genre some source supports, the one that gave it included. */
export const supportedSongs = ({ backing }: GenreTotals): number =>
  Object.values(backing).reduce((sum, songs) => sum + songs, 0);
