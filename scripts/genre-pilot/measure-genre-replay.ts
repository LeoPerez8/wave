// Runs the working tree's genre classifier over the private sample and prints totals. See README.md.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { blocks } from "../../packages/client/src/lastfm2020.ts";
import { percent } from "./io.ts";
import { replayGenres, requestsByHost } from "./genre-replay.ts";
import {
  branchGenres,
  genreJudge,
  genreTotals,
  splitByArtist,
  todaysGenres,
} from "./genre-accuracy.ts";
import type { GenreTotals } from "./genre-accuracy.ts";
import {
  MISSING,
  REPORT,
  readAnswers,
  readReference,
  readSample,
  replayDir,
  runPrivately,
} from "./genre-replay-files.ts";

const line = (name: string, today: string, branch: string): string =>
  `  ${name.padEnd(42)}${today.padStart(18)}${branch.padStart(18)}`;

const share = (part: number, whole: number): string => `${part} (${percent(part, whole)})`;

const rows = (today: GenreTotals, branch: GenreTotals): string[] => {
  const row = (name: string, read: (totals: GenreTotals) => string) =>
    line(name, read(today), read(branch));
  const fits = (title: string, pick: (totals: GenreTotals) => GenreTotals["fit"]) => {
    const all = (totals: GenreTotals) =>
      pick(totals).exact + pick(totals).related + pick(totals).contradicts;
    return [
      row(title, (it) => String(all(it))),
      ...(["exact", "related", "contradicts"] as const).map((fit) =>
        row(`  ${fit}`, (it) => share(pick(it)[fit], all(it))),
      ),
    ];
  };
  return [
    line("", "today", "branch"),
    row("Any genre", (it) => share(it.any, it.songs)),
    row("Specific genre", (it) => share(it.specific, it.songs)),
    row("Specific, a second source supports it", (it) => share(it.supported, it.songs)),
    ...fits("Compared with the song's genre on Wikidata", (it) => it.fit),
    ...fits("The same, specific genres only", (it) => it.specificFit),
  ];
};

await runPrivately(async () => {
  const dir = replayDir();
  const sample = readSample(dir);
  const judge = genreJudge(readReference(dir), blocks);
  const replay = await replayGenres(sample, await readAnswers(dir), {
    deezerGenres: !process.argv.includes("--without-deezer-genres"),
  });

  const halves = new Map(splitByArtist(sample).map((half, at) => [sample[at]!, half]));
  const judged = replay.songs.map((replayed) => ({
    replayed,
    song: replayed.song,
    today: judge(replayed.song, todaysGenres(replayed.song)),
    branch: judge(replayed.song, branchGenres(replayed)),
  }));
  const figures = (of: typeof judged) => ({
    today: genreTotals(of.map(({ song, today }) => ({ song, judgement: today }))),
    branch: genreTotals(of.map(({ song, branch }) => ({ song, judgement: branch }))),
    incomplete: of.filter(({ replayed }) => replayed.incomplete).length,
    incompleteWithoutGenre: of.filter(({ replayed, branch }) => replayed.incomplete && !branch.any)
      .length,
  });
  const report = {
    kind: "genre-replay",
    all: figures(judged),
    tuning: figures(judged.filter(({ song }) => halves.get(song) === "tuning")),
    heldOut: figures(judged.filter(({ song }) => halves.get(song) === "heldOut")),
    unansweredRequests: requestsByHost(replay.missing),
    failedAnswers: replay.failed,
  };
  writeFileSync(join(dir, REPORT), `${JSON.stringify(report, null, 2)}\n`);
  writeFileSync(join(dir, MISSING), `${JSON.stringify(replay.missing, null, 2)}\n`);

  const counts = (of: Record<string, number>): string =>
    Object.entries(of)
      .map(([name, n]) => `${name} ${n}`)
      .join(", ") || "none";
  const sections = [
    ["Tuning half", report.tuning],
    ["Held-out half", report.heldOut],
    ["All songs", report.all],
  ] as const;
  for (const [title, of] of sections)
    process.stdout.write(
      [
        `${title}: ${of.today.songs} songs`,
        ...rows(of.today, of.branch),
        `  Undecided for lack of an answer: ${of.incomplete}, ${of.incompleteWithoutGenre} of them without a genre`,
        "",
        "",
      ].join("\n"),
    );
  process.stdout.write(`Requests with no recorded answer: ${counts(report.unansweredRequests)}\n`);
  process.stdout.write(`Lookups that failed on a recorded answer: ${counts(replay.failed)}\n`);
});
