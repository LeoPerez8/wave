// Which bugs a round tries, and which tests can catch each.
import { createHash } from "node:crypto";
import { posix } from "node:path";
import { importSpecifiers } from "../../ci/run-tests.ts";
import type { Bug, Kind } from "./bugs.ts";

/** A bug that changes nothing anyone could notice, so no test can catch it. */
export type Equivalent = {
  readonly file: string;
  readonly kind: string;
  readonly before: string;
  readonly after: string;
  readonly why: string;
};

export const isEquivalent = (bug: Bug, known: Equivalent): boolean =>
  bug.file === known.file &&
  bug.kind === known.kind &&
  bug.before === known.before &&
  bug.after === known.after;

const rank = (...parts: readonly (string | number)[]): string =>
  createHash("sha256").update(parts.join("\0")).digest("hex");

const byRank = (a: readonly [string, unknown], b: readonly [string, unknown]): number =>
  a[0] < b[0] ? -1 : 1;

/**
 * [count] of the [bugs], in the order to try them: the same for the same bugs and seed. Each file
 * gets one bug before any gets a second, of the kind with the fewest so far.
 */
export const sampleBugs = (bugs: readonly Bug[], count: number, seed: string): Bug[] => {
  const ranked = bugs
    .map((bug) => [rank(seed, bug.file, bug.kind, bug.start, bug.text), bug] as const)
    .toSorted(byRank)
    .map(([, bug]) => bug);
  const files = [...Map.groupBy(ranked, ({ file }) => file)]
    .map(([file, left]) => [rank(seed, file), left] as const)
    .toSorted(byRank)
    .map(([, left]) => left);
  const taken = new Map<Kind, number>();
  const sample: Bug[] = [];
  while (sample.length < Math.min(count, bugs.length))
    for (const left of files) {
      if (sample.length === count) break;
      const rarest = left.toSorted(
        (a, b) => (taken.get(a.kind) ?? 0) - (taken.get(b.kind) ?? 0),
      )[0];
      if (rarest === undefined) continue;
      left.splice(left.indexOf(rarest), 1);
      taken.set(rarest.kind, (taken.get(rarest.kind) ?? 0) + 1);
      sample.push(rarest);
    }
  return sample;
};

const IMPORTS = /\b(?:import|export)\s+(?:type\s+)?([^'"`;]*?)\bfrom\s*["']([^"']+)["']/g;

/** The names a clause like `{ a, type b as c }` takes from a module, or null when it takes all. */
const namesIn = (clause: string): string[] | null => {
  const braces = /^\s*\{([^}]*)\}\s*$/.exec(clause)?.[1];
  return (
    braces
      ?.split(",")
      .map((name) => name.trim().replace(/^type\s+/, ""))
      .filter((name) => name !== "") ?? null
  );
};

/** The module each name of a barrel (a file that only re-exports) comes from. */
const readBarrel = (barrel: string, source: string) => {
  const origin = new Map<string, string>();
  const stars: string[] = [];
  for (const [, clause = "", from = ""] of source.matchAll(IMPORTS)) {
    const module = posix.join(posix.dirname(barrel), from);
    const names = namesIn(clause);
    if (names === null) stars.push(module);
    for (const name of names ?? []) origin.set(name.split(/\s+as\s+/).at(-1) ?? name, module);
  }
  return { origin, stars };
};

const withoutComments = (source: string): string => source.replace(/^\s*(?:\/\/|\/?\*|#).*$/gm, "");

/**
 * Finds the tests that reach a file. A file reaches what it imports, and what it runs or reads by
 * name. A name imported from [barrel] leads to the module it comes from and no other, or
 * every test of Core would reach every file.
 */
export const testsReaching = (
  files: ReadonlyMap<string, string>,
  tests: ReadonlySet<string>,
  barrel: string,
): ((file: string) => { readonly direct: string[]; readonly others: string[] }) => {
  const { origin, stars } = readBarrel(barrel, files.get(barrel) ?? "");
  const byName = [...files.keys()]
    .filter((file) => file !== barrel)
    .map((file) => {
      const name = posix.basename(file).replaceAll(".", "\\.");
      return [file, posix.basename(file), new RegExp(`(?<![\\w.-])${name}(?![\\w-])`)] as const;
    });
  const importers = new Map<string, Set<string>>();
  const link = (from: string, to: string): void => {
    if (from !== to) importers.set(to, (importers.get(to) ?? new Set()).add(from));
  };
  for (const [file, source] of files) {
    if (file === barrel) continue;
    const resolve = (specifier: string) => posix.join(posix.dirname(file), specifier);
    for (const specifier of importSpecifiers(source))
      if (specifier.startsWith(".") && resolve(specifier) !== barrel)
        link(file, resolve(specifier));
    let barrelUses = 0;
    for (const [, clause = "", from = ""] of source.matchAll(IMPORTS)) {
      if (!from.startsWith(".") || resolve(from) !== barrel) continue;
      barrelUses += 1;
      const names = namesIn(clause)?.map((name) => origin.get(name.split(/\s+as\s+/)[0] ?? name));
      for (const module of names ?? origin.values())
        for (const reached of module === undefined ? stars : [module]) link(file, reached);
    }
    // Imported some other way, such as import(): it may use anything.
    if (barrelUses === 0 && importSpecifiers(source).some((from) => resolve(from) === barrel))
      for (const module of [...origin.values(), ...stars]) link(file, module);
    const code = withoutComments(source);
    for (const [named, name, pattern] of byName)
      if (code.includes(name) && pattern.test(code)) link(file, named);
  }
  return (file) => {
    const reached = new Set([file]);
    for (const at of reached) for (const importer of importers.get(at) ?? []) reached.add(importer);
    const found = [...reached].filter((at) => tests.has(at)).toSorted();
    const near = importers.get(file) ?? new Set();
    return {
      direct: found.filter((at) => near.has(at)),
      others: found.filter((at) => !near.has(at)),
    };
  };
};
