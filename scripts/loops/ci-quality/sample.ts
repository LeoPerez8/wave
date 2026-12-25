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

/** Puts [items] in an order only the seed and their names decide. */
export const shuffled = <T>(items: readonly T[], seed: string, name: (item: T) => string): T[] =>
  items
    .map((item) => [rank(seed, name(item)), item] as const)
    .toSorted(byRank)
    .map(([, item]) => item);

/**
 * [count] of one file's [bugs], the same for the same bugs and seed, each of the kind that has the
 * fewest in [taken], which counts them.
 */
export const pickBugs = (
  bugs: readonly Bug[],
  count: number,
  seed: string,
  taken: Map<Kind, number>,
): Bug[] => {
  const left = shuffled(bugs, seed, (bug) => [bug.file, bug.kind, bug.start, bug.text].join("\0"));
  const picked: Bug[] = [];
  while (picked.length < count && left.length > 0) {
    const [rarest] = left.toSorted((a, b) => (taken.get(a.kind) ?? 0) - (taken.get(b.kind) ?? 0));
    if (rarest === undefined) break;
    left.splice(left.indexOf(rarest), 1);
    taken.set(rarest.kind, (taken.get(rarest.kind) ?? 0) + 1);
    picked.push(rarest);
  }
  return picked;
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
/** Node drops an import of types alone, so no bug can come through one. */
const TYPES_ONLY = /\b(?:import|export)\s+type\s[^'"`;]*?\bfrom\s*["'][^"']+["']/g;
/** A path as code writes it, for a module or a file it reads or runs. */
const WRITTEN_PATH = /["'`]((?:@\/|\.\.?\/)[^"'`?#\s$]+)/g;
const ENDINGS = ["", ".ts", ".tsx", ".js", ".mjs", "/index.ts", "/index.tsx"];
/** A file's name, with as much of its path as the code gives. */
const FILE_NAME = /[\w@./-]*\w\.(?:[cm]?[jt]s|tsx|sh)(?![\w-])/g;

/**
 * Finds the tests that reach a file. A file reaches what it imports, and what it runs or reads by
 * name. "@/" leads to [sourceFolder]. A name imported from a barrel, the folder's index.ts, leads
 * to the module it comes from and no other, or every test of Core would reach every file.
 */
export const testsReaching = (
  files: ReadonlyMap<string, string>,
  tests: ReadonlySet<string>,
  sourceFolder: string,
): ((file: string) => { readonly direct: string[]; readonly others: string[] }) => {
  const barrel = `${sourceFolder}index.ts`;
  const { origin, stars } = readBarrel(barrel, files.get(barrel) ?? "");
  const byName = Map.groupBy(
    [...files.keys()].filter((file) => file !== barrel),
    (file) => posix.basename(file),
  );
  const importers = new Map<string, Set<string>>();
  const link = (from: string, to: string): void => {
    if (from !== to) importers.set(to, (importers.get(to) ?? new Set()).add(from));
  };
  for (const [file, whole] of files) {
    if (file === barrel) continue;
    const source = whole.replace(TYPES_ONLY, "");
    const resolve = (specifier: string): string => {
      const path = specifier.startsWith("@/")
        ? sourceFolder + specifier.slice(2)
        : posix.join(posix.dirname(file), specifier);
      return ENDINGS.map((ending) => path + ending).find((one) => files.has(one)) ?? path;
    };
    const written = new Set(
      [...importSpecifiers(source), ...[...source.matchAll(WRITTEN_PATH)].map(([, path]) => path!)]
        .filter((path) => /^(?:@\/|\.)/.test(path))
        .map(resolve),
    );
    for (const path of written) if (path !== barrel) link(file, path);
    let barrelUses = 0;
    for (const [, clause = "", from = ""] of source.matchAll(IMPORTS)) {
      if (!/^(?:@\/|\.)/.test(from) || resolve(from) !== barrel) continue;
      barrelUses += 1;
      const names = namesIn(clause)?.map((name) => origin.get(name.split(/\s+as\s+/)[0] ?? name));
      for (const module of names ?? origin.values())
        for (const reached of module === undefined ? stars : [module]) link(file, reached);
    }
    // Imported some other way, such as import(): it may use anything.
    if (barrelUses === 0 && written.has(barrel))
      for (const module of [...origin.values(), ...stars]) link(file, module);
    for (const [mention] of withoutComments(source).matchAll(FILE_NAME)) {
      const named = byName.get(posix.basename(mention)) ?? [];
      const path = `/${mention.replace(/^(?:@?\/|\.\.?\/)+/, "")}`;
      const same = named.filter((one) => `/${one}`.endsWith(path));
      // A path put together from parts may not match: then any file of that name.
      for (const one of same.length > 0 ? same : named) link(file, one);
    }
  }
  return (file) => {
    const reached = new Set([file]);
    for (const at of reached) for (const importer of importers.get(at) ?? []) reached.add(importer);
    // The nearest first, so a bug is likely to be caught early.
    const found = [...reached].filter((at) => tests.has(at));
    const near = importers.get(file) ?? new Set();
    return {
      direct: found.filter((at) => near.has(at)).toSorted(),
      others: found.filter((at) => !near.has(at)),
    };
  };
};
