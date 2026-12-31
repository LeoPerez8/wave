/**
 * What Wave fixes in the Library on its own (docs/spec/automatic-fixes.md): which songs a batch
 * takes and what of each, how long a song not found rests, and what a batch says in the app log.
 * The batch itself, its lookups and when it may run are the app's.
 */
import {
  healthMark,
  ONLINE_PROBLEMS,
  type HealthProblem,
  type HealthSong,
} from "./libraryHealth.ts";
import { songLacks, type IndexedTags, type SongTagOutcome } from "./lyricsAndGenre.ts";

/** A problem Fix Songs looks up online. */
export type FixProblem = Exclude<HealthProblem, "duplicates" | "videos">;

const FIX_PROBLEMS = ONLINE_PROBLEMS as readonly FixProblem[];

/**
 * The version of Library Health's search rules, which every attempt keeps. Raise it with each
 * change that lets a lookup find more: every song not found is then due again.
 */
export const FIX_SEARCH_RULES = 1;

/**
 * The version an attempt of a plain Fix Song keeps (a menu's, or the whole Library's from
 * Settings): it searches less than Library Health, so a batch still searches once after it.
 */
export const PLAIN_FIX_SEARCH_RULES = 0;

/** A song not found rests this long before the same search is made again. */
export const FIX_AGAIN_MS = 90 * 24 * 60 * 60 * 1000;

/** What failed (a lookup, or reading or writing the file) waits this long: it isn't a song not found. */
export const FIX_FAILED_AGAIN_MS = 24 * 60 * 60 * 1000;

/** The most songs one batch takes. */
export const AUTO_FIX_SONGS = 20;

/**
 * A batch starts no song past this. With one song's slowest lookups on top it stays well inside
 * the ten minutes Android gives background work.
 */
export const AUTO_FIX_MS = 4 * 60 * 1000;

/** The week Library Health counts Wave's own fixes over. */
export const AUTO_FIX_WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/** The last time one problem of a file was looked up, and the search rules it was looked up by. */
export interface FixAttempt {
  readonly problem: FixProblem;
  readonly at: number;
  readonly rules: number;
  /** When a fix last failed at it, if nothing was looked up to the end and written since. */
  readonly failedAt?: number;
}

/** A Library file as a batch weighs it: Library Health's view, its plays and its attempts. */
export interface AutoFixSong extends HealthSong {
  readonly plays: number;
  readonly attempts: readonly FixAttempt[];
  /** What Wave last did to its genre on its own. */
  readonly genreChange?: GenreChange | null;
}

/**
 * How replacing a file's genre on Wave's own went, and when: `replaced` (undone since or not),
 * `kept` (the file has another genre than the one the offer was made against, or Wave was killed
 * before writing it) or `failed` (it couldn't be read or written).
 */
export interface GenreChange {
  readonly state: "replaced" | "kept" | "failed";
  readonly at: number;
}

/** A song a batch takes, with the problems it looks up for it: the rest of the song is left alone. */
export interface AutoFixDue<S> {
  readonly song: S;
  readonly problems: readonly FixProblem[];
}

const attemptDue = (attempt: FixAttempt | undefined, now: number): boolean => {
  if (attempt === undefined) return true;
  // However lately it was looked up before that: what was found since isn't in the file.
  if (attempt.failedAt !== undefined) return now - attempt.failedAt >= FIX_FAILED_AGAIN_MS;
  return attempt.rules < FIX_SEARCH_RULES || now - attempt.at >= FIX_AGAIN_MS;
};

/** Never twice on the same song, so Wave doesn't fight another app over a tag. */
const genreDue = (change: GenreChange | null | undefined, now: number): boolean => {
  if (change == null) return true;
  if (change.state === "replaced") return false;
  return now - change.at >= (change.state === "failed" ? FIX_FAILED_AGAIN_MS : FIX_AGAIN_MS);
};

/**
 * A music video downloaded as a song counts as one with no album: giving it one replaces its
 * cover and moves it, which isn't filling an empty field.
 */
const withoutVideoAlbum = <S extends IndexedTags>(song: S): S =>
  song.albumless === "video" ? { ...song, albumless: "song" } : song;

/**
 * The songs of [songs] missing something that is due at [now], most played first (ties in the
 * order given), each with only the problems due: not left as they are ([marks]), and never looked
 * up, looked up by older rules or resting long enough, a failure for a day. A genre waiting to replace the song's own
 * isn't something missing, nor is a missing tag with a genre kept beside it (as Library Health
 * counts them).
 */
export const autoFixesDue = <S extends AutoFixSong>(
  songs: readonly S[],
  marks: ReadonlySet<string>,
  now: number,
): AutoFixDue<S>[] =>
  songs
    .flatMap((song) => {
      const lacks = songLacks(withoutVideoAlbum({ ...song, genreReplacement: undefined }));
      const problems = FIX_PROBLEMS.filter(
        (problem) =>
          lacks[problem] &&
          !(problem === "genre" && song.besideGenre) &&
          !marks.has(healthMark(problem, song)) &&
          attemptDue(
            song.attempts.find((attempt) => attempt.problem === problem),
            now,
          ),
      );
      return problems.length === 0 ? [] : [{ song, problems }];
    })
    .sort((a, b) => b.song.plays - a.song.plays);

/**
 * The songs of [songs] whose genre Wave replaces on its own at [now] with the one Library Health
 * offers (`genreReplacement`), most played first: not left as they are for genre ([marks]), and
 * never replaced by Wave before. One that failed, or whose file has another genre, rests. They wait until nothing missing is due (`autoFixesDue`).
 */
export const genreReplacementsDue = <S extends AutoFixSong>(
  songs: readonly S[],
  marks: ReadonlySet<string>,
  now: number,
): (S & { readonly genreReplacement: string })[] =>
  songs
    .filter(
      (song): song is S & { readonly genreReplacement: string } =>
        !!song.genreReplacement &&
        !marks.has(healthMark("genre", song)) &&
        genreDue(song.genreChange, now),
    )
    .sort((a, b) => b.plays - a.plays);

/**
 * [song] as Fix Song must see it to fill [problems] and nothing else: every other field reads as
 * one the file has, so it is neither looked up nor written.
 */
export const fillingOnly = <S extends IndexedTags>(song: S, problems: readonly FixProblem[]): S => {
  const fills = (problem: FixProblem) => problems.includes(problem);
  return {
    ...withoutVideoAlbum(song),
    genreReplacement: undefined,
    explicit: song.explicit === "unknown" ? "clean" : song.explicit,
    hasLyrics: song.hasLyrics || !fills("lyrics"),
    genre: fills("genre") ? song.genre : song.genre?.trim() || "-",
    thumbPath: fills("cover") ? song.thumbPath : (song.thumbPath ?? ""),
    trackNumber: fills("place") ? song.trackNumber : song.trackNumber || 1,
    year: fills("place") ? song.year : song.year || 1,
  };
};

/** The problems [song] has that Fix Song looks up; a genre waiting to replace its own isn't one. */
export const missingProblems = (song: IndexedTags): FixProblem[] => {
  const lacks = songLacks({ ...song, genreReplacement: undefined });
  return FIX_PROBLEMS.filter((problem) => lacks[problem]);
};

/**
 * The problems Fix Song failed at for [song]: all of them when the file couldn't be written,
 * otherwise what it lacks and isn't among those [answered] for. A genre to replace is looked up by
 * nobody, so only a failed song fails at it.
 */
export const problemsLost = (
  song: IndexedTags,
  outcome: SongTagOutcome,
  answered: readonly FixProblem[],
): readonly FixProblem[] => {
  const failed = outcome.kind === "failed";
  if (failed && outcome.reason !== "lookup") return FIX_PROBLEMS;
  const lacks = songLacks(failed ? song : { ...song, genreReplacement: undefined });
  return FIX_PROBLEMS.filter((problem) => lacks[problem] && !answered.includes(problem));
};

/** The problems [outcome] filled in the file, in part or whole. */
export const filledProblems = (outcome: SongTagOutcome): FixProblem[] => {
  if (outcome.kind !== "updated") return [];
  const { lyrics, genre, cover, trackNumber, year } = outcome.written;
  const filled = {
    lyrics: lyrics !== "none",
    genre: genre === "tags",
    cover: cover === "tags",
    place: trackNumber === "tags" || year === "tags",
  };
  return FIX_PROBLEMS.filter((problem) => filled[problem]);
};

/** Why a batch may not go on: what the phone or the listener is doing now. */
export type AutoFixBlock = "unplugged" | "network" | "off" | "fixSongs";

/** What decides whether Wave may fix songs on its own now. */
export interface AutoFixConditions {
  /** A Fix Songs run started by hand goes on. */
  readonly fixSongs: boolean;
  /** Settings › Lyrics and tags › Fix songs online. */
  readonly lookupsOn: boolean;
  readonly charging: boolean;
  readonly online: boolean;
  /** Undefined when the phone can't tell, which counts as metered. */
  readonly metered: boolean | undefined;
}

/** Why a batch may not go on under [conditions], or null. */
export const autoFixBlock = (conditions: AutoFixConditions): AutoFixBlock | null => {
  if (conditions.fixSongs) return "fixSongs";
  if (!conditions.lookupsOn) return "off";
  if (!conditions.charging) return "unplugged";
  return conditions.online && conditions.metered === false ? null : "network";
};

/**
 * Why a batch ended: blocked, its songs (`full`) or its time ran out (Android's too), the services
 * stopped answering, the phone has no room to write a song safely (`storage`), something broke, or
 * nothing else is due (`done`).
 */
export type AutoFixEnd =
  AutoFixBlock | "full" | "time" | "unreachable" | "storage" | "error" | "done";

/** Between batches, and between looks at whether the phone charges on Wi-Fi. */
const NEXT_BATCH_MS = 10 * 60_000;
/** With Wave open and nothing it can do, the whole Library isn't read again before this. */
const NOTHING_TO_DO_MS = 60 * 60_000;
/** With Wave closed, looking again means starting it: songs come in with it open anyway. */
const NOTHING_TO_DO_CLOSED_MS = 6 * 60 * 60_000;

/**
 * How long after a batch that [ended] the next one waits, with Wave open or [closed]. Null: Wave
 * closed doesn't look again until Fix songs online is turned back on.
 */
export const nextAutoFixMs = (ended: AutoFixEnd, closed: boolean): number | null => {
  if (ended === "off" && closed) return null;
  if (ended !== "done" && ended !== "storage") return NEXT_BATCH_MS;
  return closed ? NOTHING_TO_DO_CLOSED_MS : NOTHING_TO_DO_MS;
};

/** What a batch did, in songs: each counts once. */
export interface AutoFixBatch {
  readonly filled: number;
  /** Songs whose genre was replaced. */
  readonly replaced: number;
  /** Everything asked answered and nothing was there. */
  readonly notFound: number;
  /** A service didn't answer or the file couldn't be written, and nothing was filled. */
  readonly failed: number;
  readonly ended: AutoFixEnd;
}

const END_LINES: { readonly [E in AutoFixEnd]: string } = {
  unplugged: "the phone stopped charging",
  network: "no unmetered network",
  off: "Fix songs online is off",
  fixSongs: "Fix Songs started",
  full: "the batch was full",
  time: "its time was up",
  unreachable: "the services didn't answer",
  storage: "the phone is almost full",
  error: "an error",
  done: "nothing else was due",
};

/** A batch's app log line, which names no song. */
// not UI text: the app log's line
export const autoFixLine = ({ filled, replaced, notFound, failed, ended }: AutoFixBatch): string =>
  `Automatic fixes: ${filled} filled, ${replaced} genres replaced, ${notFound} not found, ${failed} failed; ended: ${END_LINES[ended]}`;
