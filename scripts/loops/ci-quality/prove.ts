/**
 * Shows that the tests a branch adds catch one bug, and prints the proof for the PR:
 *   node scripts/loops/ci-quality/prove.ts --bug "<case.idea>" [--base origin/main]
 * In a disposable copy of the branch's last commit, each changed test file must pass without the
 * bug, three times, and fail with it, twice. As it was before the branch, it must miss the bug, and
 * every test it had must still pass. What
 * the tests add in CPU time must fit `limits.testSeconds` of definition.json.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { parseDefinition } from "../format.ts";
import { findBugs, ideaOf, inject, type Bug } from "./bugs.ts";
import { gitIn, readChange, type Added } from "./change.ts";
import { makeCopies, type Copies, type Ran } from "./copies.ts";

const { values } = parseArgs({
  options: {
    bug: { type: "string", default: "" },
    base: { type: "string", default: "origin/main" },
    root: { type: "string", default: resolve(import.meta.dirname, "..", "..", "..") },
  },
});
const { root } = values;
const HUNG = 5 * 60_000;
const readJson = (name: string): unknown =>
  JSON.parse(readFileSync(join(import.meta.dirname, name), "utf8"));
const limit = parseDefinition(readJson("definition.json")).limits.testSeconds ?? Infinity;
const { slow } = readJson("known.json") as {
  readonly slow: readonly { readonly file: string; readonly cpuSeconds: number }[];
};

const stop = (why: string): never => {
  throw new Error(why);
};

/** The bug --bug names, in the code as the branch has it. */
const findBug = (copy: string): Bug => {
  const [file = ""] = values.bug.split(", ");
  const source = (() => {
    try {
      return readFileSync(join(copy, file), "utf8");
    } catch {
      return stop(`--bug must be the round's case.idea; there is no file "${file}"`);
    }
  })();
  return (
    findBugs(file, source).find((bug) => ideaOf(bug) === values.bug) ??
    stop("The code changed: this bug can't be put in it any more")
  );
};

/** Those of [names] that [others] lacks, each as often as it is there. */
const without = (names: readonly string[], others: readonly string[]): string[] => {
  const left = [...others];
  return names.filter((name) => {
    const at = left.indexOf(name);
    if (at !== -1) left.splice(at, 1);
    return at === -1;
  });
};

/** What the first failed test said, without the paths of this machine. */
const failureIn = ({ said }: Ran, copy: string): string => {
  const [, name = ""] = /^\s*not ok \d+ - (.*)$/m.exec(said) ?? [];
  const [, error = ""] =
    /^\s*error: (?:\|-\n)?([\s\S]*?)(?=\n\s*(?:code|name|stack):|$(?![\s\S]))/m.exec(said) ?? [];
  const text = `${name}\n${error}`.replaceAll("\\\\", "/").replaceAll("\\", "/");
  return text
    .replaceAll(`${copy.replaceAll("\\", "/")}/`, "")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "")
    .join("\n");
};

const proofOf = async (copies: Copies, added: readonly Added[]): Promise<string> => {
  const [copy = ""] = copies.dirs;
  const bug = findBug(copy);
  const run = async (
    { file, suite, before }: Added,
    { asBefore = false, withBug = false } = {},
  ): Promise<Ran> => {
    if (!(await copies.restore(copy))) stop("The copy couldn't be put back");
    if (asBefore) writeFileSync(join(copy, file), before ?? "");
    if (withBug) {
      const at = join(copy, bug.file);
      writeFileSync(at, inject(readFileSync(at, "utf8"), bug));
    }
    const ran = await copies.run(copy, suite.dir, [file], {
      timeout: HUNG,
      cpuSeconds: slow.find((one) => one.file === file)?.cpuSeconds ?? 0,
      toTheEnd: true,
    });
    return ran.result === "stopped" ? stop(`${file} never ended`) : ran;
  };
  let seconds = 0;
  const failures: string[] = [];
  for (const one of added) {
    const clean = [await run(one), await run(one), await run(one)];
    if (clean.some(({ result }) => result !== "passed")) stop(`${one.file} fails without the bug`);
    const [, median = 0] = clean.map(({ cpuSeconds }) => cpuSeconds).toSorted((a, b) => a - b);
    seconds += median;
    const before = one.before === null ? null : await run(one, { asBefore: true });
    const [{ passed }] = clean as [Ran];
    if (without(passed, before?.passed ?? []).length === 0)
      stop(`${one.file}: none of its new tests ran to the end`);
    if (before !== null) {
      const [lost] = without(before.passed, passed);
      if (lost !== undefined) stop(`${one.file}: "${lost}" no longer runs to the end`);
      seconds -= before.cpuSeconds;
      if ((await run(one, { asBefore: true, withBug: true })).result !== "passed")
        stop(`${one.file} caught the bug before this branch`);
    }
    const broken = [await run(one, { withBug: true }), await run(one, { withBug: true })];
    for (const ran of broken) {
      if (ran.result === "passed") stop(`${one.file} doesn't fail with the bug`);
      if (ran.failed.length === 0) stop(`${one.file} died with the bug, and no test says why`);
    }
    failures.push(`\`${one.file}\` fails:\n\n\`\`\`\n${failureIn(broken[0]!, copy)}\n\`\`\``);
  }
  const cpu = Math.max(0, Math.round(seconds * 10) / 10);
  if (cpu > limit) stop(`The tests add ${cpu} s of CPU time, over the limit of ${limit} s`);
  return [
    `**The bug:** \`${bug.file}:${bug.line}\`, ${bug.kind}`,
    `\`\`\`diff\n- ${bug.before}\n+ ${bug.after}\n\`\`\``,
    `**With it,** ${failures.join("\n\n")}`,
    `**Without it,** ${added.length === 1 ? "that file passes" : "those files pass"}, three times in a row.${added.some(({ before }) => before !== null) ? " As it was before this branch, it passed with the bug too." : ""}`,
    `CPU time added: ${cpu} s, of ${limit} s allowed.`,
  ].join("\n\n");
};

const main = async (): Promise<string> => {
  const { added, refused } = readChange(root, values.base);
  if (refused.length > 0) stop(`The branch does more than add tests: ${refused.join("; ")}`);
  const commit = gitIn(root)("rev-parse", "HEAD").trim();
  const copies = await makeCopies(root, commit, 1, Date.now() + 3_600_000);
  try {
    return await proofOf(copies, added);
  } finally {
    const left = await copies.remove();
    if (left !== null) console.error(left);
  }
};

try {
  console.log(await main());
} catch (error) {
  console.error(`Not proved: ${(error as Error).message}`);
  process.exitCode = 1;
}
