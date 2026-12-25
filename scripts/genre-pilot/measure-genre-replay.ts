// Runs the working tree's genre classifier over the private sample, with and without Deezer's
// genres, and prints totals. See README.md.
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { freemem } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { percent } from "./io.ts";
import { requestsByHost } from "./genre-replay.ts";
import { supportedSongs, type GenreTotals } from "./genre-accuracy.ts";
import type { VariantFigures, VariantMessage, VariantReport } from "./genre-replay-variant.ts";
import {
  MISSING,
  REPORT,
  ReplayInputError,
  replayDir,
  runPrivately,
} from "./genre-replay-files.ts";

/** Free memory one variant's process needs, with room to spare; short of twice this, they take turns. */
const VARIANT_BYTES = 2.5 * 2 ** 30;

const runVariant = (name: string): Promise<VariantReport> =>
  new Promise((resolve, reject) => {
    const script = fileURLToPath(new URL("./genre-replay-variant.ts", import.meta.url));
    const child = spawn(process.execPath, [script, name], {
      stdio: ["ignore", "inherit", "inherit", "ipc"],
      windowsHide: true,
    });
    child.once("message", (message) => {
      const answer = message as VariantMessage;
      if ("report" in answer) return resolve(answer.report);
      const cause = answer.input ? new ReplayInputError(answer.problem) : new Error();
      if (!answer.input) cause.name = answer.problem;
      reject(cause);
    });
    child.once("error", reject);
    // After its message this changes nothing.
    child.once("exit", () => reject(new Error()));
  });

const line = (name: string, today: string, branch: string): string =>
  `  ${name.padEnd(46)}${today.padStart(18)}${branch.padStart(18)}`;

const share = (part: number, whole: number): string => `${part} (${percent(part, whole)})`;

const rows = ({ today, branch }: VariantFigures): string[] => {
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
  const backed = (name: string, read: (totals: GenreTotals) => number) =>
    row(name, (it) => share(read(it), it.songs));
  return [
    line("", "today", "branch"),
    backed("Any genre", (it) => it.any),
    backed("Specific genre", (it) => it.specific),
    backed("Specific, supported (plain)", supportedSongs),
    backed("  only by its own statement on Wikidata", (it) => it.backing.ownStatement),
    backed("  only by Wikidata's other statement", (it) => it.backing.wikidataAlone),
    backed("  only by the artist's other Last.fm labels", (it) => it.backing.lastFmAlone),
    backed("Specific, another source supports it", (it) => it.backing.independent),
    ...fits("Against the song's genre on Wikidata (plain)", (it) => it.fit),
    ...fits("The same, that genre hidden from Wave", (it) => it.hiddenFit),
    ...fits("Specific genres only (plain)", (it) => it.specificFit),
    ...fits("The same, that genre hidden from Wave", (it) => it.hiddenSpecificFit),
  ];
};

const counts = (of: Readonly<Record<string, number>>): string =>
  Object.entries(of)
    .map(([name, n]) => `${name} ${n}`)
    .join(", ") || "none";

/** Rules are tuned without seeing the held-out half: its figures are neither printed nor saved. */
const tuningOnly = process.argv.includes("--tuning");

const print = (title: string, report: VariantReport): void => {
  const both = [
    ["Tuning half", report.tuning],
    ["Held-out half", report.heldOut],
    ["All songs", report.all],
  ] as const;
  const sections = tuningOnly ? both.slice(0, 1) : both;
  const lines = sections.flatMap(([half, of]) => [
    `${half}, ${title}: ${of.today.songs} songs`,
    ...rows(of),
    `  Undecided for lack of an answer: ${of.incomplete}, ${of.incompleteWithoutGenre} of them without a genre`,
    `  With their genre on Wikidata hidden: ${of.hidden}, ${of.hiddenIncomplete} of them undecided, ${of.hiddenWithoutGenre} without a genre`,
    "",
  ]);
  process.stdout.write(
    [
      ...lines,
      `Requests with no recorded answer, ${title}: ${counts(requestsByHost(report.missing))}`,
      `Lookups that failed on a recorded answer, ${title}: ${counts(report.failed)}`,
      "",
      "",
    ].join("\n"),
  );
};

await runPrivately(async () => {
  const dir = replayDir();
  const run = [
    () => runVariant("with-deezer-genres"),
    () => runVariant("without-deezer-genres"),
  ] as const;
  const first = run[0]();
  if (freemem() < 2 * VARIANT_BYTES) await first;
  const [withDeezer, withoutDeezer] = await Promise.all([first, run[1]()]);

  const saved = ({ missing, failed, tuning, heldOut, all }: VariantReport) => ({
    tuning,
    ...(tuningOnly ? {} : { heldOut, all }),
    failed,
    unansweredRequests: requestsByHost(missing),
  });
  const report = {
    kind: "genre-replay",
    withDeezerGenres: saved(withDeezer),
    withoutDeezerGenres: saved(withoutDeezer),
  };
  const missing = [...new Set([...withDeezer.missing, ...withoutDeezer.missing])];
  writeFileSync(join(dir, REPORT), `${JSON.stringify(report, null, 2)}\n`);
  writeFileSync(join(dir, MISSING), `${JSON.stringify(missing, null, 2)}\n`);
  print("with Deezer's genres", withDeezer);
  print("without Deezer's genres", withoutDeezer);
});
