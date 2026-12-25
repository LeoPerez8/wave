// One variant of the replay, in a process of its own: `measure-genre-replay.ts` starts it. It sends
// totals and the unanswered requests back, never a row.
import { blocks } from "../../packages/client/src/lastfm2020.ts";
import { replayGenres } from "./genre-replay.ts";
import {
  branchGenres,
  genreJudge,
  genreTotals,
  splitByArtist,
  todaysGenres,
  type GenreTotals,
} from "./genre-accuracy.ts";
import {
  ReplayInputError,
  readAnswers,
  readReference,
  readSample,
  replayDir,
} from "./genre-replay-files.ts";

/** One rule's figures over one half, or over every song. */
export interface VariantFigures {
  readonly today: GenreTotals;
  readonly branch: GenreTotals;
  /** Songs a source didn't answer for, and those of them without a genre. */
  readonly incomplete: number;
  readonly incompleteWithoutGenre: number;
  /** Songs with their own statement hidden, those then undecided, and those left with no genre. */
  readonly hidden: number;
  readonly hiddenIncomplete: number;
  readonly hiddenWithoutGenre: number;
}

export interface VariantReport {
  readonly tuning: VariantFigures;
  readonly heldOut: VariantFigures;
  readonly all: VariantFigures;
  readonly missing: readonly string[];
  readonly failed: Readonly<Record<string, number>>;
}

/** What the process sends: its report, or why it failed, worded without a row or a path. */
export type VariantMessage =
  { readonly report: VariantReport } | { readonly problem: string; readonly input: boolean };

const measure = async (deezerGenres: boolean): Promise<VariantReport> => {
  const dir = replayDir();
  const sample = readSample(dir);
  const { judge, isCompared } = genreJudge(readReference(dir), blocks);
  const { songs, missing, failed } = await replayGenres(sample, await readAnswers(dir), {
    deezerGenres,
    hideStatement: isCompared,
  });
  const halves = new Map(splitByArtist(sample).map((half, at) => [sample[at]!, half]));
  const judged = songs.map((replayed) => {
    const { song, hidden } = replayed;
    return {
      song,
      replayed,
      today: judge(song, todaysGenres(song)),
      branch: judge(song, branchGenres(song, replayed)),
      hidden: hidden === null ? undefined : judge(song, branchGenres(song, hidden)),
    };
  });
  const figures = (of: typeof judged): VariantFigures => {
    const count = (is: (it: (typeof judged)[number]) => boolean) => of.filter(is).length;
    return {
      today: genreTotals(of.map(({ song, today }) => ({ song, judgement: today }))),
      branch: genreTotals(
        of.map(({ song, branch, hidden }) => ({ song, judgement: branch, hidden })),
      ),
      incomplete: count(({ replayed }) => replayed.incomplete),
      incompleteWithoutGenre: count(({ replayed, branch }) => replayed.incomplete && !branch.any),
      hidden: count(({ hidden }) => hidden !== undefined),
      hiddenIncomplete: count(({ replayed }) => replayed.hidden?.incomplete === true),
      hiddenWithoutGenre: count(({ hidden }) => hidden?.any === false),
    };
  };
  return {
    tuning: figures(judged.filter(({ song }) => halves.get(song) === "tuning")),
    heldOut: figures(judged.filter(({ song }) => halves.get(song) === "heldOut")),
    all: figures(judged),
    missing,
    failed,
  };
};

const answer = async (): Promise<VariantMessage> => {
  try {
    return { report: await measure(process.argv[2] !== "without-deezer-genres") };
  } catch (cause) {
    const input = cause instanceof ReplayInputError;
    const kind = cause instanceof Error ? cause.name : "unknown error";
    return { problem: input ? cause.message : kind, input };
  }
};

if (import.meta.main) {
  const message = await answer();
  process.send?.(message, () => process.disconnect());
}
